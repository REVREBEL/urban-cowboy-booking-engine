// COW-37 shared loading/error state for dashboard panels.
import { useCallback, useEffect, useRef, useState } from "react";

export interface DashboardResource<T> {
  data: T | null;
  loading: boolean;
  error: string | null;
  reload: () => void;
}

export function useDashboardResource<T>(load: () => Promise<T>, filterKey?: string): DashboardResource<T> {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // Stale responses are ignored: only the newest request may update state.
  const requestId = useRef(0);
  const prevFilterKey = useRef(filterKey);

  const reload = useCallback(() => {
    const id = ++requestId.current;
    if (filterKey !== undefined && prevFilterKey.current !== filterKey) {
      prevFilterKey.current = filterKey;
      setData(null);
    }
    setLoading(true);
    setError(null);
    load()
      .then((result) => {
        if (id === requestId.current) setData(result);
      })
      .catch((cause: unknown) => {
        if (id === requestId.current) {
          if (filterKey !== undefined) setData(null);
          setError(cause instanceof Error ? cause.message : String(cause));
        }
      })
      .finally(() => {
        if (id === requestId.current) setLoading(false);
      });
  }, [load, filterKey]);

  useEffect(() => {
    reload();
    return () => {
      requestId.current += 1;
    };
  }, [reload]);

  return { data, loading, error, reload };
}
