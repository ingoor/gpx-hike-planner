// The internet connection (connection.js) for the screens
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { connectionState, onConnection } from './connection.js';

// 'online' | 'offline' | 'noInternet'
export const useConnection = () => useSyncExternalStore(onConnection, connectionState);

// Counts up when the connection is back and something had failed without it: in the dependencies of an effect, it loads again
export function useRetryKey(failed) {
  const online = useConnection() === 'online';
  const before = useRef(online);
  const [key, setKey] = useState(0);
  useEffect(() => {
    if (online && !before.current && failed) setKey((k) => k + 1);
    before.current = online;
  }, [online, failed]);
  return key;
}
