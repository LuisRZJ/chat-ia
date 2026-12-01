const { getEnvOrThrow } = require('./cloud-auth');

const GITHUB_API_VERSION = '2022-11-28';

function getBackupConfig() {
  return {
    owner: getEnvOrThrow('GITHUB_USERNAME'),
    repo: getEnvOrThrow('GITHUB_REPO'),
    token: getEnvOrThrow('GITHUB_BACKUP_TOKEN'),
    branch: process.env.GITHUB_BACKUP_BRANCH || 'main',
    backupPath: process.env.GITHUB_BACKUP_PATH || 'backups/latest.json',
  };
}

function encodeRepoPath(pathValue) {
  return String(pathValue)
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
}

async function githubRequest(config, endpoint, options = {}) {
  let response;
  try {
    response = await fetch(`https://api.github.com${endpoint}`, {
      method: options.method || 'GET',
      headers: {
        Authorization: `Bearer ${config.token}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': GITHUB_API_VERSION,
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(options.body ? { body: JSON.stringify(options.body) } : {}),
      // Sin límite, una red lenta puede dejar la petición colgada minutos.
      signal: AbortSignal.timeout(15000),
    });
  } catch (error) {
    if (error && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
      const timeoutError = new Error('GitHub no respondio a tiempo. Intentalo de nuevo.');
      timeoutError.status = 504;
      throw timeoutError;
    }
    throw error;
  }

  const contentType = response.headers.get('content-type') || '';
  const payload = contentType.includes('application/json')
    ? await response.json().catch(() => null)
    : await response.text().catch(() => null);

  if (!response.ok) {
    const error = new Error((payload && payload.message) || `Error GitHub (${response.status})`);
    error.status = response.status;
    error.payload = payload;
    throw error;
  }

  return payload;
}

async function getRemoteBackupFile(config) {
  const encodedPath = encodeRepoPath(config.backupPath);

  try {
    const payload = await githubRequest(
      config,
      `/repos/${encodeURIComponent(config.owner)}/${encodeURIComponent(config.repo)}/contents/${encodedPath}?ref=${encodeURIComponent(config.branch)}`
    );

    const rawContent = Buffer.from(String(payload.content || '').replace(/\n/g, ''), 'base64').toString('utf8');

    return {
      exists: true,
      sha: payload.sha,
      size: payload.size,
      path: payload.path,
      rawContent,
    };
  } catch (error) {
    if (error.status === 404) {
      return {
        exists: false,
        sha: null,
        size: 0,
        path: config.backupPath,
        rawContent: null,
      };
    }

    throw error;
  }
}

async function putRemoteBackupFile(config, payloadString, commitMessage, sha = null) {
  const encodedPath = encodeRepoPath(config.backupPath);
  const contentBase64 = Buffer.from(payloadString, 'utf8').toString('base64');

  const body = {
    message: commitMessage,
    content: contentBase64,
    branch: config.branch,
  };

  if (sha) {
    body.sha = sha;
  }

  return githubRequest(
    config,
    `/repos/${encodeURIComponent(config.owner)}/${encodeURIComponent(config.repo)}/contents/${encodedPath}`,
    {
      method: 'PUT',
      body,
    }
  );
}

module.exports = {
  getBackupConfig,
  getRemoteBackupFile,
  putRemoteBackupFile,
};
