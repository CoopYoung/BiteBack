jest.mock('expo-constants', () => ({
  __esModule: true,
  default: {
    expoConfig: {
      version: '1.0.0',
      ios: { buildNumber: '1' },
      android: { versionCode: 1 },
      extra: { gitCommit: 'abc1234' },
    },
  },
}));

import { formatAppVersion, getAppVersionInfo } from '@/lib/appVersion';
import appJson from '../../app.json';

describe('getAppVersionInfo', () => {
  it('reads version, build, and commit from the Expo config', () => {
    expect(getAppVersionInfo()).toEqual({
      version: '1.0.0',
      build: '1',
      commit: 'abc1234',
    });
  });

  it('formats the version and build for display', () => {
    expect(formatAppVersion()).toBe('Version 1.0.0 (1)');
  });

  it('keeps app.json as the version and build source of truth', () => {
    expect(appJson.expo.version).toBe('1.0.0');
    expect(appJson.expo.ios.buildNumber).toBe('1');
    expect(appJson.expo.android.versionCode).toBe(1);
  });
});
