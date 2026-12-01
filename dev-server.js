/**
 * AXIOM - Servidor de desarrollo local.
 *
 * Sustituye a `vercel dev` sin instalar nada: sirve los archivos estaticos
 * y ejecuta en el mismo proceso las funciones serverless de `api/`.
 *
 * Uso:
 *   node dev-server.js              (http://127.0.0.1:8080)
 *   node --watch dev-server.js      (reinicia al guardar cambios)
 *
 * Requiere Node 18+ (usa fetch global). Sin dependencias externas.
 */

const http = require('http');
const fs = require('fs');
const path = require('path');

// ---------------------------------------------------------------- entorno
// Se carga antes de leer PORT/HOST para que .env tambien pueda definirlos.
function loadEnvFile() {
  const envPath = path.join(__dirname, '.env');
  if (!fs.existsSync(envPath)) {
    console.warn('[dev] No hay .env. Copia .env.example a .env y rellena los valores.');
    return;
  }

  const raw = fs.readFileSync(envPath, 'utf8');
  for (const line of raw.split(/\r?\n/)) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    const match = line.match(/^\s*([A-Za-z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!match) continue;

    let value = match[2].trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }

    // Las variables ya definidas en el entorno tienen prioridad.
    if (process.env[match[1]] === undefined) {
      process.env[match[1]] = value;
    }
  }
}

loadEnvFile();

const ROOT = __dirname;
const PORT = Number(process.env.PORT) || 8080;
const HOST = process.env.HOST || '127.0.0.1';

// Las funciones de api/ esperan recibir req/res estilo Vercel.
// readJsonBody() de server/cloud/cloud-auth.js consume req.body si existe,
// o el stream si no; aqui no tocamos el stream, asi que funciona igual.
const API_ROUTES = {
  '/api/chat': 'api/chat.js',
  '/api/cloud/status': 'api/cloud/status.js',
  '/api/cloud/unlock': 'api/cloud/unlock.js',
  '/api/cloud/backup': 'api/cloud/backup.js',
  '/api/cloud/restore': 'api/cloud/restore.js',
  '/api/search': 'api/search.js',
};

// Solo se sirve lo que forma parte del sitio. Todo lo demas (.env, .git,
// server/, api/, dev-server.js, .gitignore...) devuelve 404 aunque exista:
// el servidor es local, pero un script de terceros en la pagina podria
// pedirlo y exfiltrar el token de GitHub.
const PUBLIC_PREFIXES = ['/css/', '/js/', '/components/', '/icons/'];
const PUBLIC_FILES = new Set(['/index.html', '/sw.js', '/app.webmanifest']);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

