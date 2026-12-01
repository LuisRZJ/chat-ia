const { ensureMethod, getEnvOrThrow, isCloudAuthorized, readJsonBody } = require('../server/cloud/cloud-auth');
const { searchWeb } = require('../server/cloud/search-provider');

module.exports = async function handler(req, res) {
  if (!ensureMethod(req, res, ['POST'])) return;

  try {
    // Misma autorización que el respaldo cloud: la clave del proveedor de
    // búsqueda nunca queda expuesta y el endpoint no es un proxy público.
    const secret = getEnvOrThrow('BACKUP_SECRET_KEY');
    if (!isCloudAuthorized(req, secret)) {
      return res.status(401).json({
        success: false,
        error: 'Acceso no autorizado.',
      });
    }

    const body = await readJsonBody(req);
    const query = body && typeof body.query === 'string' ? body.query.trim() : '';
    if (!query) {
      return res.status(400).json({
        success: false,
        error: 'Falta la consulta de búsqueda.',
      });
    }

    const maxResults = Number(body.max_results) || 5;
    const results = await searchWeb(query, maxResults);

    return res.status(200).json({
      success: true,
      query,
      results,
    });
  } catch (error) {
    console.error('Error en /api/search:', error);
    const mappedStatus = [400, 401, 403, 404, 409, 422, 429].includes(error.status)
      ? error.status
      : 500;
    return res.status(mappedStatus).json({
      success: false,
      error: error.message || 'No se pudo completar la búsqueda.',
    });
  }
};
