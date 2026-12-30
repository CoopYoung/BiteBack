import { useCallback, useMemo, useRef, useState } from 'react';
import { ROW_MS, isTestEnv, useReduceMotion } from '@/lib/motion';

/** Run confirmed removals independently so overlapping exits or unmounting a row cannot cancel them. */
export function useRowExits() {
  const reduceMotion = useReduceMotion();
  const skip = useRef(false);
  skip.current = reduceMotion || isTestEnv();
  const pending = useRef(new Set<string>());
  const [ids, setIds] = useState<string[]>([]);

  const start = useCallback((id: string, action: () => void | Promise<void>) => {
    if (pending.current.has(id)) return;
    pending.current.add(id);
    setIds((current) => [...current, id]);
    const finish = async () => {
      try {
        await action();
      } catch {
        // The screen action reports its own errors to the diner.
      } finally {
        pending.current.delete(id);
        setIds((current) => current.filter((value) => value !== id));
      }
    };
    if (skip.current) {
      void finish();
    } else {
      setTimeout(() => {
        void finish();
      }, ROW_MS);
    }
  }, []);

  return useMemo(() => ({ ids, start }), [ids, start]);
}
