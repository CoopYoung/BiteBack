import { execFileSync } from 'node:child_process';
import type { ConfigContext, ExpoConfig } from 'expo/config';
import appJson from './app.json';

const PLACEHOLDER_BUNDLE_ID = 'com.example.biteback';

function envString(value: string | undefined): string | undefined {
  if (typeof value === 'string' && value.trim()) return value.trim();
  return undefined;
}

function gitCommit(): string {
  const fromEnv = [process.env.GIT_COMMIT, process.env.EAS_BUILD_GIT_COMMIT_HASH].find(
    (value) => typeof value === 'string' && value.trim(),
  );
  if (fromEnv) {
    return fromEnv.trim().slice(0, 12);
  }
  try {
    const commit = execFileSync('git', ['rev-parse', '--short', 'HEAD'], {
      cwd: __dirname,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 3000,
    }).trim();
    return commit || 'unknown';
  } catch {
    return 'unknown';
  }
}

function extraRecord(value: unknown): Record<string, unknown> {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return { ...(value as Record<string, unknown>) };
  }
  return {};
}

/**
 * app.json stays the static source of truth. This file only overlays
 * per-environment identifiers and the git commit. Client-visible values
 * must be EXPO_PUBLIC_* (Expo inlines those). Secrets such as vision or
 * USDA keys stay in Supabase and are never copied into extra.
 */
export default ({ config }: ConfigContext): ExpoConfig => {
  const base = { ...(appJson.expo as ExpoConfig), ...config };
  const iosBundleIdentifier =
    envString(process.env.IOS_BUNDLE_IDENTIFIER) ??
    envString(process.env.EXPO_PUBLIC_IOS_BUNDLE_IDENTIFIER) ??
    base.ios?.bundleIdentifier ??
    PLACEHOLDER_BUNDLE_ID;
  const androidPackage =
    envString(process.env.ANDROID_PACKAGE) ??
    envString(process.env.EXPO_PUBLIC_ANDROID_PACKAGE) ??
    base.android?.package ??
    PLACEHOLDER_BUNDLE_ID;
  const projectId = envString(process.env.EAS_PROJECT_ID) ?? envString(process.env.EXPO_PUBLIC_EAS_PROJECT_ID);
  const extra = extraRecord(base.extra);
  const easExtra = extraRecord(extra.eas);

  return {
    ...base,
    ios: {
      ...base.ios,
      bundleIdentifier: iosBundleIdentifier,
    },
    android: {
      ...base.android,
      package: androidPackage,
    },
    extra: {
      ...extra,
      gitCommit: gitCommit(),
      eas: {
        ...easExtra,
        ...(projectId ? { projectId } : {}),
      },
    },
  };
};
