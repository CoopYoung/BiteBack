import { readFileSync } from 'node:fs';
import path from 'node:path';

const limits = readFileSync(
  path.join(__dirname, '../../supabase/migrations/20261230020000_score_write_limits.sql'),
  'utf8',
);
const weighting = readFileSync(
  path.join(__dirname, '../../supabase/migrations/20261230021000_bitter_score_weighting.sql'),
  'utf8',
);
const bursts = readFileSync(
  path.join(__dirname, '../../supabase/migrations/20261230022000_score_burst_moderation.sql'),
  'utf8',
);

describe('score anti-gaming migrations', () => {
  it('adds daily and weekly caps with diner-facing errors', () => {
    expect(limits).toMatch(/score_write_events/);
    expect(limits).toMatch(/ENABLE ROW LEVEL SECURITY/);
    expect(limits).toMatch(/today''s rating limit/);
    expect(limits).toMatch(/rated this restaurant enough this week/);
    expect(limits).toMatch(/today''s review limit/);
    expect(limits).toMatch(/today''s Go\/Avoid limit/);
    expect(limits).toMatch(/search_path = public, pg_temp/);
  });

  it('weights backed receipts and caps one diner, and excludes flagged ratings', () => {
    expect(weighting).toMatch(/bitter_receipt_backed/);
    expect(weighting).toMatch(/bitter_account_factor/);
    expect(weighting).toMatch(/bitter_user_receipt_cap/);
    expect(weighting).toMatch(/score_excluded/);
    expect(weighting).toMatch(/refresh_bitter_scores_compute/);
  });

  it('flags rating bursts for moderator review', () => {
    expect(bursts).toMatch(/score_abuse_flags/);
    expect(bursts).toMatch(/detect_score_rating_burst/);
    expect(bursts).toMatch(/list_open_score_flags/);
    expect(bursts).toMatch(/review_score_flag/);
    expect(bursts).toMatch(/GRANT EXECUTE ON FUNCTION public.list_open_score_flags/);
    expect(bursts).toMatch(/score_flag/);
  });
});
