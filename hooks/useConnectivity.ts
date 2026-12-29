import { useEffect, useState } from 'react';
import {
  isOnline,
  startConnectivityTracking,
  subscribeConnectivity,
} from '@/lib/connectivity';

export interface ConnectivityState {
  isOnline: boolean;
  isOffline: boolean;
}

/** Live online/offline flag for banners and retry UI. */
export function useConnectivity(): ConnectivityState {
  const [online, setOnline] = useState(isOnline);

  useEffect(() => {
    startConnectivityTracking();
    setOnline(isOnline());
    return subscribeConnectivity((next) => {
      setOnline(next);
    });
  }, []);

  return { isOnline: online, isOffline: !online };
}
