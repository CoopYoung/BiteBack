import { supabase } from '@/lib/supabase';
import { withOfflineCache } from '@/lib/api/cache';
import {
  demoDeleteEditorPick,
  demoFetchCityProgress,
  demoListEditorPicks,
  demoUpsertEditorPick,
  isDemoMode,
} from '@/lib/demo';
import {
  cityProgressFromCounts,
  clipEditorNote,
  type CityProgress,
  type EditorPick,
  type FallbackCity,
} from '@/lib/coldStart';
import { cityKey } from '@/lib/restaurantKeys';
import { CITY_MAX, RESTAURANT_NAME_MAX, clipText } from '@/lib/textLimits';

function asInt(value: unknown): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? Math.max(0, Math.floor(parsed)) : 0;
}

function asFallback(value: unknown): FallbackCity[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((row) => {
      if (!row || typeof row !== 'object') return null;
      const item = row as Record<string, unknown>;
      const city = typeof item.city === 'string' ? item.city : '';
      const key = typeof item.city_key === 'string' ? item.city_key : cityKey(city);
      if (!key) return null;
      return {
        city: city || key,
        cityKey: key,
        scanCount: asInt(item.scan_count),
        dinerCount: asInt(item.diner_count),
      };
    })
    .filter((row): row is FallbackCity => row != null);
}

function asPick(value: unknown): EditorPick | null {
  if (!value || typeof value !== 'object') return null;
  const item = value as Record<string, unknown>;
  const id = typeof item.id === 'string' ? item.id : '';
  const restaurantName = typeof item.restaurant_name === 'string' ? item.restaurant_name : '';
  if (!id || !restaurantName) return null;
  return {
    id,
    city: typeof item.city === 'string' ? item.city : '',
    cityKey: typeof item.city_key === 'string' ? item.city_key : '',
    restaurantName,
    note: typeof item.note === 'string' ? item.note : '',
  };
}

function asProgress(city: string, value: unknown): CityProgress {
  const row = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  const picks = Array.isArray(row.editor_picks)
    ? row.editor_picks.map(asPick).filter((pick): pick is EditorPick => pick != null)
    : [];
  return cityProgressFromCounts({
    city: typeof row.city === 'string' && row.city ? row.city : city,
    country: typeof row.country === 'string' ? row.country : null,
    scanCount: asInt(row.scan_count),
    backedScanCount: asInt(row.backed_scan_count),
    unbackedScanCount: asInt(row.unbacked_scan_count),
    dinerCount: asInt(row.diner_count),
    restaurantCount: asInt(row.restaurant_count),
    qualifyingRestaurants: row.go_avoid_unlocked === true ? 1 : 0,
    goAvoidUnlocked:
      typeof row.go_avoid_unlocked === 'boolean' ? row.go_avoid_unlocked : undefined,
    fallbackCities: asFallback(row.fallback_cities),
    editorPicks: picks,
  });
}

async function cacheUserId(): Promise<string> {
  const { data } = await supabase.auth.getSession();
  return data.session?.user?.id ?? 'anon';
}

export async function fetchCityProgress(city: string): Promise<CityProgress> {
  const trimmed = clipText(city, CITY_MAX);
  if (isDemoMode()) return demoFetchCityProgress(trimmed);
  const userId = await cacheUserId();
  return withOfflineCache(
    `cache:city-progress:${userId}:${cityKey(trimmed) || 'none'}`,
    async () => {
      const { data, error } = await supabase.rpc('get_city_progress', { p_city: trimmed });
      if (error) throw error;
      return asProgress(trimmed, data);
    },
    'Failed to fetch city progress',
    { skipUnreadableCache: true },
  );
}

export async function fetchCityEditorPicks(city: string): Promise<EditorPick[]> {
  const trimmed = clipText(city, CITY_MAX);
  if (isDemoMode()) return demoListEditorPicks(trimmed);
  const { data, error } = await supabase.rpc('list_city_editor_picks', {
    p_city: trimmed,
    p_country: null,
  });
  if (error) throw new Error(error.message);
  return ((data ?? []) as unknown[]).map(asPick).filter((pick): pick is EditorPick => pick != null);
}

export async function saveCityEditorPick(
  city: string,
  restaurantName: string,
  note: string,
): Promise<string> {
  const nextCity = clipText(city, CITY_MAX);
  const nextName = clipText(restaurantName, RESTAURANT_NAME_MAX);
  const nextNote = clipEditorNote(note);
  if (isDemoMode()) return demoUpsertEditorPick(nextCity, nextName, nextNote);
  const { data, error } = await supabase.rpc('upsert_city_editor_pick', {
    p_city: nextCity,
    p_restaurant: nextName,
    p_note: nextNote,
    p_country: null,
  });
  if (error) throw new Error(error.message);
  return typeof data === 'string' ? data : '';
}

export async function deleteCityEditorPick(id: string): Promise<void> {
  if (isDemoMode()) {
    demoDeleteEditorPick(id);
    return;
  }
  const { error } = await supabase.rpc('delete_city_editor_pick', { p_id: id });
  if (error) throw new Error(error.message);
}
