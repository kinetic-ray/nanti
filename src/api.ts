type RequestOptions = {
  method?: string;
  data?: unknown;
  signal?: AbortSignal;
  requestKey?: string;
  reuse?: 'fresh' | 'refresh';
  onHeaders?: (headers: Headers) => void;
};

export const financialProfilePath = '/account/financial-profile';
const financialProfileChanged = 'nanti:financial-profile-changed';
export const sessionInvalidated = 'nanti:session-invalidated';
export const sessionFreshness = 5 * 60_000;
export const financialProfileFreshness = 20_000;
const wishlistFreshness = 30_000;
const maxPrivateEntries = 12;
const wishlistPath = /^\/wishlists\/[^/?]+/u;
const authMutation = /^\/account\/(?:logout|import|sessions\/revoke-all|password\/(?:login|reset|change|email\/verify))$/u;

const pendingReads = new Map<string, Promise<unknown>>();
const privateReads = new Map<string, { data: unknown; until: number }>();
let verifiedSession: { scope: string | null; expires: number; checkedAt: number } | null = null;

export function accountVerification() {
  return verifiedSession;
}

function invalidateRead(path: string) {
  pendingReads.delete(path);
  privateReads.delete(path);
}

export function clearPrivateReads() {
  for (const path of pendingReads.keys()) if (path !== '/account') pendingReads.delete(path);
  privateReads.clear();
}

export function clearSessionReads() {
  clearPrivateReads();
  pendingReads.delete('/account');
  verifiedSession = null;
}

function invalidateSession() {
  clearSessionReads();
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(sessionInvalidated));
}

export function onFinancialProfileChange(update: () => void) {
  window.addEventListener(financialProfileChanged, update);
  return () => window.removeEventListener(financialProfileChanged, update);
}

if (typeof window !== 'undefined') {
  window.addEventListener('storage', event => {
    if (event.key === financialProfileChanged) {
      invalidateRead(financialProfilePath);
      window.dispatchEvent(new Event(financialProfileChanged));
    }
  });
}

function invalidateMutation(path: string, method: string) {
  if (authMutation.test(path) || (path === '/account' && method === 'DELETE')) {
    clearSessionReads();
  } else if (path === '/account') {
    pendingReads.delete(path);
  } else if (path === financialProfilePath || path.startsWith(financialProfilePath + '/')) {
    invalidateRead(financialProfilePath);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event(financialProfileChanged));
      // Only an invalidation signal crosses tabs. Profile contents stay in memory.
      try { localStorage.setItem(financialProfileChanged, crypto.randomUUID()); } catch { /* Storage can be blocked. */ }
    }
  } else {
    const wishlist = wishlistPath.exec(path)?.[0];
    if (wishlist) invalidateRead(wishlist);
  }
}

export function privateReadValidUntil(path: string) {
  const until = Math.min(privateReads.get(path)?.until ?? 0, verifiedSession?.expires ?? 0);
  return until > Date.now() ? until : 0;
}

function abortError() {
  return new DOMException('Request is no longer current.', 'AbortError');
}

function subscribe<T>(task: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return task;
  return new Promise((resolve, reject) => {
    const abort = () => reject(abortError());
    signal.addEventListener('abort', abort, { once: true });
    void task.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
    if (signal.aborted) abort();
  });
}

export async function api<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', signal, reuse } = options;
  const verifiesAccount = method === 'GET' && path === '/account';
  const duration = path === financialProfilePath ? financialProfileFreshness
    : wishlistPath.exec(path)?.[0] === path ? wishlistFreshness : 0;
  const reusePrivate = method === 'GET' && reuse !== undefined && duration > 0;
  if (!verifiesAccount && !reusePrivate) {
    const result = await request<T>(path, options);
    if (method !== 'GET') invalidateMutation(path, method);
    options.onHeaders?.(result.headers);
    return result.data;
  }

  if (signal?.aborted) throw abortError();
  const pending = pendingReads.get(path);
  if (pending) return subscribe(pending as Promise<T>, signal);
  if (reuse === 'fresh' && privateReadValidUntil(path)) return privateReads.get(path)!.data as T;
  if (reuse === 'refresh') privateReads.delete(path);

  const sessionAtStart = verifiedSession;
  const task = request<T>(path).then(({ data, headers }) => {
    if (pendingReads.get(path) !== task) throw abortError();
    const now = Date.now();
    const scope = headers.get('X-Nanti-Session-Scope');
    if (verifiesAccount) {
      const expires = Number(headers.get('X-Nanti-Session-Expires'));
      if (verifiedSession?.scope !== scope) clearPrivateReads();
      verifiedSession = { scope, expires: scope && Number.isFinite(expires) ? expires : 0, checkedAt: now };
    } else if (scope !== (sessionAtStart?.scope ?? null)) {
      invalidateSession();
      throw abortError();
    } else if (scope && sessionAtStart) {
      if (sessionAtStart.expires <= now) throw abortError();
      const until = Math.min(now + duration, sessionAtStart.expires, sessionAtStart.checkedAt + sessionFreshness);
      if (until > now) {
        privateReads.delete(path);
        privateReads.set(path, { data, until });
        if (privateReads.size > maxPrivateEntries) privateReads.delete(privateReads.keys().next().value!);
      }
    }
    return data;
  }, error => {
    if (pendingReads.get(path) !== task) throw abortError();
    if (sessionAtStart?.scope && error?.status === 401) {
      invalidateSession();
    }
    throw error;
  }).finally(() => {
    if (pendingReads.get(path) === task) pendingReads.delete(path);
  });
  pendingReads.set(path, task);
  return subscribe(task, signal);
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<{ data: T; headers: Headers }> {
  const { method = 'GET', data, signal, requestKey } = options;
  const response = await fetch(`/api${path}`, {
    method,
    signal,
    ...(method === 'GET' ? {} : {
      headers: { 'Content-Type': 'application/json', 'X-Nanti-Request': '1',
        ...(requestKey && { 'Idempotency-Key': requestKey }) },
      body: JSON.stringify(data ?? {}),
    }),
  }).catch(() => { throw new Error('Could not reach Nanti. Try again.'); });
  if (!response.ok) {
    const payload = await response.json().catch(() => null);
    if (response.status === 503 && payload?.code === 'database_unavailable') {
      throw new Error('Database temporarily unavailable. Try again shortly.');
    }
    throw Object.assign(new Error(payload?.error ?? 'Could not reach Nanti. Try again.'), { status: response.status });
  }
  if (response.status === 204 || !response.headers.get('content-type')?.includes('application/json')) {
    return { data: undefined as T, headers: response.headers };
  }
  return { data: await response.json() as T, headers: response.headers };
}

export function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : 'Something went wrong. Try again.';
}
