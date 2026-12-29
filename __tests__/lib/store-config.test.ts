import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(__dirname, '../..');

describe('store config', () => {
  it('passes the store readiness check', () => {
    const result = spawnSync('node', ['scripts/check-store-config.mjs'], {
      cwd: root,
      encoding: 'utf8',
    });
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('Store config check passed');
  });

  it('fails when a required permission string is missing', () => {
    const app = JSON.parse(readFileSync(join(root, 'app.json'), 'utf8')) as {
      expo: { ios: { infoPlist: { NSCameraUsageDescription: string } } };
    };
    expect(app.expo.ios.infoPlist.NSCameraUsageDescription).toContain('to scan receipts');
    expect(
      JSON.parse(readFileSync(join(root, 'app.json'), 'utf8')).expo.ios.infoPlist
        .NSPhotoLibraryUsageDescription,
    ).toContain('to pick a receipt photo');
  });
});
