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

  it('declares export compliance, privacy manifests, and phone-only iOS', () => {
    const ios = JSON.parse(readFileSync(join(root, 'app.json'), 'utf8')).expo.ios as {
      supportsTablet: boolean;
      infoPlist: { ITSAppUsesNonExemptEncryption: boolean };
      privacyManifests: { NSPrivacyAccessedAPITypes: { NSPrivacyAccessedAPIType: string }[] };
    };
    expect(ios.infoPlist.ITSAppUsesNonExemptEncryption).toBe(false);
    expect(ios.supportsTablet).toBe(false);
    const apis = ios.privacyManifests.NSPrivacyAccessedAPITypes.map(
      (entry) => entry.NSPrivacyAccessedAPIType,
    );
    expect(apis).toEqual(
      expect.arrayContaining([
        'NSPrivacyAccessedAPICategoryUserDefaults',
        'NSPrivacyAccessedAPICategoryFileTimestamp',
        'NSPrivacyAccessedAPICategoryDiskSpace',
        'NSPrivacyAccessedAPICategorySystemBootTime',
      ]),
    );
  });
});

