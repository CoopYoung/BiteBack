import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = join(__dirname, '../..');

describe('generated location permissions', () => {
  it('generates only the foreground iOS location permission', () => {
    const expo = require.resolve('expo/bin/cli');
    const result = spawnSync(process.execPath, [expo, 'config', '--type', 'introspect', '--json'], {
      cwd: root,
      encoding: 'utf8',
      env: {
        ...process.env,
        CI: '1',
        EXPO_NO_TELEMETRY: '1',
        IOS_BUNDLE_IDENTIFIER: 'com.example.biteback.test',
      },
    });
    expect(result.stderr).not.toContain('Error:');
    expect(result.status).toBe(0);
    const config = JSON.parse(result.stdout);
    const plist = config.ios.infoPlist as Record<string, unknown>;
    expect(Object.keys(plist).filter((key) => /location/i.test(key))).toEqual([
      'NSLocationWhenInUseUsageDescription',
    ]);
    expect(plist.NSLocationWhenInUseUsageDescription).toContain('nearby restaurants');
    expect(plist.UIBackgroundModes ?? []).not.toContain('location');
    expect(config.android.permissions ?? []).not.toContain('android.permission.ACCESS_BACKGROUND_LOCATION');
  }, 60000);

  it.each(['locationAlwaysPermission', 'locationAlwaysAndWhenInUsePermission'])(
    'rejects a missing %s setting',
    (setting) => {
      const dir = mkdtempSync(join(tmpdir(), 'biteback-location-config-'));
      try {
        mkdirSync(join(dir, 'scripts'));
        const app = JSON.parse(readFileSync(join(root, 'app.json'), 'utf8'));
        const plugin = app.expo.plugins.find(
          (entry: unknown) => Array.isArray(entry) && entry[0] === 'expo-location',
        );
        delete plugin[1][setting];
        writeFileSync(join(dir, 'app.json'), JSON.stringify(app));
        copyFileSync(join(root, 'scripts/check-store-config.mjs'), join(dir, 'scripts/check-store-config.mjs'));
        const result = spawnSync('node', ['scripts/check-store-config.mjs'], { cwd: dir, encoding: 'utf8' });
        expect(result.status).toBe(1);
        expect(result.stdout + result.stderr).toContain(
          'expo-location must disable generated Always location purpose strings',
        );
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    },
  );
});
