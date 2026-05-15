const { buildBackupPayload } = require('../../server/cloud/backup-payload');
const {
  ensureMethod,
  getEnvOrThrow,
  isCloudAuthorized,
  readJsonBody,
} = require('../../server/cloud/cloud-auth');
const {
  getBackupConfig,
  getRemoteBackupFile,
  putRemoteBackupFile,
} = require('../../server/cloud/github-backup');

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

    const body = await readJsonBody(req);
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return res.status(400).json({
        success: false,
        error: 'El cuerpo de la solicitud no es valido.',
      });
    }

    if (!body.data || typeof body.data !== 'object' || Array.isArray(body.data)) {
      return res.status(400).json({
        success: false,
        error: 'No se recibio el bloque de datos a respaldar.',
      });
    }

    const config = getBackupConfig();
    const payload = buildBackupPayload(body.data);
    const payloadString = JSON.stringify(payload, null, 2);

    const commitMessage = `Backup AXIOM ${payload.modifiedAt}`;

    let remoteFile = await getRemoteBackupFile(config);
    let writeResult;

    try {
      writeResult = await putRemoteBackupFile(config, payloadString, commitMessage, remoteFile.sha);
    } catch (error) {
      if (error.status !== 409) throw error;

      // Reintento unico tras refrescar SHA remoto para evitar conflictos por escritura concurrente.
      remoteFile = await getRemoteBackupFile(config);
      writeResult = await putRemoteBackupFile(config, payloadString, commitMessage, remoteFile.sha);
    }

    return res.status(200).json({
      success: true,
      modifiedAt: payload.modifiedAt,
      checksum: payload.checksum,
      path: config.backupPath,
      branch: config.branch,
      commitSha: writeResult && writeResult.commit ? writeResult.commit.sha : null,
    });
  } catch (error) {
    console.error('Error en /api/cloud/backup:', error);

    const mappedStatus = [401, 403, 404, 409, 422, 429].includes(error.status)
      ? error.status
      : 500;

    return res.status(mappedStatus).json({
      success: false,
      error: error.message || 'No se pudo generar el respaldo cloud.',
    });
  }
};
