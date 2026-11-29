import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const profile = '/account/financial-profile';
const list = '/wishlists/fixture';
const now = 1_800_000_000_000;
const json = (data: unknown, headers: HeadersInit = { 'X-Nanti-Session-Scope': 'account-a' }) =>
  Response.json(data, { headers });
const account = (scope = 'account-a', expires = now + 60_000) => json({ account: {} }, {
  'X-Nanti-Session-Scope': scope,
  'X-Nanti-Session-Expires': String(expires),
});

describe('private API read reuse', () => {
  const fetcher = vi.fn<typeof fetch>();
  let client: typeof import('../src/api.js');

  beforeEach(async () => {
    vi.resetModules();
    fetcher.mockReset();
    vi.stubGlobal('fetch', fetcher);
    vi.spyOn(Date, 'now').mockReturnValue(now);
    client = await import('../src/api.js');
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('shares account verification even if one subscriber cancels', async () => {
    fetcher.mockResolvedValueOnce(account());
    const controller = new AbortController();
    const abandoned = client.api('/account', { signal: controller.signal });
    const active = client.api('/account');
    controller.abort();
    await expect(abandoned).rejects.toMatchObject({ name: 'AbortError' });
    await expect(active).resolves.toEqual({ account: {} });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it('reuses wishlist and profile data only during a verified session and expires the entries', async () => {
    fetcher.mockResolvedValueOnce(account()).mockResolvedValueOnce(json({ id: 1 }))
      .mockResolvedValueOnce(json({ income: 2 })).mockResolvedValueOnce(json({ income: 3 }));
    await client.api('/account');
    await client.api(list, { reuse: 'fresh' });
    await client.api(profile, { reuse: 'fresh' });
    await expect(client.api(list, { reuse: 'fresh' })).resolves.toEqual({ id: 1 });
    await expect(client.api(profile, { reuse: 'fresh' })).resolves.toEqual({ income: 2 });
    expect(fetcher).toHaveBeenCalledTimes(3);
    vi.mocked(Date.now).mockReturnValue(now + 21_000);
    await expect(client.api(profile, { reuse: 'fresh' })).resolves.toEqual({ income: 3 });
  });

  it('does not retain a rejected read', async () => {
    fetcher.mockResolvedValueOnce(account()).mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(json({ id: 1 }));
    await client.api('/account');
    await expect(client.api(list, { reuse: 'fresh' })).rejects.toThrow();
    await expect(client.api(list, { reuse: 'fresh' })).resolves.toEqual({ id: 1 });
  });

  it('invalidates the edited wishlist while retaining an unrelated wishlist', async () => {
    const other = '/wishlists/other';
    fetcher.mockResolvedValueOnce(account()).mockResolvedValueOnce(json({ title: 'Before' }))
      .mockResolvedValueOnce(json({ title: 'Other' })).mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(json({ title: 'After' }));
    await client.api('/account');
    await client.api(list, { reuse: 'fresh' });
    await client.api(other, { reuse: 'fresh' });
    await client.api(list, { method: 'PATCH', data: { name: 'After' } });
    await expect(client.api(other, { reuse: 'fresh' })).resolves.toEqual({ title: 'Other' });
    await expect(client.api(list, { reuse: 'fresh' })).resolves.toEqual({ title: 'After' });
    expect(fetcher).toHaveBeenCalledTimes(5);
  });

  it('invalidates a successful mutation and discards the earlier in-flight response', async () => {
    let finish: (response: Response) => void = () => undefined;
    fetcher.mockResolvedValueOnce(account()).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }))
      .mockResolvedValueOnce(json({ income: 2 })).mockResolvedValueOnce(json({ income: 2 }));
    await client.api('/account');
    const old = client.api(profile, { reuse: 'fresh' });
    await client.api(profile + '/income', { method: 'PUT', data: { income: 2 } });
    finish(json({ income: 1 }));
    await expect(old).rejects.toMatchObject({ name: 'AbortError' });
    await expect(client.api(profile, { reuse: 'fresh' })).resolves.toEqual({ income: 2 });
    expect(fetcher).toHaveBeenCalledTimes(4);
  });

  it('discards late private reads across logout and sign-in as another account', async () => {
    let finish: (response: Response) => void = () => undefined;
    fetcher.mockResolvedValueOnce(account()).mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }))
      .mockResolvedValueOnce(new Response(null, { status: 204 })).mockResolvedValueOnce(account('account-b'))
      .mockResolvedValueOnce(json({ id: 'account-b' }, { 'X-Nanti-Session-Scope': 'account-b' }));
    await client.api('/account');
    const old = client.api(list, { reuse: 'fresh' });
    await client.api('/account/logout', { method: 'POST' });
    await client.api('/account');
    finish(json({ id: 'account-a' }));
    await expect(old).rejects.toMatchObject({ name: 'AbortError' });
    await expect(client.api(list, { reuse: 'fresh' })).resolves.toEqual({ id: 'account-b' });
  });

  it('does not serve data past authentication expiry or cache unverified responses', async () => {
    fetcher.mockResolvedValueOnce(account(undefined, now + 1_000)).mockResolvedValueOnce(json({ id: 1 }))
      .mockResolvedValueOnce(new Response(null, { status: 401 }))
      .mockResolvedValueOnce(json({ id: 2 }, {})).mockResolvedValueOnce(json({ id: 3 }, {}));
    await client.api('/account');
    await client.api(list, { reuse: 'fresh' });
    vi.mocked(Date.now).mockReturnValue(now + 1_001);
    await expect(client.api(list, { reuse: 'fresh' })).rejects.toThrow();
    await expect(client.api(list, { reuse: 'fresh' })).resolves.toEqual({ id: 2 });
    await expect(client.api(list, { reuse: 'fresh' })).resolves.toEqual({ id: 3 });
  });

  it('rejects a live response belonging to a different session', async () => {
    fetcher.mockResolvedValueOnce(account())
      .mockResolvedValueOnce(json({ id: 'account-b' }, { 'X-Nanti-Session-Scope': 'account-b' }));
    await client.api('/account');
    await expect(client.api(list, { reuse: 'fresh' })).rejects.toMatchObject({ name: 'AbortError' });
    expect(client.accountVerification()).toBeNull();
  });
});
