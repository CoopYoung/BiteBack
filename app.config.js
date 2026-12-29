const { execFileSync } = require('child_process');
const appJson = require('./app.json');

function gitCommit() {
  const fromEnv = [process.env.GIT_COMMIT, process.env.EAS_BUILD_GIT_COMMIT_HASH].find(
    (value) => typeof value === 'string' && value.trim(),
  );
  if (fromEnv) {
    return fromEnv.trim().slice(0, 12);
  }
  try {
    const commit = execFileSync('git', ['rev-parse', '--short', 'HEAD'], {
      cwd: __dirname,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 3000,
    }).trim();
    return commit || 'unknown';
  } catch {
    return 'unknown';
  }
}

/** @type {import('expo/config').ExpoConfig} */
module.exports = {
  expo: {
    ...appJson.expo,
    extra: {
      ...(appJson.expo.extra ?? {}),
      gitCommit: gitCommit(),
    },
  },
};
