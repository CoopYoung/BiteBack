import { useCallback, useState } from 'react';
import {
  getLocationPermissionState,
  openLocationSettings,
  readForegroundLocation,
  requestForegroundLocationPermission,
} from '@/lib/locationClient';
import type { DeviceLocation, LocationPermissionState } from '@/lib/location';

export type LocationPromptPhase = 'idle' | 'rationale' | 'ready' | 'denied' | 'unavailable';

export function useForegroundLocation() {
  const [phase, setPhase] = useState<LocationPromptPhase>('idle');
  const [permission, setPermission] = useState<LocationPermissionState>('undetermined');
  const [location, setLocation] = useState<DeviceLocation | null>(null);
  const [isLocating, setIsLocating] = useState(false);

  const applyFix = useCallback(async () => {
    setIsLocating(true);
    try {
      const fix = await readForegroundLocation();
      setLocation(fix);
      setPhase(fix ? 'ready' : 'unavailable');
      return fix;
    } finally {
      setIsLocating(false);
    }
  }, []);

  /** Call from Discover Near me or Map. Never from launch or Home. */
  const begin = useCallback(async () => {
    const current = await getLocationPermissionState();
    setPermission(current);
    if (current === 'granted') {
      await applyFix();
      return;
    }
    if (current === 'denied') {
      setPhase('denied');
      return;
    }
    if (current === 'unavailable') {
      setPhase('unavailable');
      return;
    }
    setPhase('rationale');
  }, [applyFix]);

  const confirmRationale = useCallback(async () => {
    const next = await requestForegroundLocationPermission();
    setPermission(next);
    if (next === 'granted') {
      await applyFix();
      return;
    }
    setPhase(next === 'denied' ? 'denied' : 'unavailable');
  }, [applyFix]);

  const dismissRationale = useCallback(() => {
    setPhase('idle');
  }, []);

  return {
    phase,
    permission,
    location,
    isLocating,
    begin,
    confirmRationale,
    dismissRationale,
    openSettings: openLocationSettings,
  };
}
