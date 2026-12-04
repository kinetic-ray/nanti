import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { creatorDraftKey, DraftConflictError, readCreatorDraft, writeCreatorDraft } from './creator-drafts.js';

type Kind = Parameters<typeof creatorDraftKey>[1];
type Value<K extends Kind> = NonNullable<Awaited<ReturnType<typeof readCreatorDraft<K>>>['value']>;
type Status = 'loading' | 'ready' | 'writing' | 'stored' | 'error' | 'conflict';

export function useCreatorDraft<K extends Kind>(owner: string, kind: K) {
  const [initial, setInitial] = useState<Value<K> | null>(null);
  const [status, setStatus] = useState<Status>('loading');
  const [hasBackup, setHasBackup] = useState(false);
  const revision = useRef<string | null>(null);
  const queue = useRef(Promise.resolve());
  const pendingCheckpoint = useRef<{ value: Value<K>; generation: number } | null>(null);
  const latestCheckpoint = useRef(0);
  const loaded = useRef(false);
  const conflicted = useRef(false);
  const lifetime = useRef<AbortController>(null);

  useLayoutEffect(() => {
    const controller = new AbortController();
    lifetime.current = controller;
    return () => controller.abort();
  }, []);

  useEffect(() => {
    let active = true;
    void readCreatorDraft(creatorDraftKey(owner, kind)).then(record => {
      if (!active) return;
      revision.current = record.revision;
      loaded.current = true;
      setInitial(record.value);
      setHasBackup(record.value !== null);
      setStatus('ready');
    }, () => {
      if (active) setStatus('error');
    });
    return () => { active = false; };
  }, [owner, kind]);

  const enqueue = useCallback((takeValue: () => Value<K> | null, isLatest?: () => boolean): Promise<Status> => {
    if (conflicted.current) return Promise.resolve('conflict');
    setStatus('writing');
    const operation = queue.current.then(async (): Promise<Status> => {
      const value = takeValue();
      if (conflicted.current) return 'conflict';
      try {
        const key = creatorDraftKey(owner, kind);
        if (!loaded.current) {
          const record = await readCreatorDraft(key);
          // The editor opened while storage was unavailable. It never saw this draft.
          if (record.value !== null) throw new DraftConflictError();
          if (value === null) return 'ready';
          revision.current = record.revision;
          loaded.current = true;
        }
        revision.current = await writeCreatorDraft(key, revision.current, value);
        setHasBackup(value !== null);
        return value === null ? 'ready' : 'stored';
      } catch (error) {
        if (error instanceof DraftConflictError) {
          conflicted.current = true;
          return 'conflict';
        }
        return 'error';
      }
    });
    const settled = operation.then(result => {
      if (queue.current === tail && (isLatest?.() ?? true)) setStatus(result);
      return result;
    });
    const tail = settled.then(() => undefined);
    queue.current = tail;
    return settled;
  }, [owner, kind]);

  const checkpoint = useCallback((value: Value<K>) => {
    if (conflicted.current) return;
    setStatus('writing');
    const generation = ++latestCheckpoint.current;
    const pending = pendingCheckpoint.current;
    if (pending) {
      pending.value = value;
      pending.generation = generation;
      return;
    }
    const next = { value, generation };
    pendingCheckpoint.current = next;
    void enqueue(() => {
      if (pendingCheckpoint.current === next) pendingCheckpoint.current = null;
      return next.value;
    }, () => next.generation === latestCheckpoint.current);
  }, [enqueue]);

  const persist = useCallback((value: Value<K> | null) => {
    // Save and discard are ordered after earlier checkpoints and before later edits.
    pendingCheckpoint.current = null;
    return enqueue(() => value);
  }, [enqueue]);

  return { initial, hasBackup, status, checkpoint, persist, signal: () => lifetime.current?.signal };
}
