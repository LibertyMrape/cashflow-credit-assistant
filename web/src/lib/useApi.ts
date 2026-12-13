"use client";

import { useCallback, useEffect, useRef, useState } from "react";

interface State<T> {
  key: string | null;
  data: T | undefined;
  error: Error | null;
}

const toError = (e: unknown) => (e instanceof Error ? e : new Error(String(e)));

/**
 * Small data hook: loads whenever `key` changes and offers a manual reload.
 * The previous data stays visible while a new key loads, so filters don't flash.
 */
export function useApi<T>(key: string | null, loader: () => Promise<T>) {
  const [state, setState] = useState<State<T>>({ key: null, data: undefined, error: null });
  const [reloading, setReloading] = useState(false);
  const loaderRef = useRef(loader);
  const keyRef = useRef(key);

  useEffect(() => {
    loaderRef.current = loader;
    keyRef.current = key;
  });

  useEffect(() => {
    if (key === null) return;
    let live = true;
    loaderRef.current().then(
      (data) => live && setState({ key, data, error: null }),
      (e) => live && setState((s) => ({ key, data: s.data, error: toError(e) })),
    );
    return () => {
      live = false;
    };
  }, [key]);

  const reload = useCallback(async () => {
    const k = keyRef.current;
    if (k === null) return;
    setReloading(true);
    try {
      const data = await loaderRef.current();
      if (keyRef.current === k) setState({ key: k, data, error: null });
    } catch (e) {
      if (keyRef.current === k) setState((s) => ({ ...s, error: toError(e) }));
    } finally {
      setReloading(false);
    }
  }, []);

  const setData = useCallback((data: T) => setState((s) => ({ ...s, data })), []);

  return {
    data: state.data,
    error: state.key === key ? state.error : null,
    loading: (key !== null && state.key !== key) || reloading,
    reload,
    setData,
  };
}
