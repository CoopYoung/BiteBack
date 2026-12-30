import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const PLACEHOLDER_BUNDLE_ID = 'com.example.biteback';
const PLACEHOLDER_COMPANY = '[Company name]';
const PLACEHOLDER_EMAIL = '[contact email]';
const PLACEHOLDER_ASC_APP_ID = '0000000000';

const releaseCheckRoot = process.env.RELEASE_CHECK_ROOT;
const root = releaseCheckRoot
  ? releaseCheckRoot
  : join(dirname(fileURLToPath(import.meta.url)), '..');

const failures = [];

function fail(message) {
  failures.push(message);
}

function readJson(relativePath) {
  const path = join(root, relativePath);
  if (!existsSync(path)) {
    fail(`Missing ${relativePath}`);
    return null;
  }
  return JSON.parse(readFileSync(path, 'utf8'));
}

function readText(relativePath) {
  const path = join(root, relativePath);
  if (!existsSync(path)) {
    fail(`Missing ${relativePath}`);
    return '';
  }
  return readFileSync(path, 'utf8');
}

function envString(value) {
  if (typeof value === 'string' && value.trim()) return value.trim();
  return '';
}

function isTruthyFlag(value) {
  if (!value) return false;
  const normalized = value.trim().toLowerCase();
  return normalized === '1' || normalized === 'true' || normalized === 'yes';
}

function resolvedBundleId(envValues, fallback) {
  for (const value of envValues) {
    const resolved = envString(value);
    if (resolved) return resolved;
  }
  return typeof fallback === 'string' ? fallback : '';
}

function looksLikePlaceholderUrl(value) {
  return /your-project|example\.com|placeholder|localhost|127\.0\.0\.1/i.test(value);
}

const app = readJson('app.json')?.expo ?? {};
const eas = readJson('eas.json') ?? {};
const legal = readText('constants/legal.ts');
readText('store/ios/description.txt');
readText('store/ios/review-notes.txt');
const storeDir = join(root, 'store', 'ios');
const storeCopy = (
  existsSync(storeDir)
    ? readdirSync(storeDir)
        .filter((name) => name.endsWith('.txt'))
        .sort()
        .map((name) => readText(join('store', 'ios', name)))
    : []
).join('\n');

const iosBundleId = resolvedBundleId(
  [process.env.IOS_BUNDLE_IDENTIFIER, process.env.EXPO_PUBLIC_IOS_BUNDLE_IDENTIFIER],
  app.ios?.bundleIdentifier,
);
const androidPackage = resolvedBundleId(
  [process.env.ANDROID_PACKAGE, process.env.EXPO_PUBLIC_ANDROID_PACKAGE],
  app.android?.package,
);

if (!iosBundleId || iosBundleId === PLACEHOLDER_BUNDLE_ID) {
  fail(`iOS bundle identifier is still the placeholder ${PLACEHOLDER_BUNDLE_ID}`);
}
if (!androidPackage || androidPackage === PLACEHOLDER_BUNDLE_ID) {
  fail(`Android package is still the placeholder ${PLACEHOLDER_BUNDLE_ID}`);
}

if (legal.includes(PLACEHOLDER_COMPANY) || storeCopy.includes(PLACEHOLDER_COMPANY)) {
  fail(`Replace ${PLACEHOLDER_COMPANY} before a production release`);
}
if (legal.includes(PLACEHOLDER_EMAIL) || storeCopy.includes(PLACEHOLDER_EMAIL)) {
  fail(`Replace ${PLACEHOLDER_EMAIL} before a production release`);
}

if (legal.includes('Draft - owner must review before launch')) {
  fail('Remove the draft banner from constants/legal.ts before a production release');
}

const marketingPath = join(storeDir, 'marketing-url.txt');
if (existsSync(marketingPath)) {
  const marketingUrl = readFileSync(marketingPath, 'utf8').trim();
  if (/example\.com|placeholder|\[.+\]/i.test(marketingUrl)) {
    fail('Replace the marketing URL placeholder in store/ios/marketing-url.txt');
  }
}

const privacyUrl = readText('store/ios/privacy-url.txt').trim();
const supportUrl = readText('store/ios/support-url.txt').trim();
if (!privacyUrl || /example\.com|placeholder|\[.+\]/i.test(privacyUrl)) {
  fail('Replace the privacy policy URL placeholder in store/ios/privacy-url.txt');
}
if (!supportUrl || /example\.com|placeholder|\[.+\]/i.test(supportUrl)) {
  fail('Replace the support URL placeholder in store/ios/support-url.txt');
}

const supabaseUrl = envString(process.env.EXPO_PUBLIC_SUPABASE_URL);
const supabaseAnonKey = envString(process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY);
if (!supabaseUrl) fail('Missing EXPO_PUBLIC_SUPABASE_URL for production');
if (!supabaseAnonKey) fail('Missing EXPO_PUBLIC_SUPABASE_ANON_KEY for production');
if (supabaseUrl && looksLikePlaceholderUrl(supabaseUrl)) {
  fail('EXPO_PUBLIC_SUPABASE_URL still looks like a placeholder');
}
if (supabaseAnonKey && /your-anon-key|placeholder/i.test(supabaseAnonKey)) {
  fail('EXPO_PUBLIC_SUPABASE_ANON_KEY still looks like a placeholder');
}

if (isTruthyFlag(envString(process.env.EXPO_PUBLIC_DEMO))) {
  fail('EXPO_PUBLIC_DEMO must be off for a production profile');
}

const production = eas.build?.production ?? {};
const profileEnvs = [production.env, production.ios?.env, production.android?.env];
if (profileEnvs.some((env) => env && isTruthyFlag(String(env.EXPO_PUBLIC_DEMO ?? '')))) {
  fail('EXPO_PUBLIC_DEMO must be off in the eas.json production profile');
}

const savedProjectId = app.extra?.eas?.projectId;
const projectId =
  envString(process.env.EAS_PROJECT_ID) ||
  envString(process.env.EXPO_PUBLIC_EAS_PROJECT_ID) ||
  (typeof savedProjectId === 'string' ? savedProjectId.trim() : '');
if (!projectId) {
  fail('Missing EAS_PROJECT_ID. Run npx eas-cli@16.32.0 init and set the project id.');
}

const ascAppId = eas.submit?.production?.ios?.ascAppId;
if (!ascAppId || String(ascAppId) === PLACEHOLDER_ASC_APP_ID) {
  fail(`Replace submit.production.ios.ascAppId (placeholder ${PLACEHOLDER_ASC_APP_ID})`);
}

if (failures.length > 0) {
  console.error('Release check failed:');
  for (const failure of failures) console.error(`- ${failure}`);
  process.exit(1);
}

console.log('Release check passed');
