import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

export function useLocation(service, enabled = true) {
  const [permission, setPermission] = useState(null);
  const [position, setPosition] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [appState, setAppState] = useState(AppState.currentState);
  const [revision, setRevision] = useState(0);
  const generation = useRef(0);
  const alive = useRef(true);
  const asking = useRef(false);
  useEffect(() => { alive.current = true; return () => { alive.current = false; generation.current += 1; }; }, []);
  useEffect(() => {
    const sub = AppState.addEventListener('change', setAppState);
    return () => sub.remove();
  }, []);
  useEffect(() => {
    let active = true;
    if (appState === 'background' || appState === 'inactive') return;
    service.getPermission().then(result => { if (active) setPermission(result); }).catch(() => { if (active) setError('位置情報の設定を確認できませんでした。'); });
    return () => { active = false; };
  }, [service, appState, revision]);
  useEffect(() => {
    const current = ++generation.current;
    let stop;
    if (!enabled || permission?.status !== 'granted' || appState === 'background' || appState === 'inactive') {
      setBusy(false);
      return;
    }
    setBusy(true); setError('');
    const valid = () => alive.current && generation.current === current;
    const receive = next => {
      if (!valid()) return;
      setPosition(previous => !previous || next.timestamp >= previous.timestamp ? next : previous);
      setBusy(false); setError('');
    };
    service.getPosition().then(receive).catch(error => {
      if (valid()) { setBusy(false); setError(error.message || '再測位してください。'); }
    });
    service.watchPosition(receive, error => { if (valid()) { setError(error.message); setBusy(false); } })
      .then(unsubscribe => { if (valid()) stop = unsubscribe; else unsubscribe(); })
      .catch(error => { if (valid()) { setError(error.message || '位置情報を更新できませんでした。'); setBusy(false); } });
    return () => { generation.current += 1; if (stop) stop(); };
  }, [service, permission?.status, enabled, appState, revision]);
  const request = useCallback(async () => {
    if (asking.current) return null;
    asking.current = true; setBusy(true); setError('');
    try {
      const result = await service.requestPermission();
      if (alive.current) {
        setPermission(result);
        if (result.status !== 'granted') setError('位置情報が許可されていません。設定から許可できます。');
      }
      return result;
    } catch {
      if (alive.current) setError('位置情報の許可を確認できませんでした。');
      return null;
    } finally { asking.current = false; if (alive.current) setBusy(false); }
  }, [service]);
  return { permission, position, error, busy, request, retry: useCallback(() => setRevision(value => value + 1), []) };
}
