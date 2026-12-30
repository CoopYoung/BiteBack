import Constants from 'expo-constants';
import appJson from '../app.json';

export interface AppVersionInfo {
  version: string;
  build: string;
  commit: string;
}

function asNonEmptyString(value: unknown): string | null {
  if (typeof value === 'string' && value.trim()) return value.trim();
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return null;
}

function fallbackBuild(): string {
  const iosBuild = asNonEmptyString(appJson.expo.ios?.buildNumber);
  if (iosBuild) return iosBuild;
  const androidBuild = asNonEmptyString(appJson.expo.android?.versionCode);
  if (androidBuild) return androidBuild;
  return '1';
}

/**
 * Version and build come from app.json, which app.config.ts spreads into
 * the Expo config. The git commit is injected into extra.gitCommit at
 * config evaluation time.
 */
export function getAppVersionInfo(): AppVersionInfo {
  const expoConfig = Constants.expoConfig;
  const extra = expoConfig?.extra as { gitCommit?: unknown } | undefined;
  const version =
    asNonEmptyString(expoConfig?.version) ?? asNonEmptyString(appJson.expo.version) ?? '0.0.0';
  const build =
    asNonEmptyString(expoConfig?.ios?.buildNumber) ??
    asNonEmptyString(expoConfig?.android?.versionCode) ??
    fallbackBuild();
  const commit = asNonEmptyString(extra?.gitCommit) ?? 'unknown';
  return { version, build, commit };
}

export function formatAppVersion(info: AppVersionInfo = getAppVersionInfo()): string {
  return `Version ${info.version} (${info.build})`;
}