function isPublicPath(pathname) {
  if (pathname === '/') return true;
  if (PUBLIC_FILES.has(pathname)) return true;
  return PUBLIC_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

function decorateResponse(res) {
  res.status = (code) => {
    res.statusCode = code;
    return res;
  };

  res.json = (payload) => {
    const body = JSON.stringify(payload);
    if (!res.getHeader('Content-Type')) {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
    }
    res.setHeader('Content-Length', Buffer.byteLength(body));
    res.end(body);
    return res;
  };

  // Igual que en Vercel: un error al escribir no debe tumbar el proceso.
  res.on('error', (error) => {
    console.error('[dev] Error escribiendo la respuesta:', error.message);
  });
}

function sendText(res, status, message) {
  if (res.writableEnded) return;
  res.statusCode = status;
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.end(message);
}

async function handleApi(req, res, pathname) {
  const relativeHandlerPath = API_ROUTES[pathname];
  if (!relativeHandlerPath) {
    return res.status(404).json({
      success: false,
      error: `Ruta API desconocida en desarrollo: ${pathname}`,
    });
  }

  const startedAt = Date.now();
  try {
    // Sin cache de require: si editas un handler, se recarga sin reiniciar.
    const absolutePath = path.join(ROOT, relativeHandlerPath);
    delete require.cache[require.resolve(absolutePath)];
    const handler = require(absolutePath);
    await handler(req, res);
  } catch (error) {
    console.error(`[dev] ${req.method} ${pathname} fallo:`, error);
    if (!res.writableEnded) {
      res.status(500).json({
        success: false,
        error: error.message || 'Error interno en el handler de desarrollo.',
      });
    }
  } finally {
    console.log(`[dev] ${req.method} ${pathname} -> ${res.statusCode} (${Date.now() - startedAt} ms)`);
  }
}

function resolvePublicPath(rawPathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(rawPathname);
  } catch {
    return { status: 400, message: '400 - Ruta mal codificada.' };
  }

  if (decoded.includes('\0')) {
    return { status: 400, message: '400 - Ruta invalida.' };
  }

  // decodeURIComponent puede reintroducir separadores ("%2f"), asi que se
  // normaliza DESPUES de decodificar: sin esto "/js/..%2f.env" se colaba.
  const normalized = path.posix.normalize(decoded);
  if (!normalized.startsWith('/')) {
    return { status: 400, message: '400 - Ruta invalida.' };
  }

  if (!isPublicPath(normalized)) {
    return { status: 404, message: `404 - No existe: ${normalized}` };
  }

  const targetPath = path.resolve(ROOT, `.${normalized}`);

  // Bloquea `..` y cualquier ruta que se salga de la raiz.
  if (targetPath !== ROOT && !targetPath.startsWith(ROOT + path.sep)) {
    return { status: 403, message: '403 - Acceso denegado.' };
  }

  // Defensa final: la ruta YA resuelta debe seguir dentro de una carpeta publica.
  const relativePath = '/' + path.relative(ROOT, targetPath).split(path.sep).join('/');
  if (!isPublicPath(relativePath)) {
    return { status: 404, message: `404 - No existe: ${normalized}` };
  }

  return { targetPath, normalized };
}

function serveStatic(req, res, rawPathname) {
  const resolved = resolvePublicPath(rawPathname);
  if (resolved.status) {
    return sendText(res, resolved.status, resolved.message);
  }

  const { targetPath: initialPath, normalized } = resolved;
  let targetPath = initialPath;

  let stats;
  try {
    stats = fs.statSync(targetPath);
    if (stats.isDirectory()) {
      targetPath = path.join(targetPath, 'index.html');
      stats = fs.statSync(targetPath);
    }
  } catch {
    return sendText(res, 404, `404 - No existe: ${normalized}`);
  }

  const extension = path.extname(targetPath).toLowerCase();
  res.statusCode = 200;
  res.setHeader('Content-Type', MIME_TYPES[extension] || 'application/octet-stream');
  // Sin cache: al recargar siempre ves el ultimo guardado.
  res.setHeader('Cache-Control', 'no-store, must-revalidate');
  res.setHeader('Content-Length', stats.size);

  if (req.method === 'HEAD') {
    return res.end();
  }

  const stream = fs.createReadStream(targetPath);
  stream.on('error', (error) => {
    // El archivo pudo desaparecer entre statSync y open (OneDrive, git checkout...).
    console.error(`[dev] No se pudo leer ${normalized}:`, error.message);
    if (!res.headersSent) sendText(res, 500, '500 - No se pudo leer el archivo.');
    else res.destroy();
  });
  stream.pipe(res);
}

