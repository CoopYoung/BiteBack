import { spawnSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const app = JSON.parse(readFileSync(join(root, 'app.json'), 'utf8')).expo;
const failures = [];

function requireValue(label, value) {
  if (value == null || value === '') failures.push(`Missing ${label}`);
}

function requireFile(label, relativePath) {
  if (!relativePath || !existsSync(join(root, relativePath))) {
    failures.push(`Missing ${label} file: ${relativePath ?? '(none)'}`);
  }
}

function pluginOptions(name) {
  const plugins = Array.isArray(app.plugins) ? app.plugins : [];
  for (const plugin of plugins) {
    if (plugin === name) return {};
    if (Array.isArray(plugin) && plugin[0] === name) {
      return plugin[1] && typeof plugin[1] === 'object' ? plugin[1] : {};
    }
  }
  return null;
}

requireValue('expo.name', app.name);
requireValue('expo.slug', app.slug);
requireValue('expo.scheme', app.scheme);
requireValue('expo.version', app.version);
requireValue('ios.bundleIdentifier', app.ios?.bundleIdentifier);
requireValue('ios.buildNumber', app.ios?.buildNumber);
requireValue('android.package', app.android?.package);
requireValue('android.versionCode', app.android?.versionCode);
requireFile('icon', app.icon);
requireFile('splash', app.splash?.image);
requireFile('adaptive icon', app.android?.adaptiveIcon?.foregroundImage);

if (app.name !== 'BiteBack') failures.push('expo.name must be BiteBack');
if (app.slug !== 'bite-back') failures.push('expo.slug must be bite-back');
if (app.scheme !== 'biteback') failures.push('expo.scheme must be biteback');

const cameraPlugin = pluginOptions('expo-camera');
const pickerPlugin = pluginOptions('expo-image-picker');
const cameraTexts = [
  app.ios?.infoPlist?.NSCameraUsageDescription,
  cameraPlugin?.cameraPermission,
  pickerPlugin?.cameraPermission,
];
const photosTexts = [
  app.ios?.infoPlist?.NSPhotoLibraryUsageDescription,
  pickerPlugin?.photosPermission,
];

if (!cameraTexts.every((value) => typeof value === 'string' && value.includes('to scan receipts'))) {
  failures.push('Every camera permission string must say "to scan receipts"');
}
if (!photosTexts.every((value) => typeof value === 'string' && value.includes('to pick a receipt photo'))) {
  failures.push('Every photos permission string must say "to pick a receipt photo"');
}

const unusedNeedles = [
  'MICROPHONE',
  'RECORD_AUDIO',
  'CONTACTS',
  'CALENDAR',
  'BLUETOOTH',
  'MOTION',
  'BACKGROUND_LOCATION',
  'LOCATION_ALWAYS',
];
const androidPermissions = Array.isArray(app.android?.permissions) ? app.android.permissions : [];
for (const permission of androidPermissions) {
  const upper = String(permission).toUpperCase();
  for (const needle of unusedNeedles) {
    if (upper.includes(needle)) {
      failures.push(`Unused Android permission: ${permission}`);
    }
  }
}

const locationPlugin = pluginOptions('expo-location');
const locationTexts = [
  app.ios?.infoPlist?.NSLocationWhenInUseUsageDescription,
  locationPlugin?.locationWhenInUsePermission,
];
if (!locationTexts.every((value) => typeof value === 'string' && value.includes('nearby restaurants'))) {
  failures.push('Every location permission string must mention nearby restaurants');
}
if (app.ios?.infoPlist?.NSLocationAlwaysAndWhenInUseUsageDescription) {
  failures.push('Background location purpose string is not allowed');
}
if (app.ios?.infoPlist?.NSLocationAlwaysUsageDescription) {
  failures.push('Always location purpose string is not allowed');
}

const infoPlist = app.ios?.infoPlist ?? {};
for (const key of Object.keys(infoPlist)) {
  const upper = key.toUpperCase();
  if (
    upper.includes('MICROPHONE') ||
    upper.includes('CONTACTS') ||
    upper.includes('MOTION') ||
    (upper.includes('LOCATION') && key !== 'NSLocationWhenInUseUsageDescription')
  ) {
    failures.push(`Unused iOS permission key: ${key}`);
  }
}

if (
  locationPlugin &&
  (locationPlugin.locationAlwaysPermission !== false ||
    locationPlugin.locationAlwaysAndWhenInUsePermission !== false)
) {
  failures.push(
    'expo-location must disable generated Always location purpose strings',
  );
}

if (cameraPlugin && cameraPlugin.microphonePermission !== false) {
  failures.push('expo-camera must set microphonePermission to false');
}
if (pickerPlugin && pickerPlugin.microphonePermission !== false) {
  failures.push('expo-image-picker must set microphonePermission to false');
}

if (app.ios?.infoPlist?.ITSAppUsesNonExemptEncryption !== false) {
  failures.push('ios.infoPlist.ITSAppUsesNonExemptEncryption must be false');
}
if (app.ios?.config?.usesNonExemptEncryption !== false) {
  failures.push('ios.config.usesNonExemptEncryption must be false');
}

const privacyTypes = Array.isArray(app.ios?.privacyManifests?.NSPrivacyAccessedAPITypes)
  ? app.ios.privacyManifests.NSPrivacyAccessedAPITypes
  : [];
const requiredPrivacyApis = [
  'NSPrivacyAccessedAPICategoryUserDefaults',
  'NSPrivacyAccessedAPICategoryFileTimestamp',
  'NSPrivacyAccessedAPICategoryDiskSpace',
  'NSPrivacyAccessedAPICategorySystemBootTime',
];
for (const api of requiredPrivacyApis) {
  const entry = privacyTypes.find((item) => item && item.NSPrivacyAccessedAPIType === api);
  const reasons = Array.isArray(entry?.NSPrivacyAccessedAPITypeReasons)
    ? entry.NSPrivacyAccessedAPITypeReasons
    : [];
  if (reasons.length === 0) {
    failures.push(`Missing iOS privacy manifest reasons for ${api}`);
  }
}

if (app.ios?.supportsTablet !== false) {
  failures.push('ios.supportsTablet must be false until iPad layouts and screenshots are ready');
}

const allowedAndroidPermissions = new Set([
  'android.permission.CAMERA',
  'android.permission.ACCESS_COARSE_LOCATION',
  'android.permission.ACCESS_FINE_LOCATION',
]);
for (const permission of androidPermissions) {
  if (!allowedAndroidPermissions.has(String(permission))) {
    failures.push(`Unexpected Android permission: ${permission}`);
  }
}

const expoCli = join(root, 'node_modules/expo/bin/cli');
const hasAppConfig = existsSync(join(root, 'app.config.ts')) || existsSync(join(root, 'app.config.js'));
if (existsSync(expoCli) && hasAppConfig) {
  const resolved = spawnSync(process.execPath, [expoCli, 'config', '--type', 'introspect', '--json'], {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, CI: '1', EXPO_NO_TELEMETRY: '1' },
  });
  if (resolved.status !== 0) {
    failures.push('Could not resolve Expo config for the location permission check');
  } else {
    try {
      const config = JSON.parse(resolved.stdout);
      const plist = config.ios?.infoPlist ?? {};
      const locationKeys = Object.keys(plist).filter((key) => /location/i.test(key));
      if (locationKeys.length !== 1 || locationKeys[0] !== 'NSLocationWhenInUseUsageDescription') {
        failures.push('Resolved iOS config must contain only NSLocationWhenInUseUsageDescription');
      }
      if (typeof plist.NSLocationWhenInUseUsageDescription !== 'string'
        || !plist.NSLocationWhenInUseUsageDescription.includes('nearby restaurants')) {
        failures.push('Resolved location permission string must mention nearby restaurants');
      }
      if ((plist.UIBackgroundModes ?? []).includes('location')) {
        failures.push('Resolved iOS config must not enable background location');
      }
      const android = Array.isArray(config.android?.permissions) ? config.android.permissions : [];
      if (android.includes('android.permission.ACCESS_BACKGROUND_LOCATION')) {
        failures.push('Resolved Android config must not request background location');
      }
    } catch {
      failures.push('Resolved Expo config was not valid JSON');
    }
  }
}

if (failures.length > 0) {
  console.error('Store config check failed:');
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}

console.log('Store config check passed');
