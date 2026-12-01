/**
 * Proveedor de búsqueda web para la herramienta web_search (function calling).
 *
 * Soporta Tavily, Brave y Exa cuando hay SEARCH_API_KEY configurada
 * (SEARCH_PROVIDER=tavily|brave|exa). Sin clave, usa DuckDuckGo HTML
 * como respaldo sin clave (puede fallar si el proveedor bloquea scraping).
 * Devuelve siempre [{ title, url, snippet }] normalizados.
 */

function normalizeResults(results) {
  if (!Array.isArray(results)) return [];
  return results
    .filter((item) => item && typeof item.url === 'string' && item.url.trim())
    .map((item) => ({
      title: String(item.title || item.url).slice(0, 200),
      url: String(item.url),
      snippet: String(item.snippet || item.content || item.text || '').slice(0, 600),
    }));
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 12000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function searchTavily(query, maxResults, apiKey) {
  const response = await fetchWithTimeout('https://api.tavily.com/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      api_key: apiKey,
      query,
      max_results: maxResults,
      search_depth: 'basic',
      include_answer: false,
    }),
  });
  if (!response.ok) throw new Error(`Tavily respondió HTTP ${response.status}.`);
  const payload = await response.json();
  return normalizeResults(payload.results);
}

async function searchBrave(query, maxResults, apiKey) {
  const url = `https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(query)}&count=${maxResults}&safesearch=moderate`;
  const response = await fetchWithTimeout(url, {
    headers: {
      Accept: 'application/json',
      'X-Subscription-Token': apiKey,
    },
  });
  if (!response.ok) throw new Error(`Brave respondió HTTP ${response.status}.`);
  const payload = await response.json();
  const web = payload.web && Array.isArray(payload.web.results) ? payload.web.results : [];
  return normalizeResults(web.map((item) => ({
    title: item.title,
    url: item.url,
    content: item.description,
  })));
}

async function searchExa(query, maxResults, apiKey) {
  const response = await fetchWithTimeout('https://api.exa.ai/search', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
    },
    body: JSON.stringify({
      query,
      numResults: maxResults,
      type: 'auto',
    }),
  });
  if (!response.ok) throw new Error(`Exa respondió HTTP ${response.status}.`);
  const payload = await response.json();
  return normalizeResults(payload.results);
}

function decodeDuckDuckGoUrl(href) {
  try {
    const url = new URL(href, 'https://duckduckgo.com');
    const uddg = url.searchParams.get('uddg');
    if (uddg) return decodeURIComponent(uddg);
    if (url.protocol === 'http:' || url.protocol === 'https:') return url.toString();
  } catch {
    // href roto: se descarta abajo
  }
  return '';
}

async function searchDuckDuckGo(query, maxResults) {
  const url = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`;
  const response = await fetchWithTimeout(url, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (compatible; AXIOM/1.0)',
      Accept: 'text/html',
    },
  });
  if (!response.ok) throw new Error(`DuckDuckGo respondió HTTP ${response.status}.`);
  const html = await response.text();

  const results = [];
  const anchorRegex = /<a[^>]+class="result__a"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  const snippetRegex = /<a[^>]+class="result__snippet"[^>]*>([\s\S]*?)<\/a>/gi;
  const stripTags = (value) => String(value || '')
    .replace(/<[^>]*>/g, '')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .trim();

  const snippets = [];
  let snippetMatch;
  while ((snippetMatch = snippetRegex.exec(html)) !== null) {
    snippets.push(stripTags(snippetMatch[1]));
  }

  let anchorMatch;
  let index = 0;
  while ((anchorMatch = anchorRegex.exec(html)) !== null && results.length < maxResults) {
    const realUrl = decodeDuckDuckGoUrl(anchorMatch[1].replace(/&amp;/g, '&'));
    if (!realUrl) { index++; continue; }
    results.push({
      title: stripTags(anchorMatch[2]).slice(0, 200),
      url: realUrl,
      snippet: (snippets[index] || '').slice(0, 600),
    });
    index++;
  }

  if (!results.length) {
    throw new Error('DuckDuckGo no devolvió resultados (posible bloqueo anti-scraping). Configura SEARCH_API_KEY con Tavily, Brave o Exa.');
  }
  return results;
}

async function searchWeb(query, maxResults = 5) {
  const cleanQuery = String(query || '').trim();
  if (!cleanQuery) throw new Error('La consulta de búsqueda está vacía.');
  const limit = Math.max(1, Math.min(8, Number(maxResults) || 5));

  const provider = String(process.env.SEARCH_PROVIDER || '').toLowerCase();
  const apiKey = String(process.env.SEARCH_API_KEY || '').trim();

  if (apiKey && provider === 'tavily') return searchTavily(cleanQuery, limit, apiKey);
  if (apiKey && provider === 'brave') return searchBrave(cleanQuery, limit, apiKey);
  if (apiKey && provider === 'exa') return searchExa(cleanQuery, limit, apiKey);
  if (apiKey && !provider) return searchTavily(cleanQuery, limit, apiKey);
  return searchDuckDuckGo(cleanQuery, limit);
}

module.exports = { searchWeb };
