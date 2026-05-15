const { parseBackupPayload } = require('../../server/cloud/backup-payload');
const { ensureMethod, getEnvOrThrow, isCloudAuthorized } = require('../../server/cloud/cloud-auth');
const { getBackupConfig, getRemoteBackupFile } = require('../../server/cloud/github-backup');

module.exports = async function handler(req, res) {
  if (!ensureMethod(req, res, ['POST'])) return;

  try {
    const secret = getEnvOrThrow('BACKUP_SECRET_KEY');
    if (!isCloudAuthorized(req, secret)) {
      return res.status(401).json({
        success: false,
        error: 'Acceso cloud no autorizado.',
      });
    }

    const config = getBackupConfig();
    const remoteFile = await getRemoteBackupFile(config);

    if (!remoteFile.exists) {
      return res.status(404).json({
        success: false,
        error: 'No existe un respaldo cloud en el repositorio configurado.',
      });
    }

    const payload = parseBackupPayload(remoteFile.rawContent);

    return res.status(200).json({
      success: true,
      payload,
      path: config.backupPath,
      branch: config.branch,
    });
  } catch (error) {
    console.error('Error en /api/cloud/restore:', error);

    const mappedStatus = [401, 403, 404, 409, 422, 429].includes(error.status)
      ? error.status
      : 500;

    return res.status(mappedStatus).json({
      success: false,
      error: error.message || 'No se pudo restaurar el respaldo cloud.',
    });
  }
};
