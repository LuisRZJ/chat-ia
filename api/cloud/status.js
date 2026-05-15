const { ensureMethod, getEnvOrThrow, isCloudAuthorized } = require('../../server/cloud/cloud-auth');
const { parseBackupPayload } = require('../../server/cloud/backup-payload');
const { getBackupConfig, getRemoteBackupFile } = require('../../server/cloud/github-backup');

module.exports = async function handler(req, res) {
  if (!ensureMethod(req, res, ['GET'])) return;

  try {
    const secret = getEnvOrThrow('BACKUP_SECRET_KEY');
    const authorized = isCloudAuthorized(req, secret);

    if (!authorized) {
      return res.status(200).json({
        success: true,
        authenticated: false,
        hasBackup: false,
      });
    }

    const config = getBackupConfig();
    const remoteFile = await getRemoteBackupFile(config);

    if (!remoteFile.exists) {
      return res.status(200).json({
        success: true,
        authenticated: true,
        hasBackup: false,
      });
    }

    const payload = parseBackupPayload(remoteFile.rawContent);

    return res.status(200).json({
      success: true,
      authenticated: true,
      hasBackup: true,
      modifiedAt: payload.modifiedAt,
      checksum: payload.checksum,
      version: payload.version,
      size: remoteFile.size,
      path: config.backupPath,
      branch: config.branch,
    });
  } catch (error) {
    console.error('Error en /api/cloud/status:', error);

    const mappedStatus = [401, 403, 404, 409, 422, 429].includes(error.status)
      ? error.status
      : 500;

    return res.status(mappedStatus).json({
      success: false,
      error: error.message || 'No se pudo consultar el estado cloud.',
    });
  }
};
