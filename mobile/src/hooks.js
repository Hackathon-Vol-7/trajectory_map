import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, BackHandler } from 'react-native';
import { rules } from './config.mjs';

export function useAsyncAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const lock = useRef(false);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const run = useCallback(async task => {
    if (lock.current) return null;
    lock.current = true;
    setBusy(true); setError('');
    try {
      const result = await task();
      return alive.current ? result : null;
    } catch (error) {
      if (alive.current) setError(error instanceof Error ? error.message : '操作に失敗しました。もう一度お試しください。');
      return null;
    } finally {
      lock.current = false;
      if (alive.current) setBusy(false);
    }
  }, []);
  return { busy, error, setError, run };
}

export function useBack(onBack) {
  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!onBack) return false;
      onBack(); return true;
    });
    return () => subscription.remove();
  }, [onBack]);
}

export function usePolling(fetchData, onData, enabled = true) {
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const callback = useRef(onData);
  callback.current = onData;
  const refreshRef = useRef(() => {});
  useEffect(() => {
    if (!enabled) {
      refreshRef.current = () => {};
      setLoading(false);
      return;
    }
    let alive = true;
    let inFlight = false;
    async function refresh() {
      if (inFlight || !alive || AppState.currentState === 'background') return;
      inFlight = true;
      try {
        const data = await fetchData();
        if (alive) { callback.current(data); setError(''); }
      } catch (error) {
        if (alive) setError(error instanceof Error ? error.message : '更新できませんでした。');
      } finally {
        inFlight = false;
        if (alive) setLoading(false);
      }
    }
    setLoading(true);
    refreshRef.current = refresh;
    refresh();
    const interval = setInterval(refresh, rules.pollIntervalMs);
    const subscription = AppState.addEventListener('change', state => { if (state === 'active') refresh(); });
    return () => { alive = false; clearInterval(interval); subscription.remove(); };
  }, [fetchData, enabled]);
  return { error, loading, refresh: useCallback(() => refreshRef.current(), []) };
}
