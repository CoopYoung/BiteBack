import { Platform } from 'react-native';
import {
  EXPORT_CSV_FILENAME,
  EXPORT_JSON_FILENAME,
  deliverUserDataExport,
  exportJsonText,
  isExportRateLimitError,
  receiptsToCsv,
} from '@/lib/exportFiles';
import type { UserDataExport } from '@/types';

jest.mock('expo-file-system/legacy', () => ({
  cacheDirectory: 'file:///cache/',
  writeAsStringAsync: jest.fn().mockResolvedValue(undefined),
  deleteAsync: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('expo-sharing', () => ({
  isAvailableAsync: jest.fn().mockResolvedValue(true),
  shareAsync: jest.fn().mockResolvedValue(undefined),
}));

import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';

const sampleExport = {
  exported_at: '2026-12-30T01:00:00.000Z',
  user: { id: 'u1', username: 'ada', display_name: 'Ada', total_scans: 1, best_value_score: 80, is_premium: false, created_at: '2026-01-01' },
  receipts: [
    {
      id: 'r1',
      user_id: 'u1',
      restaurant_name: 'Taco, Bell',
      location_city: 'Austin',
      country: 'US',
      subtotal: 10,
      tax: 1,
      total: 11,
      total_calories: 800,
      calories_per_dollar: 72.7,
      value_score: 0,
      receipt_date: '2026-12-10',
      created_at: '2026-12-10T18:00:00.000Z',
    },
  ],
  line_items: [
    { id: 'li1', receipt_id: 'r1', item_name: 'Combo "A"', price: 11, quantity: 1, calories: 800 },
  ],
  earned_badges: [],
  posts: [],
  post_likes: [],
  post_comments: [],
  user_follows: [],
  notifications: [],
  notification_preferences: {
    user_id: 'u1',
    likes: true,
    comments: true,
    follows: true,
    go_verdicts: true,
    bitter_trends: true,
    budget_reminders: true,
    saved_changes: true,
    push_likes: false,
    push_comments: false,
    push_follows: false,
    push_go_verdicts: true,
    push_bitter_trends: false,
    push_budget_reminders: false,
    push_saved_changes: true,
    quiet_hours_enabled: true,
    quiet_hours_start: '22:00:00',
    quiet_hours_end: '08:00:00',
    updated_at: '2026-12-01T00:00:00.000Z',
  },
  push_tokens: [],
  restaurant_favorites: [],
  dish_favorites: [],
  saved_item_watch: [],
  content_reports: [],
  user_blocks: [],
  meal_ratings: [],
  monthly_budget: null,
  reviews: [],
  tag_votes: [],
  content_appeals: [],
  moderation_notices: [],
} as UserDataExport;

describe('receiptsToCsv', () => {
  it('writes a header and one row per line item', () => {
    const csv = receiptsToCsv(sampleExport.receipts, sampleExport.line_items);
    expect(csv.split('\n')[0]).toContain('receipt_id,restaurant_name');
    expect(csv).toContain('"Taco, Bell"');
    expect(csv).toContain('"Combo ""A"""');
  });

  it('neutralizes spreadsheet formulas in diner-entered text', () => {
    const receipt = {
      ...sampleExport.receipts[0],
      restaurant_name: '=HYPERLINK("http://evil.test","x")',
      location_city: '+Austin',
      country: '@US',
    };
    const items = [
      { ...sampleExport.line_items[0], item_name: '-2+3' },
      { ...sampleExport.line_items[0], id: 'li2', item_name: '\tTabbed' },
    ];
    const csv = receiptsToCsv([receipt], items);
    expect(csv).toContain(`"'=HYPERLINK(""http://evil.test"",""x"")"`);
    expect(csv).toContain("'\+Austin");
    expect(csv).toContain("'@US");
    expect(csv).toContain("'-2+3");
    expect(csv).toContain("'\tTabbed");
    expect(csv).not.toMatch(/(^|,)=/m);
  });

  it('leaves plain text and numbers unchanged', () => {
    const csv = receiptsToCsv(
      [{ ...sampleExport.receipts[0], restaurant_name: 'Taco Bell', tax: -1 }],
      sampleExport.line_items,
    );
    expect(csv).toContain(',Taco Bell,');
    expect(csv).toContain(',-1,');
    expect(csv).not.toContain("'");
  });

  it('writes a receipt row when there are no line items', () => {
    const csv = receiptsToCsv(sampleExport.receipts, []);
    expect(csv.trim().split('\n')).toHaveLength(2);
    expect(csv).toContain('r1');
  });
});

describe('export helpers', () => {
  it('pretty-prints the JSON export', () => {
    expect(exportJsonText(sampleExport)).toContain('"display_name": "Ada"');
  });

  it('detects the export rate-limit message', () => {
    expect(isExportRateLimitError(new Error('Failed to export user data: Too many exports. Try again later.'))).toBe(true);
    expect(isExportRateLimitError(new Error('offline'))).toBe(false);
  });
});

describe('deliverUserDataExport', () => {
  const originalOs = Platform.OS;

  afterEach(() => {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: originalOs });
    jest.clearAllMocks();
  });

  it('writes JSON and CSV to the cache directory and opens the share sheet on native', async () => {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'ios' });

    await expect(deliverUserDataExport(sampleExport)).resolves.toBe('shared');
    expect(FileSystem.writeAsStringAsync).toHaveBeenCalledWith(
      `file:///cache/${EXPORT_JSON_FILENAME}`,
      expect.stringContaining('"Ada"'),
    );
    expect(FileSystem.writeAsStringAsync).toHaveBeenCalledWith(
      `file:///cache/${EXPORT_CSV_FILENAME}`,
      expect.stringContaining('receipt_id'),
    );
    expect(Sharing.shareAsync).toHaveBeenCalledTimes(2);
    expect(FileSystem.deleteAsync).toHaveBeenCalledWith(
      `file:///cache/${EXPORT_JSON_FILENAME}`,
      { idempotent: true },
    );
    expect(FileSystem.deleteAsync).toHaveBeenCalledWith(
      `file:///cache/${EXPORT_CSV_FILENAME}`,
      { idempotent: true },
    );
  });

  it('downloads both files on web', async () => {
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'web' });
    const click = jest.fn();
    const anchor = { href: '', download: '', click, remove: jest.fn() };
    const createElement = jest.fn(() => anchor);
    const appendChild = jest.fn();
    (globalThis as { document?: unknown }).document = {
      createElement,
      body: { appendChild },
    };
    const createObjectURL = jest.fn(() => 'blob:export');
    const revokeObjectURL = jest.fn();
    (globalThis as { URL: { createObjectURL: unknown; revokeObjectURL: unknown } }).URL = {
      createObjectURL,
      revokeObjectURL,
    };

    await expect(deliverUserDataExport(sampleExport)).resolves.toBe('downloaded');
    expect(createElement).toHaveBeenCalledWith('a');
    expect(click).toHaveBeenCalledTimes(2);
    expect(anchor.download === EXPORT_JSON_FILENAME || anchor.download === EXPORT_CSV_FILENAME).toBe(true);
  });
});
