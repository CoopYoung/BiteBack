import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = join(__dirname, '../..');

interface LoadedConfig {
  expo?: LoadedConfig;
  name: string;
  slug: string;
  scheme: string;
  version: string;
  ios?: { bundleIdentifier?: string; supportsTablet?: boolean };
  android?: { package?: string };
  extra: { gitCommit: string; eas?: { projectId?: string }; supabaseServiceRoleKey?: string };
}

describe('dynamic app config', () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'biteback-config-'));
    copyFileSync(join(root, 'app.json'), join(dir, 'app.json'));
    copyFileSync(join(root, 'app.config.ts'), join(dir, 'app.config.ts'));
    mkdirSync(join(dir, 'empty-bin'));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  function load(project: string, overrides: Record<string, string> = {}): LoadedConfig {
    const script = `
      require('ts-node').register({
        transpileOnly: true,
        skipProject: true,
        compilerOptions: { module: 'commonjs', esModuleInterop: true, moduleResolution: 'node' },
      });
      delete process.env.GIT_COMMIT;
      delete process.env.EAS_BUILD_GIT_COMMIT_HASH;
      delete process.env.IOS_BUNDLE_IDENTIFIER;
      delete process.env.ANDROID_PACKAGE;
      delete process.env.EAS_PROJECT_ID;
      delete process.env.EXPO_PUBLIC_IOS_BUNDLE_IDENTIFIER;
      delete process.env.EXPO_PUBLIC_ANDROID_PACKAGE;
      delete process.env.EXPO_PUBLIC_EAS_PROJECT_ID;
      Object.assign(process.env, JSON.parse(process.argv[2]));
      const loaded = require(process.argv[1]);
      const factory = loaded.default ?? loaded;
      const resolved = typeof factory === 'function' ? factory({ config: {} }) : factory;
      process.stdout.write(JSON.stringify(resolved.expo ? resolved.expo : resolved));
    `;
    const result = spawnSync(
      process.execPath,
      ['-e', script, join(project, 'app.config.ts'), JSON.stringify(overrides)],
      {
        cwd: project === root ? root : dir,
        encoding: 'utf8',
        env: {
          ...process.env,
          NODE_PATH: join(root, 'node_modules'),
        },
      },
    );
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    return JSON.parse(result.stdout) as LoadedConfig;
  }

  it('adds the current project commit even when loaded from another directory', () => {
    const git = spawnSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: root, encoding: 'utf8' });
    const expected = git.status === 0 ? git.stdout.trim() : 'unknown';
    expect(load(root).extra.gitCommit).toBe(expected);
  });

  it('loads a demo build without git and falls back to an unknown commit', () => {
    const config = load(dir, {
      PATH: join(dir, 'empty-bin'),
      EXPO_PUBLIC_DEMO: '1',
      NODE_PATH: join(root, 'node_modules'),
    });
    expect(config.extra.gitCommit).toBe('unknown');
    expect(config.name).toBe('BiteBack');
    expect(config.slug).toBe('bite-back');
    expect(config.scheme).toBe('biteback');
    expect(config.version).toBe('1.0.0');
    expect(config.ios?.bundleIdentifier).toBe('com.example.biteback');
    expect(config.android?.package).toBe('com.example.biteback');
  });

  it('uses the build environment commit when git is unavailable', () => {
    const env = { PATH: join(dir, 'empty-bin'), NODE_PATH: join(root, 'node_modules') };
    expect(
      load(dir, { ...env, GIT_COMMIT: '1234567890abcdef', EAS_BUILD_GIT_COMMIT_HASH: 'fedcba987654' })
        .extra.gitCommit,
    ).toBe('1234567890ab');
    expect(
      load(dir, { ...env, GIT_COMMIT: ' ', EAS_BUILD_GIT_COMMIT_HASH: 'fedcba9876543210' }).extra
        .gitCommit,
    ).toBe('fedcba987654');
  });

  it('reads bundle id, package, and EAS project id from env', () => {
    const config = load(root, {
      IOS_BUNDLE_IDENTIFIER: 'com.biteback.app',
      ANDROID_PACKAGE: 'com.biteback.app',
      EAS_PROJECT_ID: '11111111-2222-3333-4444-555555555555',
    });
    expect(config.ios?.bundleIdentifier).toBe('com.biteback.app');
    expect(config.android?.package).toBe('com.biteback.app');
    expect(config.extra.eas?.projectId).toBe('11111111-2222-3333-4444-555555555555');
  });

  it('keeps a project id saved in app.json when env is unset', () => {
    const appPath = join(dir, 'app.json');
    const app = JSON.parse(readFileSync(appPath, 'utf8')) as {
      expo: { extra?: { eas?: { projectId?: string } } };
    };
    app.expo.extra = { eas: { projectId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee' } };
    writeFileSync(appPath, JSON.stringify(app));
    const config = load(dir, { NODE_PATH: join(root, 'node_modules') });
    expect(config.extra.eas?.projectId).toBe('aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee');
  });

  it('does not copy secret environment values into extra', () => {
    const config = load(root, {
      VISION_API_KEY: 'secret-vision',
      USDA_API_KEY: 'secret-usda',
      SUPABASE_SERVICE_ROLE_KEY: 'secret-service-role',
    });
    const serialized = JSON.stringify(config.extra);
    expect(serialized).not.toContain('secret-vision');
    expect(serialized).not.toContain('secret-usda');
    expect(serialized).not.toContain('secret-service-role');
    expect(config.extra.supabaseServiceRoleKey).toBeUndefined();
  });

  it('rejects broad Android photo access in the store check', () => {
    mkdirSync(join(dir, 'scripts'));
    mkdirSync(join(dir, 'assets', 'images'), { recursive: true });
    copyFileSync(
      join(root, 'scripts', 'check-store-config.mjs'),
      join(dir, 'scripts', 'check-store-config.mjs'),
    );
    for (const image of ['icon.png', 'splash.png']) {
      copyFileSync(join(root, 'assets', 'images', image), join(dir, 'assets', 'images', image));
    }
    const appPath = join(dir, 'app.json');
    const app = JSON.parse(readFileSync(appPath, 'utf8')) as {
      expo: { android: { permissions: string[] } };
    };
    app.expo.android.permissions.push('android.permission.READ_MEDIA_IMAGES');
    writeFileSync(appPath, JSON.stringify(app));

    const result = spawnSync(process.execPath, [join(dir, 'scripts', 'check-store-config.mjs')], {
      cwd: dir,
      encoding: 'utf8',
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Unexpected Android permission: android.permission.READ_MEDIA_IMAGES');
  });
});
