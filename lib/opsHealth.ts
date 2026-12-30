import type {
  OpsHealth,
  OpsHealthDayCount,
  OpsHealthErrorFingerprint,
  OpsHealthPeriod,
  OpsHealthScanDay,
} from '@/types';

export const OPS_HEALTH_PERIODS: readonly OpsHealthPeriod[] = [1, 7, 30];

export function opsHealthPeriod(value: number | null | undefined): OpsHealthPeriod {
  if (value === 1 || value === 7 || value === 30) return value;
  return 7;
}

export function opsHealthPeriodLabel(days: OpsHealthPeriod): string {
  if (days === 1) return '24h';
  if (days === 30) return '30d';
  return '7d';
}

function asInt(value: unknown): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(parsed)) return 0;
  return Math.max(0, Math.trunc(parsed));
}

function asDay(value: unknown): string {
  return typeof value === 'string' ? value.slice(0, 10) : '';
}

function asDayCounts(value: unknown): OpsHealthDayCount[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((row) => {
      if (!row || typeof row !== 'object') return null;
      const item = row as Record<string, unknown>;
      const day = asDay(item.day);
      if (!day) return null;
      return { day, count: asInt(item.count) };
    })
    .filter((row): row is OpsHealthDayCount => row != null);
}

function asScanDays(value: unknown): OpsHealthScanDay[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((row) => {
      if (!row || typeof row !== 'object') return null;
      const item = row as Record<string, unknown>;
      const day = asDay(item.day);
      if (!day) return null;
      return {
        day,
        fresh_scans: asInt(item.fresh_scans),
        cached_scans: asInt(item.cached_scans),
        refunded_scans: asInt(item.refunded_scans),
        users_at_limit: asInt(item.users_at_limit),
      };
    })
    .filter((row): row is OpsHealthScanDay => row != null);
}

function asTopErrors(value: unknown): OpsHealthErrorFingerprint[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((row) => {
      if (!row || typeof row !== 'object') return null;
      const item = row as Record<string, unknown>;
      const fingerprint = typeof item.fingerprint === 'string' ? item.fingerprint : '';
      const message = typeof item.message === 'string' ? item.message : '';
      if (!fingerprint && !message) return null;
      return {
        fingerprint,
        message: message.slice(0, 80),
        count: asInt(item.count),
      };
    })
    .filter((row): row is OpsHealthErrorFingerprint => row != null);
}

function asIso(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

export function parseOpsHealth(value: unknown, fallbackDays: OpsHealthPeriod = 7): OpsHealth {
  const row = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  return {
    days: opsHealthPeriod(typeof row.days === 'number' ? row.days : fallbackDays),
    errors_by_day: asDayCounts(row.errors_by_day),
    top_errors: asTopErrors(row.top_errors),
    scans_by_day: asScanDays(row.scans_by_day),
    global_scans_today: asInt(row.global_scans_today),
    global_scan_cap: asInt(row.global_scan_cap),
    open_reports: asInt(row.open_reports),
    pending_appeals: asInt(row.pending_appeals),
    pending_score_flags: asInt(row.pending_score_flags),
    auto_hidden_items: asInt(row.auto_hidden_items),
    exports_by_day: asDayCounts(row.exports_by_day),
    last_cleanup_app_errors: asIso(row.last_cleanup_app_errors),
    last_cleanup_read_notifications: asIso(row.last_cleanup_read_notifications),
    last_refresh_bitter_scores: asIso(row.last_refresh_bitter_scores),
    score_refresh_dirty_cities: asInt(row.score_refresh_dirty_cities),
    score_refresh_stale: row.score_refresh_stale === true,
    scan_prompt_tokens: asInt(row.scan_prompt_tokens),
    scan_completion_tokens: asInt(row.scan_completion_tokens),
    scan_total_tokens: asInt(row.scan_total_tokens),
    estimated_scan_cost_usd: (() => {
      const parsed = typeof row.estimated_scan_cost_usd === 'number'
        ? row.estimated_scan_cost_usd
        : Number(row.estimated_scan_cost_usd);
      return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
    })(),
    precheck_passed: asInt(row.precheck_passed),
    precheck_warned: asInt(row.precheck_warned),
    precheck_overridden: asInt(row.precheck_overridden),
    precheck_retaken: asInt(row.precheck_retaken),
  };
}

export function opsHealthBarWidth(count: number, max: number): `${number}%` {
  if (max <= 0 || count <= 0) return '0%';
  const pct = Math.max(8, Math.round((count / max) * 100));
  return `${Math.min(100, pct)}%`;
}

export function opsHealthMaxCount(rows: Array<{ count: number }>): number {
  return rows.reduce((max, row) => Math.max(max, row.count), 0);
}

export function opsHealthScanTotal(row: OpsHealthScanDay): number {
  return row.fresh_scans + row.cached_scans + row.refunded_scans;
}

export function formatOpsHealthWhen(value: string | null): string {
  if (!value) return 'Never';
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return 'Never';
  return date.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'UTC',
  });
}
