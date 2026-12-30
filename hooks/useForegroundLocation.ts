import { useCallback, useRef, useState } from 'react';
import {
  clearForegroundLocationCache,
  getLocationPermissionState,
  openLocationSettings,
  readThrottledForegroundLocation,
  requestForegroundLocationPermission,
} from '@/lib/locationClient';
import type { DeviceLocation, LocationPermissionState } from '@/lib/location';

export type LocationPromptPhase = 'idle' | 'rationale' | 'ready' | 'denied' | 'unavailable';

export function useForegroundLocation() {
  const [phase, setPhase] = useState<LocationPromptPhase>('idle');
  const [permission, setPermission] = useState<LocationPermissionState>('undetermined');
  const [location, setLocation] = useState<DeviceLocation | null>(null);
  const [isLocating, setIsLocating] = useState(false);
  const dismissed = useRef(false);
  const sequence = useRef(0);

  const showFallback = useCallback((next: 'denied' | 'unavailable') => {
    clearForegroundLocationCache();
    setLocation(null);
    setPhase(next);
    setIsLocating(false);
  }, []);

  const applyFix = useCallback(async () => {
    const request = ++sequence.current;
    setIsLocating(true);
    let fix: DeviceLocation | null = null;
    try {
      fix = await readThrottledForegroundLocation();
    } catch {
      fix = null;
    }
    if (request !== sequence.current) return fix;
    setLocation(fix);
    setPhase(fix ? 'ready' : 'unavailable');
    setIsLocating(false);
    return fix;
  }, []);

  /** Call from Discover Near me or Map. Never from launch or Home. */
  const begin = useCallback(
    async (explicit = true) => {
      const current = await getLocationPermissionState();
      setPermission(current);
      if (current === 'granted') {
        await applyFix();
        return;
      }
      sequence.current += 1;
      if (current === 'denied' || current === 'unavailable') {
        showFallback(current);
        return;
      }
      clearForegroundLocationCache();
      setLocation(null);
      setIsLocating(false);
      setPhase(!explicit && dismissed.current ? 'idle' : 'rationale');
    },
    [applyFix, showFallback],
  );

  const confirmRationale = useCallback(async () => {
    const next = await requestForegroundLocationPermission();
    setPermission(next);
    if (next === 'granted') {
      dismissed.current = false;
      await applyFix();
      return;
    }
    showFallback(next === 'denied' ? 'denied' : 'unavailable');
  }, [applyFix, showFallback]);

  const dismissRationale = useCallback(() => {
    dismissed.current = true;
    sequence.current += 1;
    setIsLocating(false);
    setLocation(null);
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
