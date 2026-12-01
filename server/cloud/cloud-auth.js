const crypto = require('crypto');

const SESSION_COOKIE_NAME = 'axiom_cloud_session';
const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 7;

function toBase64Url(input) {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function fromBase64Url(input) {
  const normalized = String(input).replace(/-/g, '+').replace(/_/g, '/');
  const padLength = (4 - (normalized.length % 4)) % 4;
  const padded = normalized + '='.repeat(padLength);
  return Buffer.from(padded, 'base64').toString('utf8');
}

function signValue(value, secret) {
  return crypto
    .createHmac('sha256', secret)
    .update(value)
    .digest('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function safeCompare(a, b) {
  const bufA = Buffer.from(String(a || ''));
  const bufB = Buffer.from(String(b || ''));
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function parseCookies(req) {
  const header = req.headers && req.headers.cookie;
  if (!header) return {};

  return header.split(';').reduce((acc, chunk) => {
    const idx = chunk.indexOf('=');
    if (idx === -1) return acc;
    const key = chunk.slice(0, idx).trim();
    const value = chunk.slice(idx + 1).trim();
    if (!key) return acc;
    acc[key] = decodeURIComponent(value);
    return acc;
  }, {});
}

function getCookie(req, name) {
  const cookies = parseCookies(req);
  return cookies[name] || '';
}

function appendSetCookie(res, cookieValue) {
  const current = res.getHeader('Set-Cookie');
  if (!current) {
    res.setHeader('Set-Cookie', cookieValue);
    return;
  }

  if (Array.isArray(current)) {
    res.setHeader('Set-Cookie', [...current, cookieValue]);
    return;
  }

  res.setHeader('Set-Cookie', [current, cookieValue]);
}

function createSessionToken(secret) {
  const payload = {
    exp: Date.now() + SESSION_MAX_AGE_SECONDS * 1000,
  };
  const payloadB64 = toBase64Url(JSON.stringify(payload));
  const signature = signValue(payloadB64, secret);
  return `${payloadB64}.${signature}`;
}

function verifySessionToken(token, secret) {
  if (!token || !secret) return false;
  const parts = String(token).split('.');
  if (parts.length !== 2) return false;

  const [payloadB64, signature] = parts;
  const expectedSignature = signValue(payloadB64, secret);
  if (!safeCompare(signature, expectedSignature)) return false;

  try {
    const payload = JSON.parse(fromBase64Url(payloadB64));
    if (!payload || typeof payload.exp !== 'number') return false;
    return payload.exp > Date.now();
  } catch {
    return false;
  }
}

// En desarrollo local (http://localhost) algunos navegadores descartan las
// cookies con flag "Secure". CLOUD_INSECURE_COOKIES=1 lo desactiva y solo debe
// usarse en el entorno local; en produccion la cookie sigue siendo Secure.
function getSecureFlag() {
  return process.env.CLOUD_INSECURE_COOKIES === '1' ? '' : '; Secure';
}

function setSessionCookie(res, secret) {
  const token = createSessionToken(secret);
  const cookie = `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Max-Age=${SESSION_MAX_AGE_SECONDS}; Path=/; HttpOnly${getSecureFlag()}; SameSite=Strict`;
  appendSetCookie(res, cookie);
}

function clearSessionCookie(res) {
  const cookie = `${SESSION_COOKIE_NAME}=; Max-Age=0; Path=/; HttpOnly${getSecureFlag()}; SameSite=Strict`;
  appendSetCookie(res, cookie);
}

function getBearerToken(req) {
  const header = req.headers && req.headers.authorization;
  if (!header) return '';
  const [scheme, token] = String(header).split(' ');
  if (!scheme || !token) return '';
  if (scheme.toLowerCase() !== 'bearer') return '';
  return token.trim();
}

function isCloudAuthorized(req, secret) {
  if (!secret) return false;

  const bearer = getBearerToken(req);
  if (bearer && safeCompare(bearer, secret)) {
    return true;
  }

  const cookieToken = getCookie(req, SESSION_COOKIE_NAME);
  return verifySessionToken(cookieToken, secret);
}

function ensureMethod(req, res, allowedMethods) {
  if (allowedMethods.includes(req.method)) return true;
  res.setHeader('Allow', allowedMethods.join(', '));
  res.status(405).json({ success: false, error: 'Metodo no permitido.' });
  return false;
}

function getEnvOrThrow(name) {
  const value = process.env[name];
  if (!value) {
    const error = new Error(`Variable de entorno faltante: ${name}`);
    error.status = 500;
    throw error;
  }
  return value;
}

async function readJsonBody(req, options = {}) {
  if (req.body && typeof req.body === 'object') {
    return req.body;
  }

  if (typeof req.body === 'string' && req.body.trim()) {
    return JSON.parse(req.body);
  }

  const timeoutMs = options.timeoutMs || 15000;

  return await new Promise((resolve, reject) => {
    let raw = '';
    let settled = false;
    let timer = null;

    const cleanup = () => {
      if (timer) clearTimeout(timer);
      req.off('data', onData);
      req.off('end', onEnd);
      req.off('error', onError);
      req.off('aborted', onAborted);
    };

    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      cleanup();
      fn(value);
    };

    const fail = (error) => finish(reject, error);

    const onData = (chunk) => {
      raw += chunk;
    };

    const onEnd = () => {
      if (!raw.trim()) {
        finish(resolve, {});
        return;
      }
      try {
        finish(resolve, JSON.parse(raw));
      } catch (error) {
        fail(error);
      }
    };

    const onError = (error) => fail(error);
    const onAborted = () => {
      const error = new Error('El cliente cancelo la solicitud antes de enviar el cuerpo.');
      error.status = 400;
      fail(error);
    };

    timer = setTimeout(() => {
      const error = new Error('Tiempo de espera agotado leyendo el cuerpo de la solicitud.');
      error.status = 408;
      fail(error);
    }, timeoutMs);

    req.on('data', onData);
    req.on('end', onEnd);
    req.on('error', onError);
    req.on('aborted', onAborted);

    // Si el cuerpo ya había terminado antes de registrar los listeners, 'end'
    // no se volverá a emitir y la promesa quedaría colgada para siempre.
    if (req.readableEnded) {
      onEnd();
    }
  });
}

module.exports = {
  SESSION_COOKIE_NAME,
  SESSION_MAX_AGE_SECONDS,
  clearSessionCookie,
  ensureMethod,
  getEnvOrThrow,
  isCloudAuthorized,
  readJsonBody,
  setSessionCookie,
};
