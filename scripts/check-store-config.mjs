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

if (app.name !== 'Bite Back') failures.push('expo.name must be Bite Back');
if (app.slug !== 'bite-back') failures.push('expo.slug must be bite-back');
if (app.scheme !== 'biteback') failures.push('expo.scheme must be biteback');

const cameraPlugin = pluginOptions('expo-camera');
const pickerPlugin = pluginOptions('expo-image-picker');
const cameraText = [
  app.ios?.infoPlist?.NSCameraUsageDescription,
  cameraPlugin?.cameraPermission,
  pickerPlugin?.cameraPermission,
]
  .filter((value) => typeof value === 'string')
  .join(' ');
const photosText = [
  app.ios?.infoPlist?.NSPhotoLibraryUsageDescription,
  pickerPlugin?.photosPermission,
]
  .filter((value) => typeof value === 'string')
  .join(' ');

if (!cameraText.includes('to scan receipts')) {
  failures.push('Camera permission string must say "to scan receipts"');
}
if (!photosText.includes('to pick a receipt photo')) {
  failures.push('Photos permission string must say "to pick a receipt photo"');
}

const unusedNeedles = [
  'LOCATION',
  'MICROPHONE',
  'RECORD_AUDIO',
  'CONTACTS',
  'CALENDAR',
  'BLUETOOTH',
  'MOTION',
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

const infoPlist = app.ios?.infoPlist ?? {};
for (const key of Object.keys(infoPlist)) {
  const upper = key.toUpperCase();
  if (
    upper.includes('LOCATION') ||
    upper.includes('MICROPHONE') ||
    upper.includes('CONTACTS') ||
    upper.includes('MOTION')
  ) {
    failures.push(`Unused iOS permission key: ${key}`);
  }
}

if (cameraPlugin && cameraPlugin.microphonePermission !== false) {
  failures.push('expo-camera must set microphonePermission to false');
}
if (pickerPlugin && pickerPlugin.microphonePermission !== false) {
  failures.push('expo-image-picker must set microphonePermission to false');
}

if (failures.length > 0) {
  console.error('Store config check failed:');
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}

console.log('Store config check passed');
