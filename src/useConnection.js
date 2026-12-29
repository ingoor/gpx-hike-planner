// The internet connection (connection.js) for the screens
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { connectionState, onConnection } from './connection.js';

// 'online' | 'offline' | 'noInternet'
export const useConnection = () => useSyncExternalStore(onConnection, connectionState);

const AGAIN_S = [20, 60, 120, 300]; // busy servers are asked again after these pauses, then every five minutes

// Counts up when something that failed should be loaded again: in the dependencies of an effect, it does. That is when
// the connection is back and, with a subject (what it is loaded for), also after a while, because servers may be busy.
export function useRetryKey(failed, subject = null) {
  const online = useConnection() === 'online';
  const before = useRef(online);
  const tries = useRef(0);
  const [key, setKey] = useState(0);
  useEffect(() => { tries.current = 0; }, [subject]);
  useEffect(() => {
    if (online && !before.current && failed) setKey((k) => k + 1);
    before.current = online;
    if (!online || !failed || !subject) return undefined;
    const timer = setTimeout(() => { tries.current += 1; setKey((k) => k + 1); }, AGAIN_S[Math.min(tries.current, AGAIN_S.length - 1)] * 1000);
    return () => clearTimeout(timer);
  }, [online, failed, subject, key]);
  return key;
}
