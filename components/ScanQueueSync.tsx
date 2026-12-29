import { useEffect } from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import { useAuth } from '@/contexts/AuthContext';
import { SCAN_QUEUE_BACKOFF_BASE_MS, setActiveScanQueueUser, syncQueuedScans } from '@/lib/api';
import { subscribeConnectivity } from '@/lib/connectivity';

/** Sync this diner's queued receipts when the network returns or the app is foregrounded. */
export function ScanQueueSync() {
  const { user } = useAuth();

  useEffect(() => {
    const userId = user?.id ?? null;
    setActiveScanQueueUser(userId);
    if (!userId) return;

    let timer: ReturnType<typeof setTimeout> | null = null;
    const run = () => {
      void syncQueuedScans(userId).then((result) => {
        if (timer) clearTimeout(timer);
        if (result.remaining > 0) {
          timer = setTimeout(run, SCAN_QUEUE_BACKOFF_BASE_MS);
        }
      });
    };

    run();
    const unsubscribeConnectivity = subscribeConnectivity((online) => {
      if (online) run();
    });
    const onAppState = (status: AppStateStatus) => {
      if (status === 'active') run();
    };
    const appState = AppState.addEventListener('change', onAppState);

    return () => {
      if (timer) clearTimeout(timer);
      unsubscribeConnectivity();
      appState.remove();
      setActiveScanQueueUser(null);
    };
  }, [user?.id]);

  return null;
}
