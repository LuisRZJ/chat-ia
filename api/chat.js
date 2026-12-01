const { Readable } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const { ensureMethod, isCloudAuthorized, readJsonBody } = require('../server/cloud/cloud-auth');

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!ensureMethod(req, res, ['GET', 'POST'])) return;

  const secret = process.env.BACKUP_SECRET_KEY;
  if (!secret) {
    return res.status(503).json({ error: 'Falta configurar BACKUP_SECRET_KEY en el servidor.' });
  }
  if (!isCloudAuthorized(req, secret)) {
    return res.status(401).json({ error: 'Desbloquea el acceso remoto en Ajustes para usar el chat.' });
  }

  const apiKey = process.env.OPENROUTER_API_KEY?.trim();
  if (!apiKey) {
    return res.status(503).json({ error: 'Falta configurar OPENROUTER_API_KEY en el servidor.' });
  }
  if (req.method === 'GET') return res.status(200).json({ success: true });

  const contentType = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
  if (contentType !== 'application/json') {
    return res.status(415).json({ error: 'El chat requiere una solicitud JSON.' });
  }

  let body;
  try {
    body = await readJsonBody(req);
  } catch (error) {
    const timedOut = error.status === 408;
    return res.status(timedOut ? 408 : 400).json({
      error: timedOut ? 'Se agotó el tiempo para recibir la solicitud.' : 'La solicitud JSON no es válida.',
    });
  }

  const { model, messages, stream, stream_options, reasoning, tools, tool_choice } = body || {};
  if (typeof model !== 'string' || !model.trim() || !Array.isArray(messages) || !messages.length) {
    return res.status(400).json({ error: 'Indica un modelo y al menos un mensaje.' });
  }

  const controller = new AbortController();
  const abortUpstream = () => {
    if (!res.writableEnded) controller.abort();
  };
  res.once('close', abortUpstream);
  if (res.destroyed) controller.abort();

  try {
    const upstream = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      signal: controller.signal,
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        'X-OpenRouter-Title': 'AXIOM Intelligence',
      },
      body: JSON.stringify({ model, messages, stream, stream_options, reasoning, tools, tool_choice }),
    });

    if (!upstream.ok) {
      const details = await upstream.json().catch(() => null);
      const message = details?.error?.message;
      const error = typeof message === 'string'
        ? message.replaceAll(apiKey, '[clave omitida]')
        : `OpenRouter devolvió un error HTTP ${upstream.status}.`;
      return res.status(upstream.status).json({ error });
    }

    if (!upstream.body) {
      return res.status(502).json({ error: 'OpenRouter devolvió una respuesta vacía.' });
    }

    res.statusCode = upstream.status;
    res.setHeader('Content-Type', upstream.headers.get('content-type') || 'application/json');
    await pipeline(Readable.fromWeb(upstream.body), res);
  } catch {
    if (!res.destroyed && !res.headersSent) {
      return res.status(502).json({ error: 'No se pudo conectar con OpenRouter.' });
    }
  } finally {
    res.off('close', abortUpstream);
  }
};
