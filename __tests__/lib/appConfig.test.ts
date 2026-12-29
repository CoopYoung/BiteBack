import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = join(__dirname, '../..');

interface LoadedConfig {
  expo: {
    name: string;
    slug: string;
    scheme: string;
    version: string;
    extra: { gitCommit: string };
  };
}

describe('dynamic app config', () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'biteback-config-'));
    copyFileSync(join(root, 'app.json'), join(dir, 'app.json'));
    copyFileSync(join(root, 'app.config.js'), join(dir, 'app.config.js'));
    mkdirSync(join(dir, 'empty-bin'));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  function load(project: string, overrides: Record<string, string> = {}): LoadedConfig {
    const script = "\n      delete process.env.GIT_COMMIT;\n      delete process.env.EAS_BUILD_GIT_COMMIT_HASH;\n      Object.assign(process.env, JSON.parse(process.argv[2]));\n      process.stdout.write(JSON.stringify(require(process.argv[1])));\n    ";
    const result = spawnSync(
      process.execPath,
      ['-e', script, join(project, 'app.config.js'), JSON.stringify(overrides)],
      { cwd: dir, encoding: 'utf8' },
    );
    expect(result.status).toBe(0);
    return JSON.parse(result.stdout) as LoadedConfig;
  }

  it('adds the current project commit even when loaded from another directory', () => {
    const git = spawnSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: root, encoding: 'utf8' });
    const expected = git.status === 0 ? git.stdout.trim() : 'unknown';
    expect(load(root).expo.extra.gitCommit).toBe(expected);
  });

  it('loads a demo build without git and falls back to an unknown commit', () => {
    const config = load(dir, { PATH: join(dir, 'empty-bin'), EXPO_PUBLIC_DEMO: '1' });
    expect(config.expo.extra.gitCommit).toBe('unknown');
    expect(config.expo.name).toBe('BiteBack');
    expect(config.expo.slug).toBe('bite-back');
    expect(config.expo.scheme).toBe('biteback');
    expect(config.expo.version).toBe('1.0.0');
  });

  it('uses the build environment commit when git is unavailable', () => {
    const env = { PATH: join(dir, 'empty-bin') };
    expect(
      load(dir, { ...env, GIT_COMMIT: '1234567890abcdef', EAS_BUILD_GIT_COMMIT_HASH: 'fedcba987654' })
        .expo.extra.gitCommit,
    ).toBe('1234567890ab');
    expect(
      load(dir, { ...env, GIT_COMMIT: ' ', EAS_BUILD_GIT_COMMIT_HASH: 'fedcba9876543210' }).expo.extra
        .gitCommit,
    ).toBe('fedcba987654');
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
