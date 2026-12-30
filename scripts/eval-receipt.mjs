#!/usr/bin/env node
/**
 * Score a real receipt photo against an expected JSON file.
 *
 *   node --import ./scripts/eval-ts-loader.mjs scripts/eval-receipt.mjs \
 *     /path/to/receipt.jpg scripts/fixtures/receipts/whataburger-2023-02-04.expected.json
 *
 * Uses the same lib/scanLogic pipeline as scan-receipt. Keys stay in the
 * environment: VISION_API_KEY, VISION_MODEL, optional VISION_API_BASE_URL and
 * VISION_FALLBACK_MODEL, USDA_API_KEY (defaults to DEMO_KEY).
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const imagePath = process.argv[2];
const expectedPath = process.argv[3];

if (!imagePath || !expectedPath) {
  console.error('Usage: node --import ./scripts/eval-ts-loader.mjs scripts/eval-receipt.mjs <image> <expected.json>');
  process.exit(2);
}

const { runReceiptScanPipeline } = await import(pathToFileURL(path.resolve('lib/scanLogic/scanPipeline.ts')).href);
const { caloriesForQuantity, searchUsdaFoodDetailed } = await import(
  pathToFileURL(path.resolve('lib/scanLogic/usdaLookup.ts')).href
);
const { itemMatchesExpected, unexpectedScanItems } = await import(
  pathToFileURL(path.resolve('lib/scanLogic/evalReceiptMatch.ts')).href
);

function mimeFromPath(filePath) {
  const lower = filePath.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  return 'image/jpeg';
}

function money(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function closeMoney(actual, expected) {
  if (actual == null || expected == null) return actual == expected;
  return Math.abs(actual - expected) <= 0.05;
}

function nameHit(actual, expectedItem) {
  return itemMatchesExpected(actual, expectedItem);
}

function quantityOk(actual, expected) {
  if (Array.isArray(expected)) return expected.includes(actual);
  return actual === expected;
}

function line(label, actual, expected, pass) {
  const mark = pass ? 'PASS' : 'FAIL';
  console.log(`${mark}  ${label}: got ${JSON.stringify(actual)}  expected ${JSON.stringify(expected)}`);
  return pass;
}

const expected = JSON.parse(fs.readFileSync(expectedPath, 'utf8'));
const imageBase64 = fs.readFileSync(imagePath).toString('base64');
const env = {
  VISION_API_KEY: process.env.VISION_API_KEY,
  VISION_API_BASE_URL: process.env.VISION_API_BASE_URL,
  VISION_MODEL: process.env.VISION_MODEL,
  VISION_FALLBACK_MODEL: process.env.VISION_FALLBACK_MODEL,
  VISION_FALLBACK_API_KEY: process.env.VISION_FALLBACK_API_KEY,
  VISION_FALLBACK_BASE_URL: process.env.VISION_FALLBACK_BASE_URL,
  VISION_TIMEOUT_MS: process.env.VISION_TIMEOUT_MS,
  VISION_TOTAL_BUDGET_MS: process.env.VISION_TOTAL_BUDGET_MS,
};

if (!env.VISION_API_KEY || !env.VISION_MODEL) {
  console.error('Set VISION_API_KEY and VISION_MODEL before running the eval.');
  process.exit(2);
}

const started = Date.now();
const scan = await runReceiptScanPipeline(env, imageBase64, mimeFromPath(imagePath));
const scanMs = Date.now() - started;

const rawDir = process.env.EVAL_RAW_DIR?.trim() || 'eval-runs';
fs.mkdirSync(rawDir, { recursive: true });
const rawPath = path.join(rawDir, `${path.basename(imagePath)}.raw.json`);
fs.writeFileSync(
  rawPath,
  JSON.stringify(
    {
      image: path.basename(imagePath),
      ok: scan.ok,
      rawResponses: scan.ok ? scan.rawResponses : [],
      receipt: scan.ok ? scan.receipt : null,
      reason: scan.ok ? null : scan.reason,
    },
    null,
    2,
  ),
);
console.log(`raw model JSON: ${rawPath}`);

if (!scan.ok) {
  console.error(`Scan failed: ${scan.reason}`);
  process.exit(1);
}

const usdaKey = process.env.USDA_API_KEY?.trim() || 'DEMO_KEY';
const nutritionStarted = Date.now();
const nutrition = [];
for (const item of scan.receipt.items) {
  const lookup = await searchUsdaFoodDetailed(item.name, usdaKey);
  const match = lookup.ok ? lookup.match : null;
  nutrition.push({
    name: item.name,
    quantity: item.quantity,
    calories: match ? caloriesForQuantity(match.kcalPerServing, item.quantity) : null,
    matchedFood: match?.description ?? null,
    confidence: match?.confidence ?? null,
    error: lookup.ok ? null : lookup.reason,
  });
}
const nutritionMs = Date.now() - nutritionStarted;

let passed = 0;
let failed = 0;
function check(label, actual, expectedValue, pass) {
  if (line(label, actual, expectedValue, pass)) passed += 1;
  else failed += 1;
}

const restaurantOk =
  scan.receipt.restaurantName.trim().toLowerCase() === String(expected.restaurantName).trim().toLowerCase();
check('restaurantName', scan.receipt.restaurantName, expected.restaurantName, restaurantOk);
check('city', scan.receipt.city, expected.city, scan.receipt.city.trim().toLowerCase() === String(expected.city).toLowerCase());
check('date', scan.receipt.date, expected.date, scan.receipt.date === expected.date);
check('subtotal', scan.receipt.subtotal, expected.subtotal, closeMoney(money(scan.receipt.subtotal), expected.subtotal));
check('tax', scan.receipt.tax, expected.tax, closeMoney(money(scan.receipt.tax), expected.tax));
check('total', scan.receipt.total, expected.total, closeMoney(money(scan.receipt.total), expected.total));

for (const forbidden of expected.forbiddenItemNames ?? []) {
  const hit = scan.receipt.items.find((item) => item.name.toLowerCase().includes(String(forbidden).toLowerCase()) && !/taquito|coke|picante/i.test(item.name));
  const allowedModifier = (expected.allowedModifiers ?? []).some(
    (mod) => String(mod).toLowerCase() === String(forbidden).toLowerCase(),
  );
  const asOwnItem = scan.receipt.items.some(
    (item) => item.name.trim().toLowerCase() === String(forbidden).toLowerCase(),
  );
  const pass = allowedModifier ? !asOwnItem : !hit && !asOwnItem;
  check(`no item ${forbidden}`, scan.receipt.items.map((item) => item.name), `absent as its own item`, pass);
}

const extras = unexpectedScanItems(
  scan.receipt.items.map((item) => item.name),
  expected.items ?? [],
);
check('no unexpected extra items', extras, [], extras.length === 0);

for (const expectedItem of expected.items ?? []) {
  const found = scan.receipt.items.find((item) => nameHit(item.name, expectedItem));
  check(`item ${expectedItem.name} present`, found?.name ?? null, expectedItem.name, Boolean(found));
  if (!found) continue;
  check(
    `item ${expectedItem.name} qty`,
    found.quantity,
    expectedItem.quantity,
    quantityOk(found.quantity, expectedItem.quantity),
  );
  check(
    `item ${expectedItem.name} line total`,
    found.price,
    expectedItem.lineTotal,
    closeMoney(found.price, expectedItem.lineTotal),
  );
  const food = nutrition.find((row) => row.name === found.name);
  const calories = food?.calories ?? null;
  const range = expectedItem.caloriesTotal;
  const caloriePass =
    range && calories != null ? calories >= range.min && calories <= range.max : calories != null;
  check(
    `item ${expectedItem.name} calories (${food?.matchedFood ?? 'no match'})`,
    calories,
    range ?? 'matched',
    caloriePass,
  );
}

console.log('');
console.log(`consistency: ${scan.consistency.flag}  winning attempt: ${scan.winningAttempt}`);
console.log(`model: ${scan.model}  provider: ${scan.provider}`);
console.log(
  `tokens: prompt ${scan.usage.promptTokens}, completion ${scan.usage.completionTokens}, total ${scan.usage.totalTokens}`,
);
console.log(`estimated cost: $${scan.estimatedCostUsd.toFixed(6)}`);
console.log(`latency: scan ${scanMs} ms, nutrition ${nutritionMs} ms`);
console.log(`summary: ${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
