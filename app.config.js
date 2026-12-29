const { execSync } = require('child_process');
const appJson = require('./app.json');

function gitCommit() {
  const fromEnv = process.env.GIT_COMMIT || process.env.EAS_BUILD_GIT_COMMIT_HASH;
  if (typeof fromEnv === 'string' && fromEnv.trim()) {
    return fromEnv.trim().slice(0, 12);
  }
  try {
    return execSync('git rev-parse --short HEAD', {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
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
