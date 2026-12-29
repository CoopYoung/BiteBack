import { supabase } from '@/lib/supabase';
import { isDemoMode } from '@/lib/demo';

const MESSAGE_MAX = 500;
const STACK_MAX = 4000;

export interface AppErrorReport {
  message: string;
  stack?: string | null;
  screen?: string | null;
}

function clip(value: string, max: number): string {
  return value.length <= max ? value : value.slice(0, max);
}

function appVersion(): string {
  try {
    // Loaded lazily so Node integration tests do not import the Expo native module.
    const loaded = require('expo-constants') as {
      default?: { expoConfig?: { version?: string } };
      expoConfig?: { version?: string };
    };
    const constants = loaded.default ?? loaded;
    const version = constants.expoConfig?.version;
    if (typeof version === 'string' && version.trim()) return version.trim();
  } catch {
    // Fall through to the checked-in app version.
  }
  return '1.0.0';
}

function platformName(): string {
  try {
    const loaded = require('react-native') as { Platform?: { OS?: string } };
    if (loaded.Platform?.OS) return loaded.Platform.OS;
  } catch {
    // Node integration tests report as web.
  }
  if (typeof document !== 'undefined') return 'web';
  return 'web';
}

/**
 * Insert one crash or rejection report. Never throws.
 * Demo mode skips the write so the sample session stays offline.
 */
export async function reportAppError(report: AppErrorReport): Promise<void> {
  try {
    if (isDemoMode()) return;
    const message = clip((report.message || 'Unknown error').trim() || 'Unknown error', MESSAGE_MAX);
    const stack = report.stack ? clip(report.stack, STACK_MAX) : null;
    const screen = report.screen ? clip(report.screen, 120) : null;
    await supabase.from('app_errors').insert({
      message,
      stack,
      screen,
      app_version: appVersion(),
      platform: platformName(),
    });
  } catch {
    // Logging must never take down the UI or the boundary fallback.
  }
}

/** Fire-and-forget wrapper for boundaries and the unhandled-promise handler. */
export function logAppError(report: AppErrorReport): void {
  void reportAppError(report);
}

function reasonMessage(reason: unknown): { message: string; stack: string | null } {
  if (reason instanceof Error) {
    return { message: reason.message || reason.name, stack: reason.stack ?? null };
  }
  return { message: String(reason ?? 'Unhandled promise rejection'), stack: null };
}

let rejectionHandlerInstalled = false;

/** Capture unhandled promise rejections on web and React Native. */
export function installUnhandledRejectionHandler(): void {
  if (rejectionHandlerInstalled) return;
  rejectionHandlerInstalled = true;

  const handle = (reason: unknown) => {
    const parsed = reasonMessage(reason);
    logAppError({
      message: parsed.message,
      stack: parsed.stack,
      screen: 'unhandledrejection',
    });
  };

  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('unhandledrejection', (event: PromiseRejectionEvent) => {
      handle(event.reason);
    });
  }

  const globalWithRejection = globalThis as typeof globalThis & {
    onunhandledrejection?: ((event: { reason: unknown }) => void) | null;
  };
  const previous = globalWithRejection.onunhandledrejection;
  globalWithRejection.onunhandledrejection = (event) => {
    handle(event.reason);
    if (typeof previous === 'function') previous(event);
  };
}

export function resetUnhandledRejectionHandlerForTests(): void {
  rejectionHandlerInstalled = false;
}
