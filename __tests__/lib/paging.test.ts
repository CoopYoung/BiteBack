import {
  applyNewestPage,
  historyAfterFilter,
  historyCursorFrom,
  isAfterHistory,
  isAfterTimeId,
  pageLimit,
  timeIdAfterFilter,
} from '@/lib/paging';

describe('paging helpers', () => {
  it('clamps a page size', () => {
    expect(pageLimit(undefined, 20, 50)).toBe(20);
    expect(pageLimit(0, 20, 50)).toBe(1);
    expect(pageLimit(80, 20, 50)).toBe(50);
  });

  it('builds a newest-first keyset filter with a quoted timestamp', () => {
    expect(timeIdAfterFilter({ createdAt: '2026-12-01T00:00:00.000Z', id: 'abc' })).toBe(
      'created_at.lt."2026-12-01T00:00:00.000Z",and(created_at.eq."2026-12-01T00:00:00.000Z",id.lt.abc)',
    );
  });

  it('builds a score-sort keyset filter', () => {
    expect(
      historyAfterFilter('score', {
        id: 'r2',
        createdAt: '2026-12-01T00:00:00.000Z',
        sortValue: 180,
      }),
    ).toContain('calories_per_dollar.lt.180');
  });

  it('keeps null scores reachable after a non-null cursor', () => {
    const filter = historyAfterFilter('score', {
      id: 'r2',
      createdAt: '2026-12-01T00:00:00.000Z',
      sortValue: 50,
    });
    expect(filter).toContain('calories_per_dollar.is.null');
    expect(
      historyCursorFrom(
        { id: 'draft', created_at: '2026-12-01T00:00:00.000Z', total: 0, calories_per_dollar: null },
        'score',
      ).sortValue,
    ).toBeNull();
  });

  it('pages only within null scores once the cursor is null', () => {
    const filter = historyAfterFilter('score', {
      id: 'n2',
      createdAt: '2026-12-01T00:00:00.000Z',
      sortValue: null,
    });
    expect(filter).toContain('calories_per_dollar.is.null');
    expect(filter).not.toContain('calories_per_dollar.lt.');
    expect(
      isAfterHistory(
        { id: 'scored', created_at: '2026-11-01T00:00:00.000Z', total: 8, calories_per_dollar: 10 },
        'score',
        { id: 'n2', createdAt: '2026-12-01T00:00:00.000Z', sortValue: null },
      ),
    ).toBe(false);
    expect(
      isAfterHistory(
        { id: 'later-null', created_at: '2026-11-01T00:00:00.000Z', total: 0, calories_per_dollar: null },
        'score',
        { id: 'n2', createdAt: '2026-12-01T00:00:00.000Z', sortValue: null },
      ),
    ).toBe(true);
  });

  it('treats a null score as after a non-null cursor', () => {
    expect(
      isAfterHistory(
        { id: 'null-score', created_at: '2026-12-02T00:00:00.000Z', total: 0, calories_per_dollar: null },
        'score',
        { id: 'r2', createdAt: '2026-12-01T00:00:00.000Z', sortValue: 50 },
      ),
    ).toBe(true);
  });

  it('treats a later newest-first row as after the cursor', () => {
    const cursor = { id: 'b', createdAt: '2026-12-02T00:00:00.000Z' };
    expect(isAfterTimeId({ id: 'a', created_at: '2026-12-01T00:00:00.000Z' }, cursor)).toBe(true);
    expect(isAfterTimeId({ id: 'c', created_at: '2026-12-02T00:00:00.000Z' }, cursor)).toBe(false);
    expect(isAfterTimeId({ id: 'a', created_at: '2026-12-02T00:00:00.000Z' }, cursor)).toBe(true);
  });

  it('keeps a tied score behind the newer scan', () => {
    const cursor = historyCursorFrom(
      { id: 'newer', created_at: '2026-12-17T00:00:00.000Z', total: 8, calories_per_dollar: 180 },
      'score',
    );
    expect(
      isAfterHistory(
        { id: 'older', created_at: '2026-12-16T00:00:00.000Z', total: 8, calories_per_dollar: 180 },
        'score',
        cursor,
      ),
    ).toBe(true);
  });

  it('applies order, cursor, and limit on a query builder', () => {
    const query = {
      order: jest.fn(),
      or: jest.fn(),
      limit: jest.fn(),
    };
    query.order.mockReturnValue(query);
    query.or.mockReturnValue(query);
    query.limit.mockReturnValue(query);

    applyNewestPage(query, 5, { id: 'p1', createdAt: '2026-12-01T00:00:00.000Z' });

    expect(query.order).toHaveBeenCalledWith('created_at', { ascending: false });
    expect(query.order).toHaveBeenCalledWith('id', { ascending: false });
    expect(query.or).toHaveBeenCalled();
    expect(query.limit).toHaveBeenCalledWith(5);
  });
});