// Un navegador puede seguir sirviendo una copia antigua de este origen (service
// worker de versiones anteriores o cache HTTP heuristica). Esta pagina limpia
// ambas cosas y vuelve a pedir los recursos al servidor. Se sirve como una
// navegacion normal, asi que llega aunque un SW viejo controle el origen.
const DEV_RESET_PAGE = `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="UTF-8">
<title>AXIOM - limpiando cache local</title>
</head>
<body style="font-family: sans-serif; background: #0f0e0d; color: #e8e0d0; padding: 24px;">
<p id="status">Limpiando la cache local de AXIOM...</p>
<script>
(async function () {
  var status = document.getElementById('status');
  var log = [];
  var assets = [
    '/', '/index.html', '/css/estilos.css', '/js/app.js', '/sw.js', '/app.webmanifest',
    '/components/chat-sidebar.js', '/components/chat-topbar.js', '/components/chat-input.js',
    '/components/chat-message.js', '/components/chat-typing.js', '/components/chat-divider.js'
  ];
  try {
    // 1. Recarga los recursos saltando la cache HTTP. Va primero porque un SW
    //    antiguo puede seguir controlando esta pagina y reescribir su cache.
    await Promise.all(assets.map(function (asset) {
      return fetch(asset, { cache: 'reload' }).catch(function () {});
    }));
    log.push('recursos recargados: ' + assets.length);

    // 2. Desregistra los service workers del origen.
    if ('serviceWorker' in navigator) {
      var registrations = await navigator.serviceWorker.getRegistrations();
      await Promise.all(registrations.map(function (r) { return r.unregister(); }));
      log.push('service workers eliminados: ' + registrations.length);
    }

    // 3. Borra las caches de Cache Storage (al final, por el punto 1).
    if (window.caches) {
      var keys = await caches.keys();
      await Promise.all(keys.map(function (key) { return caches.delete(key); }));
      log.push('caches eliminadas: ' + keys.length);
    }
  } catch (error) {
    log.push('error: ' + error.message);
  }
  status.textContent = log.join(' · ') + '. Abriendo AXIOM...';
  setTimeout(function () { location.replace('/?v=' + Date.now()); }, 800);
})();
</script>
</body>
</html>`;

const server = http.createServer((req, res) => {
  decorateResponse(res);

  let pathname = '/';
  try {
    pathname = new URL(req.url, `http://${req.headers.host || 'localhost'}`).pathname;
  } catch {
    return sendText(res, 400, '400 - Peticion invalida.');
  }

  if (pathname === '/dev-reset') {
    res.statusCode = 200;
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store, must-revalidate');
    return res.end(DEV_RESET_PAGE);
  }

  if (pathname.startsWith('/api/')) {
    return handleApi(req, res, pathname).catch((error) => {
      console.error('[dev] Fallo no controlado en la API:', error);
      if (!res.writableEnded) sendText(res, 500, '500 - Error interno.');
    });
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD');
    return sendText(res, 405, '405 - Metodo no permitido.');
  }

  return serveStatic(req, res, pathname);
});

server.on('clientError', (error, socket) => {
  // Peticiones HTTP malformadas no deben tumbar el servidor.
  if (socket.writable) socket.end('HTTP/1.1 400 Bad Request\r\n\r\n');
});

server.on('error', (error) => {
  if (error.code === 'EADDRINUSE') {
    console.error(`\n  El puerto ${PORT} ya esta en uso.`);
    console.error(`  Cierra el otro proceso o arranca con: $env:PORT=8081; node dev-server.js\n`);
    process.exit(1);
  }
  console.error('[dev] Error del servidor:', error);
});

// Un fallo aislado no debe dejar la vista previa muerta sin avisar.
process.on('uncaughtException', (error) => {
  console.error('[dev] Excepcion no capturada (el servidor sigue vivo):', error);
});
process.on('unhandledRejection', (reason) => {
  console.error('[dev] Promesa rechazada sin manejar (el servidor sigue vivo):', reason);
});

server.listen(PORT, HOST, () => {
  const envReport = [
    ['BACKUP_SECRET_KEY', 'contrasena cloud'],
    ['OPENROUTER_API_KEY', 'chat'],
    ['GITHUB_USERNAME', 'usuario'],
    ['GITHUB_REPO', 'repo de respaldos'],
    ['GITHUB_BACKUP_TOKEN', 'token'],
  ].map(([key, label]) => `  - ${key} (${label}): ${process.env[key] ? 'OK' : 'FALTA'}`);

  console.log('');
  console.log('  AXIOM - entorno de desarrollo');
  console.log(`  http://${HOST}:${PORT}`);
  console.log('');
  console.log('  Variables de entorno:');
  console.log(envReport.join('\n'));
  console.log('');
  console.log('  API local: ' + Object.keys(API_ROUTES).join(', '));
  console.log(`  Si ves una version antigua: http://${HOST}:${PORT}/dev-reset`);
  console.log('');
});
