import '../__mocks__/supabase-module-mock';
import { mockSupabase, resetSupabaseMocks } from '../__mocks__/supabase';
import {
  deleteCityEditorPick,
  fetchCityEditorPicks,
  fetchCityProgress,
  saveCityEditorPick,
} from '@/lib/api';
import { cityProgressCopy } from '@/lib/coldStart';

describe('city cold start API', () => {
  beforeEach(() => {
    resetSupabaseMocks();
  });

  it('maps progress aggregates and editor picks', async () => {
    mockSupabase.rpc.mockResolvedValueOnce({
      data: {
        city: 'Boise',
        city_key: 'boise',
        country: 'US',
        scan_count: 2,
        backed_scan_count: 1,
        unbacked_scan_count: 1,
        diner_count: 1,
        restaurant_count: 1,
        go_avoid_unlocked: false,
        fallback_cities: [{ city: 'Austin', city_key: 'austin', scan_count: 20, diner_count: 6 }],
        editor_picks: [
          {
            id: 'p1',
            city: 'Boise',
            city_key: 'boise',
            restaurant_name: 'Local Table',
            note: 'Lunch',
          },
        ],
      },
      error: null,
    });
    const progress = await fetchCityProgress('Boise');
    expect(progress.backedScanCount).toBe(1);
    expect(progress.fallbackCities[0]?.city).toBe('Austin');
    expect(progress.editorPicks[0]?.restaurantName).toBe('Local Table');

    mockSupabase.rpc.mockResolvedValueOnce({
      data: [{ id: 'p1', city: 'Boise', city_key: 'boise', restaurant_name: 'Local Table', note: 'Lunch' }],
      error: null,
    });
    await expect(fetchCityEditorPicks('Boise')).resolves.toHaveLength(1);

    mockSupabase.rpc.mockResolvedValueOnce({ data: 'p1', error: null });
    await expect(saveCityEditorPick('Boise', 'Local Table', 'Lunch')).resolves.toBe('p1');

    mockSupabase.rpc.mockResolvedValueOnce({ data: null, error: null });
    await expect(deleteCityEditorPick('p1')).resolves.toBeUndefined();
  });

  it('throws when the progress RPC fails', async () => {
    mockSupabase.rpc.mockResolvedValueOnce({ data: null, error: { message: 'nope' } });
    await expect(fetchCityProgress('Boise')).rejects.toThrow('Failed to fetch city progress');
  });

  it('keeps a city sparse when scans are spread across restaurants', async () => {
    mockSupabase.rpc.mockResolvedValueOnce({
      data: {
        city: 'Boise',
        city_key: 'boise',
        country: 'US',
        scan_count: 6,
        backed_scan_count: 6,
        unbacked_scan_count: 0,
        diner_count: 3,
        restaurant_count: 6,
        go_avoid_unlocked: false,
        sparse: true,
        fallback_cities: [{ city: 'Austin', city_key: 'austin', scan_count: 20, diner_count: 6 }],
        editor_picks: [
          { id: 'p1', city: 'Boise', city_key: 'boise', restaurant_name: 'Local Table', note: 'Lunch' },
        ],
      },
      error: null,
    });
    const progress = await fetchCityProgress('Boise');
    expect(progress.goAvoidUnlocked).toBe(false);
    expect(progress.sparse).toBe(true);
    expect(progress.editorPicks).toHaveLength(1);
    expect(progress.fallbackCities).toHaveLength(1);
    const copy = cityProgressCopy(progress).body;
    expect(copy).toContain('same restaurant');
    expect(copy).not.toContain('0 more');
  });
});
