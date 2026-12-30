import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, cpSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = join(__dirname, '../..');

function runReleaseCheck(cwd: string, env: Record<string, string> = {}) {
  return spawnSync(process.execPath, [join(root, 'scripts', 'release-check.mjs')], {
    cwd,
    encoding: 'utf8',
    env: {
      ...process.env,
      RELEASE_CHECK_ROOT: cwd,
      EXPO_PUBLIC_DEMO: '',
      EXPO_PUBLIC_SUPABASE_URL: '',
      EXPO_PUBLIC_SUPABASE_ANON_KEY: '',
      IOS_BUNDLE_IDENTIFIER: '',
      ANDROID_PACKAGE: '',
      EAS_PROJECT_ID: '',
      EXPO_PUBLIC_EAS_PROJECT_ID: '',
      ...env,
    },
  });
}

describe('release check', () => {
  it('fails on the current placeholder bundle IDs and legal copy', () => {
    const result = runReleaseCheck(root);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('placeholder');
    expect(result.stderr).toContain('[Company name]');
    expect(result.stderr).toContain('[contact email]');
  });

  it('does not run as part of the default store config check', () => {
    const store = spawnSync(process.execPath, [join(root, 'scripts', 'check-store-config.mjs')], {
      cwd: root,
      encoding: 'utf8',
    });
    expect(store.status).toBe(0);
  });

  describe('with a prepared tree', () => {
    let dir: string;

    beforeEach(() => {
      dir = mkdtempSync(join(tmpdir(), 'biteback-release-'));
      mkdirSync(join(dir, 'constants'));
      mkdirSync(join(dir, 'store', 'ios'), { recursive: true });
      cpSync(join(root, 'app.json'), join(dir, 'app.json'));
      cpSync(join(root, 'eas.json'), join(dir, 'eas.json'));
      writeFileSync(
        join(dir, 'constants', 'legal.ts'),
        "export const COMPANY_NAME = 'BiteBack LLC';\nexport const CONTACT_EMAIL = 'help@biteback.test';\n",
      );
      writeFileSync(join(dir, 'store', 'ios', 'description.txt'), 'BiteBack scores meals.\n');
      writeFileSync(join(dir, 'store', 'ios', 'privacy-url.txt'), 'https://biteback.test/privacy\n');
      writeFileSync(join(dir, 'store', 'ios', 'support-url.txt'), 'https://biteback.test/support\n');
      writeFileSync(join(dir, 'store', 'ios', 'review-notes.txt'), 'Sign in with the reviewer account.\n');
      const eas = JSON.parse(readFileSync(join(dir, 'eas.json'), 'utf8')) as {
        submit: { production: { ios: { ascAppId: string } } };
      };
      eas.submit.production.ios.ascAppId = '1234567890';
      writeFileSync(join(dir, 'eas.json'), JSON.stringify(eas));
      const app = JSON.parse(readFileSync(join(dir, 'app.json'), 'utf8')) as {
        expo: { ios: { bundleIdentifier: string }; android: { package: string } };
      };
      app.expo.ios.bundleIdentifier = 'com.biteback.app';
      app.expo.android.package = 'com.biteback.app';
      writeFileSync(join(dir, 'app.json'), JSON.stringify(app));
    });

    afterEach(() => {
      rmSync(dir, { recursive: true, force: true });
    });

    const readyEnv = {
      EXPO_PUBLIC_SUPABASE_URL: 'https://abcd.supabase.co',
      EXPO_PUBLIC_SUPABASE_ANON_KEY: 'public-anon-key',
      EAS_PROJECT_ID: '11111111-2222-3333-4444-555555555555',
    };

    it('passes when production identifiers and public env are set', () => {
      const result = runReleaseCheck(dir, readyEnv);
      expect(result.status).toBe(0);
      expect(result.stdout).toContain('Release check passed');
    });

    it('fails on remaining store copy and legal draft placeholders', () => {
      writeFileSync(join(dir, 'store', 'ios', 'copyright.txt'), 'Copyright © 2026 [Company name]\n');
      writeFileSync(join(dir, 'store', 'ios', 'marketing-url.txt'), 'https://example.com/biteback\n');
      writeFileSync(
        join(dir, 'constants', 'legal.ts'),
        "export const DRAFT_NOTICE = 'Draft - owner must review before launch';\n",
      );
      const result = runReleaseCheck(dir, readyEnv);
      expect(result.status).toBe(1);
      expect(result.stderr).toContain('[Company name]');
      expect(result.stderr).toContain('marketing-url.txt');
      expect(result.stderr).toContain('draft banner');
    });

    it('accepts an EAS project id saved in app.json', () => {
      const app = JSON.parse(readFileSync(join(dir, 'app.json'), 'utf8')) as {
        expo: { extra?: unknown };
      };
      app.expo.extra = { eas: { projectId: readyEnv.EAS_PROJECT_ID } };
      writeFileSync(join(dir, 'app.json'), JSON.stringify(app));
      const result = runReleaseCheck(dir, { ...readyEnv, EAS_PROJECT_ID: '' });
      expect(result.status).toBe(0);
    });

    it('fails when the EAS production profile enables demo mode', () => {
      const eas = JSON.parse(readFileSync(join(dir, 'eas.json'), 'utf8')) as {
        build: { production: { env: Record<string, string> } };
      };
      eas.build.production.env.EXPO_PUBLIC_DEMO = '1';
      writeFileSync(join(dir, 'eas.json'), JSON.stringify(eas));
      const result = runReleaseCheck(dir, readyEnv);
      expect(result.status).toBe(1);
      expect(result.stderr).toContain('EXPO_PUBLIC_DEMO must be off in the eas.json production profile');
    });

    it('fails when EXPO_PUBLIC_DEMO is enabled', () => {
      const result = runReleaseCheck(dir, { ...readyEnv, EXPO_PUBLIC_DEMO: '1' });
      expect(result.status).toBe(1);
      expect(result.stderr).toContain('EXPO_PUBLIC_DEMO must be off');
    });

    it('fails when production Supabase env is missing', () => {
      const result = runReleaseCheck(dir, { EAS_PROJECT_ID: readyEnv.EAS_PROJECT_ID });
      expect(result.status).toBe(1);
      expect(result.stderr).toContain('Missing EXPO_PUBLIC_SUPABASE_URL');
      expect(result.stderr).toContain('Missing EXPO_PUBLIC_SUPABASE_ANON_KEY');
    });

    it('fails when bundle IDs are still placeholders even if env is otherwise ready', () => {
      const app = JSON.parse(readFileSync(join(dir, 'app.json'), 'utf8')) as {
        expo: { ios: { bundleIdentifier: string }; android: { package: string } };
      };
      app.expo.ios.bundleIdentifier = 'com.example.biteback';
      app.expo.android.package = 'com.example.biteback';
      writeFileSync(join(dir, 'app.json'), JSON.stringify(app));
      const result = runReleaseCheck(dir, readyEnv);
      expect(result.status).toBe(1);
      expect(result.stderr).toContain('com.example.biteback');
    });
  });
});
