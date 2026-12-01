const {
  SESSION_MAX_AGE_SECONDS,
  clearSessionCookie,
  ensureMethod,
  getEnvOrThrow,
  readJsonBody,
  setSessionCookie,
} = require('../../server/cloud/cloud-auth');

module.exports = async function handler(req, res) {
  if (!ensureMethod(req, res, ['POST'])) return;

  try {
    const expectedSecret = getEnvOrThrow('BACKUP_SECRET_KEY');
    const body = await readJsonBody(req);
    const password = body && body.password ? String(body.password) : '';

    if (!password || password !== expectedSecret) {
      clearSessionCookie(res);
      return res.status(401).json({
        success: false,
        error: 'Contrasena incorrecta para desbloquear el sistema cloud.',
      });
    }

    setSessionCookie(res, expectedSecret);

    return res.status(200).json({
      success: true,
      message: 'Acceso cloud habilitado.',
      ttlSeconds: SESSION_MAX_AGE_SECONDS,
    });
  } catch (error) {
    console.error('Error en /api/cloud/unlock:', error);
    const timedOut = error && error.status === 408;
    return res.status(error.status || 500).json({
      success: false,
      error: timedOut
        ? 'El servidor tardo demasiado en recibir la solicitud. Intentalo de nuevo.'
        : 'No se pudo desbloquear el acceso cloud.',
    });
  }
};
