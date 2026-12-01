// ======================================
// CONFIGURACIÓN DE API
// ======================================
const CHAT_API_URL = '/api/chat';
localStorage.removeItem('axiom_api_key');
// Modelos soportados:
// - "mistralai/mistral-small-24b-instruct-2501"
// - "liquid/lfm-2-24b-a2b"
const DEFAULT_MODEL_FALLBACK = "mistralai/mistral-small-24b-instruct-2501";
const CUSTOM_MODEL_STORAGE_KEY = 'axiom_custom_model';
// Niveles de razonamiento (OpenRouter: reasoning.effort). 'default' = no enviar el parámetro.
const REASONING_LEVELS = ['default', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'];
let pendingReasoningEffort = 'default';
// Herramienta de búsqueda web (function calling real vía OpenRouter).
// La IA decide de forma proactiva cuándo invocarla (tool_choice: auto).
const WEB_SEARCH_TOOLS = [{
  type: 'function',
  function: {
    name: 'web_search',
    description: 'Busca información actualizada en la web (noticias, precios, datos, hechos recientes). Úsala siempre que la respuesta dependa de información externa o actual que no esté en tu conocimiento. Devuelve fuentes con URL: cítalas en tu respuesta con enlaces Markdown.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Consulta de búsqueda breve y precisa, en el idioma del usuario.' },
        max_results: { type: 'integer', description: 'Número de resultados (1-8). Por defecto 5.', minimum: 1, maximum: 8 },
      },
      required: ['query'],
    },
  },
}];
const MAX_TOOL_ITERATIONS = 3;
// Contexto extendido: texto permanente del usuario que se envía COMPLETO en
// cada petición (fuera de la ventana recortable del historial). Solo texto.
// Máximo fijo y no alterable por el usuario (definido en código).
const EXTENDED_CONTEXT_STORAGE_KEY = 'axiom_extended_context';
const EXTENDED_CONTEXT_FIXED_MAX = 4000;

function getExtendedContextMax() {
  return EXTENDED_CONTEXT_FIXED_MAX;
}

function getExtendedContext() {
  const raw = localStorage.getItem(EXTENDED_CONTEXT_STORAGE_KEY) || '';
  return raw.slice(0, getExtendedContextMax());
}

const BACKUP_STORAGE_KEYS = ['axiom_model', 'axiom_custom_model', 'axiom_theme', 'axiom_chats', 'axiom_projects', 'axiom_user_models', 'axiom_extended_context', 'axiom_extended_context_max'];
const BACKUP_STORAGE_DEFAULTS = {
  axiom_model: '',
  axiom_custom_model: '',
  axiom_theme: 'auto',
  axiom_chats: '[]',
  axiom_projects: '[]',
  axiom_user_models: '[]',
  axiom_extended_context: '',
  axiom_extended_context_max: '4000',
};
const CLOUD_LOCAL_MODIFIED_AT_KEY = 'axiom_local_modified_at';
const CLOUD_LAST_REMOTE_MODIFIED_AT_KEY = 'axiom_cloud_last_remote_modified_at';
const CLOUD_DISMISSED_REMOTE_MODIFIED_SESSION_KEY = 'axiom_cloud_dismissed_remote_modified';
const CLOUD_DECISION_MODAL_ID = 'cloudSyncDecisionModal';
let defaultGlobalModel = localStorage.getItem('axiom_model') || DEFAULT_MODEL_FALLBACK;
let currentTheme = localStorage.getItem('axiom_theme') || 'auto';

// ======================================
// GESTIÓN DE TEMA (CLARO / OSCURO / AUTO)
// ======================================
function applyTheme(pref) {
  if (pref === 'auto') {
    const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    document.documentElement.setAttribute('data-theme', prefersDark ? 'dark' : 'light');
  } else {
    document.documentElement.setAttribute('data-theme', pref);
  }
}

// Aplicar tema al cargar (antes del primer render para evitar flash)
applyTheme(currentTheme);

// Actualizar si la preferencia del sistema cambia y el modo es Auto
window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
  if (currentTheme === 'auto') applyTheme('auto');
});

// ======================================
// MOTOR DE RENDERIZADO MARKDOWN LOCAL
// ======================================
// Sanitiza un SVG generado por la IA antes de mostrarlo inline: elimina
// scripts, handlers de eventos y referencias peligrosas (XSS vía SVG).
function sanitizeSvgMarkup(rawSvg) {
  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(rawSvg, 'image/svg+xml');
    const svgEl = doc.querySelector('svg');
    if (!svgEl) return null;

    const dangerousTags = ['script', 'foreignObject', 'iframe', 'embed', 'object', 'audio', 'video', 'link', 'meta'];
    dangerousTags.forEach((tag) => {
      doc.querySelectorAll(tag).forEach((el) => el.remove());
    });

    const allElements = svgEl.querySelectorAll('*');
    allElements.forEach((el) => {
      Array.from(el.attributes).forEach((attr) => {
        const name = attr.name.toLowerCase();
        const value = String(attr.value || '').trim().toLowerCase();
        if (name.startsWith('on')) {
          el.removeAttribute(attr.name);
          return;
        }
        if (name === 'href' || name === 'xlink:href' || name === 'src') {
          const allowed = value.startsWith('#')
            || value.startsWith('http://')
            || value.startsWith('https://')
            || value.startsWith('data:image/');
          if (!allowed) el.removeAttribute(attr.name);
        }
      });
      if (el.tagName && el.tagName.toLowerCase() === 'style') {
        const cleaned = el.textContent
          .replace(/@import[^;]+;/gi, '')
          .replace(/url\s*\([^)]*\)/gi, '')
          .replace(/expression\s*\([^)]*\)/gi, '')
          .replace(/javascript:[^;}]*/gi, '');
        el.textContent = cleaned;
      }
    });

    // El propio <svg> raíz también puede traer handlers.
    Array.from(svgEl.attributes).forEach((attr) => {
      if (attr.name.toLowerCase().startsWith('on')) svgEl.removeAttribute(attr.name);
    });

    return new XMLSerializer().serializeToString(svgEl);
  } catch {
    return null;
  }
}

function renderLocalMarkdown(text) {
  if (!text) return '';

  // 1. Sanitización (XSS)
  let html = text.replace(/</g, '&lt;').replace(/>/g, '&gt;');

  const codeBlocks = [];
  const tableBlocks = [];

  // 2. Extraer bloques de Código
  html = html.replace(/([^\n])```/g, '$1\n```');
  html = html.replace(/```([a-zA-Z0-9]*)[ \t]+(?![\n\r])/g, '```$1\n');

  html = html.replace(/```([a-zA-Z0-9]*)\n([\s\S]*?)```/g, (match, lang, code) => {
    const blockIndex = codeBlocks.length;
    const language = lang.trim() || 'text';
    
    const isHtml = language.toLowerCase() === 'html' || language.toLowerCase() === 'html5';
    const executeBtnHtml = isHtml ? `<button class="copy-btn run-code-action" data-raw="${encodeURIComponent(code)}" style="margin-right: 12px; color: var(--amber);">Ejecutar</button>` : '';

    // Canvas: vista previa visual automática (sanitizada) + código.
    const isSvg = language.toLowerCase() === 'svg';
    let svgToggleBtnHtml = '';
    let svgPreviewHtml = '';
    let svgCodeClass = '';
    if (isSvg) {
      const rawSvg = code.replace(/&lt;/g, '<').replace(/&gt;/g, '>');
      const sanitizedSvg = sanitizeSvgMarkup(rawSvg);
      if (sanitizedSvg) {
        svgToggleBtnHtml = `<button class="copy-btn svg-toggle-btn" style="margin-right: 12px; color: var(--amber);">Ver código</button>`;
        svgPreviewHtml = `<div class="svg-preview">${sanitizedSvg}</div>`;
        svgCodeClass = ' class="svg-code" hidden';
      }
    }

    const blockHtml = `
    <div class="code-block${isSvg && svgToggleBtnHtml ? ' svg-block' : ''}">
      <div class="code-header">
        <span class="code-lang">${language}</span>
        <div class="code-actions">
          ${executeBtnHtml}
          ${svgToggleBtnHtml}
          <button class="copy-btn copy-code-action">Copiar</button>
        </div>
      </div>
      ${svgPreviewHtml}
      <pre${svgCodeClass}><code>${code}</code></pre>
    </div>`;
    codeBlocks.push(blockHtml);
    return `__CODE_BLOCK_${blockIndex}__`;
  });

  // 2.5 Extraer Tablas de Markdown
  html = html.replace(/(?:^|\n)((?:.*?\|.*?(?:\n|$))+)/g, (fullMatch, tableGroup) => {
    const lines = tableGroup.trim().split('\n');
    // Verificamos si realmente tiene el separador estructural debajo del header (ej ---|---)
    if (lines.length > 1 && /^[-:| ]+$/.test(lines[1])) {
      const tableIndex = tableBlocks.length;
      let tableHtml = `
      <div class="md-table-wrapper">
        <div class="code-header">
          <span class="code-lang">DATOS TABULARES</span>
          <button class="copy-btn copy-table-action" data-raw="${encodeURIComponent(tableGroup.trim())}">Copiar</button>
        </div>
        <table class="md-table">`;
      
      lines.forEach((line, i) => {
        if (i === 1) return; // Ignorar la línea separadora
        
        const cells = line.split('|').filter((c, idx, arr) => {
          if (idx === 0 && c.trim() === '') return false; // Eliminar offset de pipe izquierdo inicial
          if (idx === arr.length - 1 && c.trim() === '') return false; // pipe derecho final
          return true;
        });
        
        const tag = i === 0 ? 'th' : 'td';
        tableHtml += '<tr>' + cells.map(c => {
          // Procesamiento decorativo rápido para el texto crudo de las celdas de la tabla
          let cellContent = c.trim()
            .replace(/\*\*([^\*]+?)\*\*/g, '<strong>$1</strong>')
            .replace(/\*([^\*]+?)\*/g, '<em>$1</em>')
            .replace(/`([^`]+?)`/g, '<code>$1</code>')
            .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer" class="md-link">$1</a>');
          return `<${tag}>${cellContent}</${tag}>`;
        }).join('') + '</tr>';
      });
      
      tableHtml += '</table></div>';
      tableBlocks.push(tableHtml);
      
      const leading = fullMatch.startsWith('\n') ? '\n' : '';
      return `${leading}__TABLE_BLOCK_${tableIndex}__\n`;
    }
    return fullMatch;
  });

  // 3. Estructuras de Bloque Estándar (Headings, Blockquotes, Reglas, Listas)
  html = html.replace(/^###### (.*$)/gim, '<h6 class="md-h6">$1</h6>');
  html = html.replace(/^##### (.*$)/gim, '<h5 class="md-h5">$1</h5>');
  html = html.replace(/^#### (.*$)/gim, '<h4 class="md-h4">$1</h4>');
  html = html.replace(/^### (.*$)/gim, '<h3 class="md-h3">$1</h3>');
  html = html.replace(/^## (.*$)/gim, '<h2 class="md-h2">$1</h2>');
  html = html.replace(/^# (.*$)/gim, '<h1 class="md-h1">$1</h1>');

  // Blockquotes (citas)
  html = html.replace(/^[ \t]*&gt;[ \t]*(.*$)/gim, '<blockquote class="md-quote">$1</blockquote>');
  html = html.replace(/(<\/blockquote>\n?)<blockquote class="md-quote">/g, '<br>');

  // Reglas (HR)
  html = html.replace(/^---$/gim, '<hr class="md-hr">');
  html = html.replace(/^\*\*\*$/gim, '<hr class="md-hr">');

  // Listas (Elementos UI) - Soporte para indentación (espacios antes del viñeta)
  html = html.replace(/^[ \t]*[\*\-] (.*$)/gim, '<li class="md-li">$1</li>');
  html = html.replace(/^[ \t]*\d+\. (.*$)/gim, '<li class="md-li-ol">$1</li>');
  
  html = html.replace(/(<li class="md-li">[\s\S]*?<\/li>(?:\n<li class="md-li">[\s\S]*?<\/li>)*)/g, '<ul class="md-ul">\n$1\n</ul>');
  html = html.replace(/(<li class="md-li-ol">[\s\S]*?<\/li>(?:\n<li class="md-li-ol">[\s\S]*?<\/li>)*)/g, '<ol class="md-ol">\n$1\n</ol>');

  // 4. Elementos en Línea y Decoradores Textuales
  html = html.replace(/\*\*([^\*]+?)\*\*/g, '<strong>$1</strong>');
  html = html.replace(/\*([^\*]+?)\*/g, '<em>$1</em>');
  html = html.replace(/`([^`]+?)`/g, '<code>$1</code>');
  html = html.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer" class="md-link">$1</a>');

  // 5. Saltos de Línea
  html = html.replace(/\n/g, '<br>');
  // Limpieza de BRs invasivos alrededor de contenedores HTML creados
  html = html.replace(/(<\/?(?:ul|ol|li|blockquote|h[1-6]|hr|div|table|tbody|tr|th|td)[^>]*>)<br>/g, '$1\n');
  html = html.replace(/<br>(<\/?(?:ul|ol|li|blockquote|h[1-6]|hr|div|table|tbody|tr|th|td)[^>]*>)/g, '\n$1');

  // 6. Reintegración Final de Cajas Especiales (Código y Tablas)
  codeBlocks.forEach((blockHtml, index) => {
    html = html.replace(`__CODE_BLOCK_${index}__`, blockHtml);
  });
  
  tableBlocks.forEach((blockHtml, index) => {
    html = html.replace(`__TABLE_BLOCK_${index}__`, blockHtml);
  });

  return html;
}

// ======================================
// ESTADO GLOBAL
// ======================================
let chatHistory = JSON.parse(localStorage.getItem('axiom_chats')) || [];
let projects = JSON.parse(localStorage.getItem('axiom_projects')) || [];
let currentChatId = null;
let currentMessages = [];
let isGenerating = false;
let isCheckingChatAccess = false;
let currentAbortController = null;
let collapsedProjects = {}; // Track collapsed state per project ID
// Proyecto destino para la próxima conversación creada (botón "+ Nueva
// conversación" de la vista de proyecto). Se consume en sendMessage().
let pendingProjectId = null;

// ======================================
// INICIALIZACIÓN
// ======================================
document.addEventListener("DOMContentLoaded", () => {
  setupEditModal();
  renderHistoryList();
  
  // Inyectar capa mobile invisible
  const overlay = document.createElement('div');
  overlay.className = 'mobile-overlay';
  document.body.appendChild(overlay);
  
  overlay.addEventListener('click', () => {
    closeMobileMenu();
  });

  document.addEventListener('axiom:toggle-sidebar', () => {
    const sidebar = document.querySelector('.sidebar');
    const over = document.querySelector('.mobile-overlay');
    if (sidebar) sidebar.classList.toggle('sidebar-open');
    if (over) over.classList.toggle('overlay-open');
  });

  // Iniciar siempre en el Standby Principal (Estado Vacío sin Input)
  renderEmptyState(false);

  // Escuchar eventos de componentes
  document.addEventListener('axiom:new-chat', () => createNewChat());
  document.addEventListener('axiom:regenerate-message', handleRegenerate);
  document.addEventListener('axiom:edit-message', handleEditUserMessage);
  document.addEventListener('axiom:view-archived', renderArchivedView);
  document.addEventListener('axiom:export-chat', exportFullChat);
  document.addEventListener('axiom:open-settings', openSettingsModal);
  document.addEventListener('axiom:set-reasoning', (e) => setActiveReasoningEffort(e.detail && e.detail.level));
  document.addEventListener('axiom:new-project', openNewProjectModal);
  
  setupSettingsModal();
  setupImageViewer();
  setupFileViewer();
  checkCloudFreshnessOnStartup();
});

// ======================================
// GESTIÓN DE ESTADO Y STORAGE
// ======================================
function closeMobileMenu() {
  const sidebar = document.querySelector('.sidebar');
  const overlay = document.querySelector('.mobile-overlay');
  if (sidebar) sidebar.classList.remove('sidebar-open');
  if (overlay) overlay.classList.remove('overlay-open');
}

function markLocalDataModified(timestamp = null) {
  localStorage.setItem(CLOUD_LOCAL_MODIFIED_AT_KEY, timestamp || new Date().toISOString());
}

function getBackupSnapshotFromLocalStorage() {
  const snapshot = {};
  BACKUP_STORAGE_KEYS.forEach((key) => {
    const stored = localStorage.getItem(key);
    snapshot[key] = stored !== null ? stored : BACKUP_STORAGE_DEFAULTS[key];
  });
  return snapshot;
}

function stableStringifyForMerge(value) {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }

  if (Array.isArray(value)) {
    return `[${value.map((entry) => stableStringifyForMerge(entry)).join(',')}]`;
  }

  const keys = Object.keys(value).sort();
  const mapped = keys.map((key) => `${JSON.stringify(key)}:${stableStringifyForMerge(value[key])}`);
  return `{${mapped.join(',')}}`;
}

function toTimestamp(value) {
  const parsed = Date.parse(String(value || ''));
  return Number.isFinite(parsed) ? parsed : 0;
}

function pickLaterTimestamp(a, b) {
  const aTime = toTimestamp(a);
  const bTime = toTimestamp(b);
  if (aTime >= bTime) return a || b || new Date().toISOString();
  return b || a || new Date().toISOString();
}

function pickEarlierTimestamp(a, b) {
  const aTime = toTimestamp(a);
  const bTime = toTimestamp(b);
  if (!aTime) return b || a || new Date().toISOString();
  if (!bTime) return a || b || new Date().toISOString();
  return aTime <= bTime ? a : b;
}

function parseArraySnapshot(rawValue) {
  if (Array.isArray(rawValue)) return rawValue;
  if (typeof rawValue !== 'string') return [];

  try {
    const parsed = JSON.parse(rawValue);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function normalizeProjectEntry(project, fallbackId) {
  const base = project && typeof project === 'object' && !Array.isArray(project) ? project : {};
  const normalizedId = base.id !== null && base.id !== undefined && String(base.id).trim() !== ''
    ? String(base.id)
    : fallbackId;

  return {
    ...base,
    id: normalizedId,
    name: typeof base.name === 'string' && base.name.trim() ? base.name.trim() : 'Nuevo Proyecto',
    icon: typeof base.icon === 'string' && base.icon.trim() ? base.icon : '📁',
    color: typeof base.color === 'string' && base.color.trim() ? base.color : '#cca457',
    createdAt: typeof base.createdAt === 'string' && base.createdAt.trim()
      ? base.createdAt
      : new Date().toISOString(),
  };
}

function mergeProjectEntries(localProject, incomingProject) {
  return {
    ...incomingProject,
    ...localProject,
    id: localProject.id || incomingProject.id,
    name: localProject.name || incomingProject.name || 'Nuevo Proyecto',
    icon: localProject.icon || incomingProject.icon || '📁',
    color: localProject.color || incomingProject.color || '#cca457',
    createdAt: pickEarlierTimestamp(localProject.createdAt, incomingProject.createdAt),
  };
}

function normalizeMessageEntry(message) {
  if (!message || typeof message !== 'object' || Array.isArray(message)) {
    return {
      role: 'user',
      content: message === null || message === undefined ? '' : String(message),
    };
  }

  return {
    ...message,
    role: typeof message.role === 'string' && message.role.trim() ? message.role : 'user',
  };
}

function normalizeMessageList(messages) {
  if (!Array.isArray(messages)) return [];
  return messages.map((message) => normalizeMessageEntry(message));
}

function isPrefixBySignature(shortList, longList) {
  if (shortList.length > longList.length) return false;
  for (let i = 0; i < shortList.length; i += 1) {
    if (shortList[i] !== longList[i]) return false;
  }
  return true;
}

function mergeMessageLists(localMessagesRaw, incomingMessagesRaw) {
  const localMessages = normalizeMessageList(localMessagesRaw);
  const incomingMessages = normalizeMessageList(incomingMessagesRaw);

  if (localMessages.length === 0) return incomingMessages;
  if (incomingMessages.length === 0) return localMessages;

  const localSignatures = localMessages.map((message) => stableStringifyForMerge(message));
  const incomingSignatures = incomingMessages.map((message) => stableStringifyForMerge(message));

  if (isPrefixBySignature(localSignatures, incomingSignatures)) {
    return incomingMessages;
  }

  if (isPrefixBySignature(incomingSignatures, localSignatures)) {
    return localMessages;
  }

  const merged = [...localMessages];
  const seen = new Set(localSignatures);

  incomingMessages.forEach((message, index) => {
    const signature = incomingSignatures[index];
    if (!seen.has(signature)) {
      merged.push(message);
      seen.add(signature);
    }
  });

  return merged;
}

function normalizeChatEntry(chat, fallbackId) {
  const base = chat && typeof chat === 'object' && !Array.isArray(chat) ? chat : {};
  const normalizedId = base.id !== null && base.id !== undefined && String(base.id).trim() !== ''
    ? String(base.id)
    : fallbackId;

  return {
    ...base,
    id: normalizedId,
    title: typeof base.title === 'string' && base.title.trim() ? base.title : 'Nueva conversación',
    date: typeof base.date === 'string' && base.date.trim() ? base.date : new Date().toISOString(),
    model: typeof base.model === 'string' ? base.model : '',
    reasoningEffort: REASONING_LEVELS.includes(base.reasoningEffort) ? base.reasoningEffort : 'default',
    messages: normalizeMessageList(base.messages),
    isArchived: Boolean(base.isArchived),
    projectId: base.projectId !== null && base.projectId !== undefined && String(base.projectId).trim() !== ''
      ? String(base.projectId)
      : null,
  };
}

function resolveMergedTitle(localTitle, incomingTitle) {
  const local = typeof localTitle === 'string' ? localTitle.trim() : '';
  const incoming = typeof incomingTitle === 'string' ? incomingTitle.trim() : '';

  const localIsGeneric = !local || local === 'Nueva conversación';
  const incomingIsGeneric = !incoming || incoming === 'Nueva conversación';

  if (localIsGeneric && !incomingIsGeneric) return incoming;
  if (!localIsGeneric) return local;
  if (!incomingIsGeneric) return incoming;
  return local || incoming || 'Nueva conversación';
}

function mergeChatEntries(localChat, incomingChat) {
  return {
    ...incomingChat,
    ...localChat,
    id: localChat.id || incomingChat.id,
    title: resolveMergedTitle(localChat.title, incomingChat.title),
    date: pickLaterTimestamp(localChat.date, incomingChat.date),
    model: localChat.model || incomingChat.model || '',
    messages: mergeMessageLists(localChat.messages, incomingChat.messages),
    isArchived: Boolean(localChat.isArchived && incomingChat.isArchived),
    projectId: localChat.projectId || incomingChat.projectId || null,
  };
}

function normalizeScalarValue(value, fallback = '') {
  if (value === null || value === undefined) return fallback;
  return String(value);
}

function mergeScalarPreferLocal(localValue, incomingValue, fallback = '') {
  const local = normalizeScalarValue(localValue, fallback);
  const incoming = normalizeScalarValue(incomingValue, fallback);

  const localHasMeaningful = local !== '' && local !== fallback;
  const incomingHasMeaningful = incoming !== '' && incoming !== fallback;

  if (localHasMeaningful && incomingHasMeaningful) return local;
  if (localHasMeaningful) return local;
  if (incomingHasMeaningful) return incoming;
  return local || incoming || fallback;
}

function mergeProjectsForBackup(localProjectsRaw, incomingProjectsRaw) {
  const localProjects = parseArraySnapshot(localProjectsRaw);
  const incomingProjects = parseArraySnapshot(incomingProjectsRaw);
  const byId = new Map();

  incomingProjects.forEach((project, index) => {
    const normalized = normalizeProjectEntry(project, `incoming-project-${index}`);
    byId.set(normalized.id, normalized);
  });

  localProjects.forEach((project, index) => {
    const normalized = normalizeProjectEntry(project, `local-project-${index}`);
    const existing = byId.get(normalized.id);
    if (!existing) {
      byId.set(normalized.id, normalized);
      return;
    }
    byId.set(normalized.id, mergeProjectEntries(normalized, existing));
  });

  const mergedProjects = Array.from(byId.values())
    .sort((a, b) => toTimestamp(b.createdAt) - toTimestamp(a.createdAt));

  return mergedProjects;
}

function mergeChatsForBackup(localChatsRaw, incomingChatsRaw, validProjectIds) {
  const localChats = parseArraySnapshot(localChatsRaw);
  const incomingChats = parseArraySnapshot(incomingChatsRaw);
  const byId = new Map();

  incomingChats.forEach((chat, index) => {
    const normalized = normalizeChatEntry(chat, `incoming-chat-${index}`);
    byId.set(normalized.id, normalized);
  });

  localChats.forEach((chat, index) => {
    const normalized = normalizeChatEntry(chat, `local-chat-${index}`);
    const existing = byId.get(normalized.id);
    if (!existing) {
      byId.set(normalized.id, normalized);
      return;
    }
    byId.set(normalized.id, mergeChatEntries(normalized, existing));
  });

  const mergedChats = Array.from(byId.values())
    .map((chat) => {
      if (!chat.projectId) return chat;
      return validProjectIds.has(String(chat.projectId))
        ? chat
        : { ...chat, projectId: null };
    })
    .sort((a, b) => toTimestamp(b.date) - toTimestamp(a.date));

  return mergedChats;
}

function mergeBackupDataSnapshots(localSnapshot, incomingSnapshot) {
  const localData = localSnapshot && typeof localSnapshot === 'object' ? localSnapshot : {};
  const incomingData = incomingSnapshot && typeof incomingSnapshot === 'object' ? incomingSnapshot : {};

  const mergedProjects = mergeProjectsForBackup(localData.axiom_projects, incomingData.axiom_projects);
  const projectIdSet = new Set(mergedProjects.map((project) => String(project.id)));
  const mergedChats = mergeChatsForBackup(localData.axiom_chats, incomingData.axiom_chats, projectIdSet);

  return {
    axiom_model: mergeScalarPreferLocal(localData.axiom_model, incomingData.axiom_model, ''),
    axiom_custom_model: mergeScalarPreferLocal(localData.axiom_custom_model, incomingData.axiom_custom_model, ''),
    axiom_theme: mergeScalarPreferLocal(localData.axiom_theme, incomingData.axiom_theme, 'auto'),
    axiom_user_models: mergeScalarPreferLocal(localData.axiom_user_models, incomingData.axiom_user_models, '[]'),
    axiom_extended_context: mergeScalarPreferLocal(localData.axiom_extended_context, incomingData.axiom_extended_context, ''),
    axiom_extended_context_max: mergeScalarPreferLocal(localData.axiom_extended_context_max, incomingData.axiom_extended_context_max, '4000'),
    axiom_chats: JSON.stringify(mergedChats),
    axiom_projects: JSON.stringify(mergedProjects),
  };
}

function countBackupCollections(snapshot) {
  return {
    chats: parseArraySnapshot(snapshot.axiom_chats).length,
    projects: parseArraySnapshot(snapshot.axiom_projects).length,
  };
}

function applyBackupSnapshotToLocalStorage(snapshot, remoteModifiedAt = null) {
  if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) {
    throw new Error('El respaldo remoto no contiene un bloque de datos valido.');
  }

  BACKUP_STORAGE_KEYS.forEach((key) => {
    const hasKey = Object.prototype.hasOwnProperty.call(snapshot, key);
    const value = hasKey && snapshot[key] !== null && snapshot[key] !== undefined
      ? String(snapshot[key])
      : BACKUP_STORAGE_DEFAULTS[key];

    localStorage.setItem(key, value);
  });

  const effectiveModifiedAt = remoteModifiedAt || new Date().toISOString();
  localStorage.setItem(CLOUD_LAST_REMOTE_MODIFIED_AT_KEY, effectiveModifiedAt);
  markLocalDataModified(effectiveModifiedAt);
}

function setCloudButtonEnabled(button, enabled) {
  if (!button) return;
  button.disabled = !enabled;
  button.style.opacity = enabled ? '1' : '0.45';
  button.style.cursor = enabled ? 'pointer' : 'not-allowed';
}

// Copia texto al portapapeles con respaldo para contextos no seguros
// (por ejemplo, si la vista previa se abre desde una IP de la red local).
async function copyTextToClipboard(text) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Continúa con el método clásico.
  }

  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.top = '-1000px';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const copied = document.execCommand('copy');
    document.body.removeChild(area);
    return copied;
  } catch {
    return false;
  }
}

// ======================================
// DIÁLOGOS PROPIOS (sustituyen a alert/confirm nativos)
// ======================================
// showAppDialog() devuelve una Promise<boolean>:
//   - true  -> el usuario pulsó el botón principal (o cerró un aviso simple)
//   - false -> el usuario pulsó Cancelar, Escape o hizo clic fuera
// Los diálogos se encolan para que nunca se solapen entre sí.

const APP_DIALOG_TONES = {
  info:    { title: 'Aviso', accent: 'var(--amber)' },
  success: { title: 'Operación completada', accent: '#7da564' },
  warn:    { title: 'Atención', accent: '#d5a45d' },
  error:   { title: 'Error', accent: '#d15555' },
};

const APP_DIALOG_ICONS = {
  info: '<circle cx="12" cy="12" r="9"/><line x1="12" y1="10.5" x2="12" y2="16"/><line x1="12" y1="7.6" x2="12" y2="7.7"/>',
  success: '<circle cx="12" cy="12" r="9"/><polyline points="8 12.2 11 15.2 16.2 9.6"/>',
  warn: '<path d="M10.6 3.9 2.6 17.9a1.6 1.6 0 0 0 1.4 2.4h16a1.6 1.6 0 0 0 1.4-2.4l-8-14a1.6 1.6 0 0 0-2.8 0z"/><line x1="12" y1="9.5" x2="12" y2="13.5"/><line x1="12" y1="16.4" x2="12" y2="16.5"/>',
  error: '<circle cx="12" cy="12" r="9"/><line x1="9.2" y1="9.2" x2="14.8" y2="14.8"/><line x1="14.8" y1="9.2" x2="9.2" y2="14.8"/>',
};

let appDialogActive = null;
const appDialogQueue = [];

function showAppDialog(options = {}) {
  return new Promise((resolve) => {
    appDialogQueue.push({ options, resolve });
    processAppDialogQueue();
  });
}

function appAlert(message, options = {}) {
  return showAppDialog({ ...options, message, showCancel: false });
}

function appConfirm(message, options = {}) {
  return showAppDialog({ ...options, message, showCancel: true });
}

function processAppDialogQueue() {
  if (appDialogActive || appDialogQueue.length === 0) return;
  appDialogActive = appDialogQueue.shift();
  renderAppDialog(appDialogActive);
}

function closeAppDialog(result) {
  const current = appDialogActive;
  if (!current) return;

  appDialogActive = null;
  const overlay = document.getElementById('appDialogOverlay');
  if (overlay) overlay.remove();
  document.removeEventListener('keydown', handleAppDialogKeydown, true);
  if (current.restoreFocusTo && document.contains(current.restoreFocusTo)) {
    try { current.restoreFocusTo.focus({ preventScroll: true }); } catch { /* sin foco previo */ }
  }
  current.resolve(result);
  processAppDialogQueue();
}

function handleAppDialogKeydown(event) {
  if (!appDialogActive) return;
  if (event.key !== 'Escape') return;
  // Evita que el Escape llegue también al modal de ajustes u otros listeners.
  event.stopImmediatePropagation();
  event.preventDefault();
  closeAppDialog(Boolean(appDialogActive.options && appDialogActive.options.showCancel) ? false : true);
}

function renderAppDialog({ options, resolve }) {
  const tone = APP_DIALOG_TONES[options.tone] ? options.tone : 'info';
  const toneConfig = APP_DIALOG_TONES[tone];
  const title = options.title || toneConfig.title;
  const showCancel = Boolean(options.showCancel);
  const danger = Boolean(options.danger);

  const overlay = document.createElement('div');
  overlay.id = 'appDialogOverlay';
  overlay.className = 'app-dialog-overlay';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-labelledby', 'appDialogTitle');
  overlay.setAttribute('aria-describedby', 'appDialogMessage');

  const card = document.createElement('div');
  card.className = `app-dialog tone-${tone}`;

  const icon = document.createElement('div');
  icon.className = 'app-dialog-icon';
  icon.innerHTML = `<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${APP_DIALOG_ICONS[tone]}</svg>`;

  const titleEl = document.createElement('h3');
  titleEl.className = 'app-dialog-title';
  titleEl.id = 'appDialogTitle';
  titleEl.textContent = title;

  const messageEl = document.createElement('p');
  messageEl.className = 'app-dialog-message';
  messageEl.id = 'appDialogMessage';
  messageEl.textContent = String(options.message ?? '');
  // white-space: pre-line respeta los \n de los mensajes multi-línea.

  const actions = document.createElement('div');
  actions.className = 'app-dialog-actions';

  const resolveSafe = resolve;
  if (showCancel) {
    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.className = 'app-dialog-btn is-cancel';
    cancelBtn.textContent = options.cancelLabel || 'Cancelar';
    cancelBtn.onclick = () => closeAppDialog(false);
    actions.appendChild(cancelBtn);
  }

  const confirmBtn = document.createElement('button');
  confirmBtn.type = 'button';
  confirmBtn.className = `app-dialog-btn is-confirm${danger ? ' is-danger' : ''}`;
  confirmBtn.textContent = options.confirmLabel || (showCancel ? 'Confirmar' : 'Aceptar');
  confirmBtn.onclick = () => closeAppDialog(true);
  actions.appendChild(confirmBtn);

  card.append(icon, titleEl, messageEl, actions);
  overlay.appendChild(card);

  const current = appDialogActive;
  current.restoreFocusTo = document.activeElement instanceof HTMLElement ? document.activeElement : null;

  // Clic fuera: en confirmaciones equivale a Cancelar; en avisos, a Aceptar.
  overlay.addEventListener('mousedown', (event) => {
    if (event.target !== overlay) return;
    closeAppDialog(showCancel ? false : true);
  });

  document.addEventListener('keydown', handleAppDialogKeydown, true);
  document.body.appendChild(overlay);
  setTimeout(() => { try { confirmBtn.focus({ preventScroll: true }); } catch { /* noop */ } }, 30);
}

// --- Catálogo de modelos de OpenRouter (autocompletado del modelo personalizado) ---
// GET /api/v1/models es público y gratuito: consultarlo no consume créditos.
const OPENROUTER_MODELS_URL = 'https://openrouter.ai/api/v1/models';
const OPENROUTER_MODELS_CACHE_KEY = 'axiom_openrouter_models_cache_v2';
const OPENROUTER_MODELS_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const OPENROUTER_MODELS_TIMEOUT_MS = 12000;

let openRouterModelsCache = null;
let openRouterModelsRequest = null;

function normalizeOpenRouterModel(model) {
  if (!model || typeof model.id !== 'string' || !model.id.trim()) return null;
  const pricing = model.pricing || {};
  const prompt = Number(pricing.prompt);
  const completion = Number(pricing.completion);
  const supportedParams = Array.isArray(model.supported_parameters)
    ? model.supported_parameters.map((p) => String(p).toLowerCase())
    : null;
  // true = soporta razonamiento, false = no lo soporta, null = desconocido
  const supportsReasoning = supportedParams
    ? (supportedParams.includes('reasoning')
      || supportedParams.includes('reasoning_effort')
      || supportedParams.includes('include_reasoning'))
    : null;
  return {
    id: model.id,
    name: typeof model.name === 'string' && model.name.trim() ? model.name : model.id,
    context: Number(model.context_length) || 0,
    prompt: Number.isFinite(prompt) ? prompt : null,
    completion: Number.isFinite(completion) ? completion : null,
    supportsReasoning,
  };
}

function readOpenRouterModelsCache() {
  if (openRouterModelsCache) return openRouterModelsCache;
  try {
    const raw = localStorage.getItem(OPENROUTER_MODELS_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.models) || !parsed.models.length) return null;
    openRouterModelsCache = parsed.models;
    return openRouterModelsCache;
  } catch {
    return null;
  }
}

function isOpenRouterModelsCacheStale() {
  try {
    const raw = localStorage.getItem(OPENROUTER_MODELS_CACHE_KEY);
    if (!raw) return true;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed.storedAt !== 'number') return true;
    return (Date.now() - parsed.storedAt) > OPENROUTER_MODELS_CACHE_TTL_MS;
  } catch {
    return true;
  }
}

async function fetchOpenRouterModels(force = false) {
  if (!force) {
    const cached = readOpenRouterModelsCache();
    if (cached && !isOpenRouterModelsCacheStale()) return cached;
  }

  if (openRouterModelsRequest) return openRouterModelsRequest;

  openRouterModelsRequest = (async () => {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), OPENROUTER_MODELS_TIMEOUT_MS);

    try {
      const response = await fetch(OPENROUTER_MODELS_URL, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      });

      if (!response.ok) {
        throw new Error(`Error HTTP ${response.status}`);
      }

      const payload = await response.json();
      const models = (Array.isArray(payload && payload.data) ? payload.data : [])
        .map(normalizeOpenRouterModel)
        .filter(Boolean);

      if (!models.length) {
        throw new Error('El catálogo de OpenRouter llegó vacío.');
      }

      openRouterModelsCache = models;

      try {
        localStorage.setItem(OPENROUTER_MODELS_CACHE_KEY, JSON.stringify({ storedAt: Date.now(), models }));
      } catch {
        // Sin caché persistente: se mantiene en memoria durante la sesión.
      }

      return models;
    } catch (error) {
      if (error && error.name === 'AbortError') {
        throw new Error('OpenRouter tardó demasiado en responder.');
      }
      if (error instanceof TypeError) {
        throw new Error('No se pudo conectar con OpenRouter. Revisa tu conexión.');
      }
      throw error;
    } finally {
      clearTimeout(timeoutId);
      openRouterModelsRequest = null;
    }
  })();

  return openRouterModelsRequest;
}

// Filtra y ordena por relevancia: ID exacta, luego prefijo de ID, luego nombre.
function filterOpenRouterModels(models, query, limit = 60) {
  const normalized = String(query || '').trim().toLowerCase();
  const tokens = normalized.split(/\s+/).filter(Boolean);
  const scored = [];

  models.forEach((model) => {
    const id = model.id.toLowerCase();
    const name = model.name.toLowerCase();

    if (tokens.length && !tokens.every(token => id.includes(token) || name.includes(token))) {
      return;
    }

    let score = 0;
    if (normalized) {
      if (id === normalized) score += 100;
      else if (id.startsWith(normalized)) score += 60;
      else if (id.includes(normalized)) score += 30;

      if (name.startsWith(normalized)) score += 20;
      else if (name.includes(normalized)) score += 5;

      if (id.includes(`/${normalized}`)) score += 10;
    }

    scored.push({ model, score });
  });

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.model.id.localeCompare(b.model.id);
  });

  return {
    total: scored.length,
    items: scored.slice(0, limit).map(entry => entry.model),
  };
}


async function cloudRequest(path, options = {}) {
  // Sin este límite, si el servidor no responde la promesa nunca se resuelve
  // y los botones del modal se quedan bloqueados para siempre.
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 20000);

  try {
    const response = await fetch(path, {
      method: options.method || 'GET',
      credentials: 'include',
      signal: controller.signal,
      headers: {
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        ...(options.headers || {}),
      },
      ...(options.body ? { body: JSON.stringify(options.body) } : {}),
    });

    let payload = null;
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }

    if (!response.ok) {
      const message = payload && payload.error
        ? payload.error
        : `Error HTTP ${response.status}`;
      const error = new Error(message);
      error.status = response.status;
      throw error;
    }

    return payload || {};
  } catch (error) {
    if (error && error.name === 'AbortError') {
      throw new Error('El servidor cloud tardó demasiado en responder. Comprueba que el servidor de vista previa siga activo e inténtalo de nuevo.');
    }
    throw error;
  } finally {
    clearTimeout(timeoutId);
  }
}

async function getCloudStatus() {
  return cloudRequest('/api/cloud/status');
}

async function ensureChatAccess() {
  if (isCheckingChatAccess) return false;
  isCheckingChatAccess = true;
  try {
    const status = await cloudRequest(CHAT_API_URL);
    if (status.success !== true) throw new Error('El servidor no confirmó el acceso al chat.');
    return true;
  } catch (error) {
    await appAlert(error.message, { tone: error.status === 401 ? 'warn' : 'error' });
    if (error.status === 401) {
      openSettingsModal();
      document.getElementById('settingsCloudPasswordInput')?.focus();
    }
    return false;
  } finally {
    isCheckingChatAccess = false;
  }
}

async function requestChatCompletion(body, signal) {
  const response = await fetch(CHAT_API_URL, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  });
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    const serverMessage = typeof data?.error === 'string' ? data.error : '';
    const message = response.status === 413
      ? 'La solicitud es demasiado grande. Reduce el tamaño de los adjuntos o prueba en una conversación nueva.'
      : serverMessage || `Error HTTP ${response.status} al contactar al modelo.`;
    const error = new Error(message);
    error.status = response.status;
    throw error;
  }
  return response;
}

async function unlockCloudSession(password) {
  return cloudRequest('/api/cloud/unlock', {
    method: 'POST',
    body: { password },
  });
}

async function backupDataToCloud() {
  const result = await cloudRequest('/api/cloud/backup', {
    method: 'POST',
    body: {
      data: getBackupSnapshotFromLocalStorage(),
    },
  });

  if (result && result.modifiedAt) {
    localStorage.setItem(CLOUD_LAST_REMOTE_MODIFIED_AT_KEY, result.modifiedAt);
    markLocalDataModified(result.modifiedAt);
  }

  return result;
}

async function restoreDataFromCloudAndReload(options = {}) {
  const { skipConfirm = false, silentSuccess = false } = options;

  if (!skipConfirm) {
    const confirmed = await appConfirm(
      'Esta acción fusionará tus datos locales con el respaldo remoto para conservar la información de ambos lados. ¿Deseas continuar?',
      { title: 'Restaurar desde la nube', tone: 'warn', confirmLabel: 'Fusionar y restaurar' }
    );
    if (!confirmed) return false;
  }

  const result = await cloudRequest('/api/cloud/restore', { method: 'POST' });
  if (!result || !result.payload || !result.payload.data) {
    throw new Error('La respuesta de restauracion cloud no trae datos validos.');
  }

  const mergedSnapshot = mergeBackupDataSnapshots(getBackupSnapshotFromLocalStorage(), result.payload.data);
  const mergeCounts = countBackupCollections(mergedSnapshot);

  applyBackupSnapshotToLocalStorage(mergedSnapshot, result.payload.modifiedAt || null);
  // La fusion deja datos locales no necesariamente iguales al remoto, por eso marcamos cambio local nuevo.
  markLocalDataModified();

  if (!silentSuccess) {
    await appAlert(`Fusión completada: ${mergeCounts.chats} conversaciones y ${mergeCounts.projects} proyectos disponibles.`, { tone: 'success' });
  }

  location.reload();
  return true;
}

function formatCloudTimestamp(timestamp) {
  if (!timestamp) return 'desconocida';
  const parsed = new Date(timestamp);
  if (Number.isNaN(parsed.getTime())) return String(timestamp);
  return parsed.toLocaleString('es-ES', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function showCloudFreshnessDecisionModal(statusPayload) {
  if (document.getElementById(CLOUD_DECISION_MODAL_ID)) return;

  const remoteModifiedAt = statusPayload && statusPayload.modifiedAt ? statusPayload.modifiedAt : '';
  const remoteLabel = formatCloudTimestamp(remoteModifiedAt);

  const modalHTML = `
    <div id="${CLOUD_DECISION_MODAL_ID}" style="position: fixed; inset: 0; background: rgba(15, 14, 13, 0.94); z-index: 21000; display: flex; align-items: center; justify-content: center; padding: 16px;">
      <div style="background: var(--surface); border: 1px solid var(--border); border-radius: 10px; width: 480px; max-width: 100%; padding: 24px; box-shadow: 0 20px 60px rgba(0, 0, 0, 0.35);">
        <h3 style="margin: 0 0 10px; color: var(--text); font-size: 18px; font-weight: 500; letter-spacing: 0.02em;">Respaldo remoto más reciente detectado</h3>
        <p style="margin: 0 0 16px; color: var(--text-muted); font-size: 13px; line-height: 1.6;">
          Se detectó una versión cloud más reciente que tus datos locales.<br>
          Último respaldo remoto: <strong style="color: var(--text);">${remoteLabel}</strong>
        </p>
        <div style="display: flex; gap: 10px;">
          <button id="cloudDecisionKeepLocalBtn" class="data-action-btn" style="flex: 1;">Continuar con datos locales</button>
          <button id="cloudDecisionRestoreBtn" class="data-action-btn" style="flex: 1; border-color: var(--amber-dim); color: var(--text);">Restaurar</button>
        </div>
      </div>
    </div>
  `;

  document.body.insertAdjacentHTML('beforeend', modalHTML);

  const modal = document.getElementById(CLOUD_DECISION_MODAL_ID);
  const keepLocalBtn = document.getElementById('cloudDecisionKeepLocalBtn');
  const restoreBtn = document.getElementById('cloudDecisionRestoreBtn');

  if (keepLocalBtn) {
    keepLocalBtn.onclick = () => {
      sessionStorage.setItem(CLOUD_DISMISSED_REMOTE_MODIFIED_SESSION_KEY, remoteModifiedAt || '__unknown__');
      if (modal) modal.remove();
    };
  }

  if (restoreBtn) {
    restoreBtn.onclick = async () => {
      setCloudButtonEnabled(keepLocalBtn, false);
      setCloudButtonEnabled(restoreBtn, false);
      restoreBtn.innerText = 'Restaurando...';
      try {
        await restoreDataFromCloudAndReload({ skipConfirm: true, silentSuccess: true });
      } catch (error) {
        await appAlert(`No se pudo restaurar el respaldo remoto: ${error.message}`, { tone: 'error' });
        setCloudButtonEnabled(keepLocalBtn, true);
        setCloudButtonEnabled(restoreBtn, true);
        restoreBtn.innerText = 'Restaurar';
      }
    };
  }
}

async function checkCloudFreshnessOnStartup() {
  try {
    const status = await getCloudStatus();
    if (!status || !status.authenticated || !status.hasBackup || !status.modifiedAt) return;

    localStorage.setItem(CLOUD_LAST_REMOTE_MODIFIED_AT_KEY, status.modifiedAt);

    const localModifiedAt = localStorage.getItem(CLOUD_LOCAL_MODIFIED_AT_KEY) || '';
    const dismissedForSession = sessionStorage.getItem(CLOUD_DISMISSED_REMOTE_MODIFIED_SESSION_KEY) || '';

    const isRemoteNewer = !localModifiedAt || status.modifiedAt > localModifiedAt;
    if (!isRemoteNewer) return;
    if (dismissedForSession && dismissedForSession === status.modifiedAt) return;

    showCloudFreshnessDecisionModal(status);
  } catch (error) {
    console.error('No se pudo verificar el estado cloud al iniciar:', error);
  }
}

function saveState() {
  localStorage.setItem('axiom_chats', JSON.stringify(chatHistory));
  localStorage.setItem('axiom_projects', JSON.stringify(projects));
  markLocalDataModified();
  renderHistoryList();
}

function toggleExportButton(visible) {
  const btn = document.querySelector('chat-topbar .export-chat-btn');
  if (btn) btn.style.display = visible ? 'flex' : 'none';
}

function updateTopbarModel(modelId) {
  const modelText = document.querySelector('chat-topbar .current-model-name');
  if (modelText) {
    if (modelId === "liquid/lfm-2-24b-a2b") {
      modelText.innerText = "liquid/lfm-2-24b";
    } else if (modelId === "mistralai/mistral-small-2603") {
      modelText.innerText = "mistral-small-2603";
    } else if (modelId === "google/gemini-2.5-flash") {
      modelText.innerText = "gemini-2.5-flash";
    } else if (modelId && modelId.trim()) {
      modelText.innerText = modelId;
    } else {
      modelText.innerText = "mistralai/mistral-small";
    }
  }
}

function normalizeReasoningEffort(level) {
  return REASONING_LEVELS.includes(level) ? level : 'default';
}

function getActiveChat() {
  if (!currentChatId) return null;
  return chatHistory.find(c => c.id === currentChatId) || null;
}

function getActiveReasoningEffort() {
  const chat = getActiveChat();
  return normalizeReasoningEffort(chat ? chat.reasoningEffort : pendingReasoningEffort);
}

function updateTopbarReasoning(level) {
  const topbarEl = document.querySelector('chat-topbar');
  if (topbarEl && typeof topbarEl.setReasoning === 'function') {
    topbarEl.setReasoning(normalizeReasoningEffort(level));
  }
}

// Habilita/deshabilita el selector de razonamiento según las capacidades
// reales del modelo activo (catálogo OpenRouter: supported_parameters).
// Si el modelo no aparece en el catálogo (p. ej. modelos personalizados),
// se mantiene habilitado porque su soporte es desconocido.
async function refreshReasoningSupportForActiveModel() {
  const chat = getActiveChat();
  const modelId = chat ? (chat.model || defaultGlobalModel) : defaultGlobalModel;

  let found = null;
  const cached = readOpenRouterModelsCache();
  if (cached) found = cached.find((m) => m.id === modelId) || null;
  if (!found) {
    try {
      const models = await fetchOpenRouterModels();
      found = models.find((m) => m.id === modelId) || null;
    } catch {
      found = null;
    }
  }

  // Ignorar resultados obsoletos si el usuario cambió de chat/modelo mientras tanto.
  const currentChat = getActiveChat();
  const currentModelId = currentChat ? (currentChat.model || defaultGlobalModel) : defaultGlobalModel;
  if (currentModelId !== modelId) return;

  const supported = found ? found.supportsReasoning : null;
  const topbarEl = document.querySelector('chat-topbar');
  if (topbarEl && typeof topbarEl.setReasoningSupport === 'function') {
    topbarEl.setReasoningSupport(supported);
  }
}

function setActiveReasoningEffort(level) {
  const normalized = normalizeReasoningEffort(level);
  const chat = getActiveChat();
  if (chat) {
    if (chat.isArchived) return;
    chat.reasoningEffort = normalized;
    saveState();
  } else {
    pendingReasoningEffort = normalized;
  }
  updateTopbarReasoning(normalized);
}

// ======================================
// INDICADOR GLOBAL DE TOKENS / COSTE
// Suma el `usage` real reportado por OpenRouter en cada respuesta de la
// conversación actual. El coste se valida contra el catálogo público
// GET /api/v1/models (pricing.prompt / pricing.completion por token).
// ======================================
function formatUsdValue(n) {
  return `$${(Number(n) || 0).toFixed(4)}`;
}

function getCachedModelPricing(modelId) {
  try {
    const models = readOpenRouterModelsCache();
    if (!models) return { prompt: null, completion: null };
    const found = models.find((m) => m.id === modelId);
    if (!found) return { prompt: null, completion: null };
    return { prompt: found.prompt, completion: found.completion };
  } catch {
    return { prompt: null, completion: null };
  }
}

function buildUsageRecord(rawUsage, pricing) {
  if (!rawUsage || typeof rawUsage !== 'object') return null;

  const promptTokens = Number(rawUsage.prompt_tokens) || 0;
  const completionTokens = Number(rawUsage.completion_tokens) || 0;
  const totalTokens = Number(rawUsage.total_tokens) || (promptTokens + completionTokens);
  const reasoningTokens = Number(rawUsage.completion_tokens_details && rawUsage.completion_tokens_details.reasoning_tokens) || 0;
  const cachedTokens = Number(rawUsage.prompt_tokens_details && rawUsage.prompt_tokens_details.cached_tokens) || 0;

  const costDetails = rawUsage.cost_details || {};
  let promptCost = costDetails.upstream_inference_prompt_cost ?? costDetails.upstream_inference_input_cost;
  let completionCost = costDetails.upstream_inference_completions_cost ?? costDetails.upstream_inference_output_cost;

  if ((promptCost === null || promptCost === undefined) && pricing && pricing.prompt != null) {
    promptCost = promptTokens * pricing.prompt;
  }
  if ((completionCost === null || completionCost === undefined) && pricing && pricing.completion != null) {
    completionCost = completionTokens * pricing.completion;
  }

  promptCost = Number(promptCost) || 0;
  completionCost = Number(completionCost) || 0;

  let cost = Number(rawUsage.cost);
  if (!Number.isFinite(cost)) cost = promptCost + completionCost;

  // Ajustar el desglose para que sume exactamente el coste real reportado.
  const splitSum = promptCost + completionCost;
  if (splitSum > 0 && cost > 0 && Math.abs(splitSum - cost) > 0.0000001) {
    const factor = cost / splitSum;
    promptCost *= factor;
    completionCost *= factor;
  }

  const priced = Boolean(
    (pricing && (pricing.prompt != null || pricing.completion != null))
    || costDetails.upstream_inference_prompt_cost != null
    || costDetails.upstream_inference_completions_cost != null
    || costDetails.upstream_inference_input_cost != null
    || costDetails.upstream_inference_output_cost != null
  );

  return {
    promptTokens,
    completionTokens,
    totalTokens,
    reasoningTokens,
    cachedTokens,
    promptCost,
    completionCost,
    cost,
    priced,
  };
}

function computeConversationUsage(messages) {
  const totals = {
    promptTokens: 0,
    completionTokens: 0,
    reasoningTokens: 0,
    cachedTokens: 0,
    totalTokens: 0,
    promptCost: 0,
    completionCost: 0,
    cost: 0,
    apiCalls: 0,
    durationMs: 0,
    tokPerSec: 0,
    repliesWithUsage: 0,
    pricedReplies: 0,
  };

  (messages || []).forEach((msg) => {
    const usage = msg && msg.usage;
    if (!usage) return;
    totals.promptTokens += Number(usage.promptTokens) || 0;
    totals.completionTokens += Number(usage.completionTokens) || 0;
    totals.reasoningTokens += Number(usage.reasoningTokens) || 0;
    totals.cachedTokens += Number(usage.cachedTokens) || 0;
    totals.promptCost += Number(usage.promptCost) || 0;
    totals.completionCost += Number(usage.completionCost) || 0;
    totals.cost += Number(usage.cost) || 0;
    totals.apiCalls += Number(usage.apiCalls) || 1;
    totals.durationMs += Number(usage.durationMs) || 0;
    totals.repliesWithUsage += 1;
    if (usage.priced) totals.pricedReplies += 1;
  });

  totals.totalTokens = totals.promptTokens + totals.completionTokens;
  totals.tokPerSec = totals.durationMs > 0 && totals.completionTokens > 0
    ? totals.completionTokens / (totals.durationMs / 1000)
    : 0;
  return totals;
}

function updateTopbarUsage() {
  const totals = computeConversationUsage(currentMessages);
  const topbarEl = document.querySelector('chat-topbar');
  if (topbarEl && typeof topbarEl.setUsage === 'function') {
    topbarEl.setUsage(totals);
  }
}

function createNewChat(options = {}) {
  if (isGenerating) return;
  closeMobileMenu();

  // El botón del panel lateral no tiene contexto de proyecto: si venimos de la
  // vista de un proyecto, hay que limpiar la selección para que la tarjeta no
  // quede marcada como activa (la conversación nueva no pertenece al proyecto).
  // El botón interno de la vista de proyecto sí pasa su id: la tarjeta sigue
  // marcada y la próxima conversación se crea dentro de ese proyecto.
  const contextProjectId = options && options.projectId ? options.projectId : null;
  currentProjectViewId = contextProjectId;
  pendingProjectId = contextProjectId;

  // En fase Fantasma, 'Nueva Conversación' no instancía inmediatamente el objeto de la base datos
  // Simplemente renderiza la pantalla de bienvenida CTA pero ENCIENDE el input
  renderEmptyState(true);
}

function loadChat(id) {
  if (isGenerating) return;
  closeMobileMenu();
  currentProjectViewId = null; // Salir de la vista de proyecto si estamos en ella
  pendingProjectId = null; // Abrir otra conversación descarta el proyecto pendiente
  
  // Reactivamos la caja de texto visualmente si estaba apagada
  const inputEl = document.querySelector('chat-input');
  if (inputEl) inputEl.style.display = 'contents';
  
  // Habilitar la exportación global si hay chat abierto
  toggleExportButton(true);
  
  const chat = chatHistory.find(c => c.id === id);
  if (chat) {
    currentChatId = chat.id;
    currentMessages = [...chat.messages];
    renderHistoryList(); // Para actualizar la clase 'active'
    
    // Configuración visual basada en el estado de archivo
    const inputEl = document.querySelector('chat-input');
    renderCurrentChat(chat.isArchived); // Pasamos modo estricto
    
    updateTopbarModel(chat.model || defaultGlobalModel);
    updateTopbarReasoning(chat.reasoningEffort || 'default');
    refreshReasoningSupportForActiveModel();
    
    if (chat.isArchived) {
      if (inputEl) inputEl.style.display = 'none';
      
      const msgs = document.getElementById('messages');
      if (msgs) {
        const banner = document.createElement('div');
        banner.className = 'read-only-banner';
        banner.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="21 8 21 21 3 21 3 8"></polyline><rect x="1" y="3" width="22" height="5"></rect></svg> <span>Canal de Larga Distancia. Bloqueado en Modo Sólo Lectura (Archivado).</span>`;
        msgs.appendChild(banner);
        scrollToBottom();
      }
    } else {
      if (inputEl) inputEl.style.display = 'contents';
    }
  }
}

function updateCurrentChat() {
  const chatIndex = chatHistory.findIndex(c => c.id === currentChatId);
  if (chatIndex !== -1) {
    chatHistory[chatIndex].messages = [...currentMessages];
    
    // Generar título automático si es el primer mensaje
    if (chatHistory[chatIndex].title === "Nueva conversación" && currentMessages.length > 0) {
      const firstMsg = currentMessages.find(m => m.role === 'user');
      if (firstMsg) {
        // Título provisional
        const provisional_title = firstMsg.content.substring(0, 30) + (firstMsg.content.length > 30 ? '...' : '');
        chatHistory[chatIndex].title = provisional_title;
        
        // Actualizar visualmente el interior para dar respuesta táctil inmediata
        const temporalTitleNode = document.getElementById('chatInternalTitle');
        if (temporalTitleNode) temporalTitleNode.innerText = provisional_title;
        
        // Lanzar generador IA en el fondo
        generateAITitle(currentChatId, firstMsg.content);
      }
    }
  }
  saveState();
}

async function generateAITitle(chatId, content) {
  // Retraso minúsculo para permitir que generateAIResponse bloquee primero la bandera
  await new Promise(r => setTimeout(r, 100));
  
  // Esperar a que finalice la respuesta generativa principal para no violar el límite 
  // de conexiones concurrentes de proveedores restringidos (Liquid / Proxies Gratuitos)
  while (isGenerating) {
    await new Promise(r => setTimeout(r, 1000));
  }

  try {
    const response = await requestChatCompletion({
      model: chatHistory[chatHistory.findIndex(c => c.id === chatId)]?.model || defaultGlobalModel,
      messages: [
        { role: "user", content: "INSTRUCCIÓN DE SISTEMA: Genera un título corto (máximo 4 palabras) que describa la intención o tema de este mensaje. No uses comillas, puntos finales ni explicaciones. Solo el título.\n\nMENSAJE:\n" + content }
      ]
    });
    
    const data = await response.json();
    const generated = data.choices?.[0]?.message?.content;
    if (typeof generated !== 'string' || !generated.trim()) {
      throw new Error(data.error?.message || 'OpenRouter devolvió un título vacío.');
    }

    const chat = chatHistory.find(c => c.id === chatId);
    if (!chat) return;

    const title = generated.trim().replace(/^["']|["']$/g, '');
    chat.title = title;
    saveState();

    if (currentChatId === chatId) {
      const internalTitle = document.getElementById('chatInternalTitle');
      if (internalTitle) {
        internalTitle.innerText = title;
      } else {
        renderCurrentChat();
      }
    }
  } catch (e) {
    console.error("Fallo al generar el título: ", e);
  }
}

async function deleteChat(id) {
  if (currentChatId === id && isGenerating) return;

  const chat = chatHistory.find(c => c.id === id);
  const confirmed = await appConfirm(
    `¿Eliminar la conversación "${chat && chat.title ? chat.title : 'Sin título'}"?\n\nEsta acción no se puede deshacer.`,
    { tone: 'warn', danger: true, title: 'Eliminar conversación', confirmLabel: 'Eliminar', cancelLabel: 'Cancelar' }
  );
  if (!confirmed) return;

  const deletingActiveChat = currentChatId === id;

  chatHistory = chatHistory.filter(c => c.id !== id);

  if (deletingActiveChat) {
    currentChatId = null;
    currentMessages = [];
  }

  saveState();

  if (deletingActiveChat) {
    // Al borrar la conversación abierta se vuelve a la pantalla de inicio:
    // saltar automáticamente a otra conversación daba un contexto equivocado.
    currentProjectViewId = null;
    renderEmptyState(true);
  }
}

async function archiveChat(id) {
  const chat = chatHistory.find(c => c.id === id);
  if (!chat) return;

  const confirmed = await appConfirm(
    `¿Archivar la conversación "${chat.title}"?\n\nPodrás desarchivarla en cualquier momento desde el Archivo.`,
    { tone: 'info', title: 'Archivar conversación', confirmLabel: 'Archivar', cancelLabel: 'Cancelar' }
  );
  if (!confirmed) return;

  const archivingActiveChat = currentChatId === id;

  chat.isArchived = true;

  if (archivingActiveChat) {
    currentChatId = null;
    currentMessages = [];
  }

  saveState();

  if (archivingActiveChat) {
    // Igual que al borrar: si archivamos la conversación abierta se vuelve al
    // inicio en lugar de abrir otra conversación por sorpresa.
    currentProjectViewId = null;
    renderEmptyState(true);
  }
}

function unarchiveChat(id) {
  const chat = chatHistory.find(c => c.id === id);
  if (chat) {
    chat.isArchived = false;
    saveState();
    loadChat(id);
  }
}

function renderArchivedView() {
  closeMobileMenu();
  currentChatId = null; // deselect active list style
  currentMessages = [];
  pendingProjectId = null; // ver archivados descarta el proyecto pendiente
  
  toggleExportButton(false);
  
  const inputEl = document.querySelector('chat-input');
  if (inputEl) inputEl.style.display = 'none';

  const messagesContainer = document.getElementById('messages');
  if (!messagesContainer) return;
  
  const archived = chatHistory.filter(c => c.isArchived);
  
  if (archived.length === 0) {
    messagesContainer.innerHTML = `
      <div style="flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; height: 100%; animation: fadeUp 0.3s ease both;">
        <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="var(--border)" stroke-width="1" style="margin-bottom: 24px;"><polyline points="21 8 21 21 3 21 3 8"></polyline><rect x="1" y="3" width="22" height="5"></rect><line x1="10" y1="12" x2="14" y2="12"></line></svg>
        <p style="color: var(--text-dim); text-align: center; max-width: 300px;">El archivo central está vacío.</p>
      </div>
    `;
    renderHistoryList();
    return;
  }
  
  let cardsHTML = archived.map(c => {
    const d = new Date(c.date).toLocaleDateString();
    return `
      <div class="archived-card" data-id="${c.id}">
        <div class="card-header">
          <div class="card-title-wrapper" style="overflow: hidden; white-space: nowrap; flex: 1; margin-right: 12px; mask-image: linear-gradient(to right, black 85%, transparent 100%); -webkit-mask-image: linear-gradient(to right, black 85%, transparent 100%);">
            <h4 class="card-title-text" title="${c.title}" style="display: inline-block; margin: 0;">${c.title}</h4>
          </div>
          <span class="card-date">${d}</span>
        </div>
        <div class="card-body">
          <p>${c.messages.length} transmisiones guardadas</p>
        </div>
        <div class="card-footer">
          <button class="card-btn unarch-btn">Desarchivar</button>
          <button class="card-btn del-btn" style="color: #d15555; border-color: #5a2e2e;">Eliminar</button>
        </div>
      </div>
    `;
  }).join('');
  
  messagesContainer.innerHTML = `
    <div style="padding: 24px 40px; animation: msgIn 0.3s ease both; flex: 1; overflow-y: auto;" class="archived-scroll-container">
      <h2 style="font-family: 'DM Serif Display', serif; font-size: 24px; color: var(--text); margin-bottom: 32px; padding-bottom: 16px; border-bottom: 1px solid var(--border);">Cámaras de Archivo</h2>
      <div class="archived-grid">
        ${cardsHTML}
      </div>
    </div>
  `;
  renderHistoryList(); // clear active class from sidebar

  messagesContainer.querySelectorAll('.archived-card').forEach(card => {
    const id = card.getAttribute('data-id');
    
    card.addEventListener('click', (e) => {
      // Ignorar burbujeo si el click fue en un boton nativo interno
      if (!e.target.closest('button')) {
        loadChat(id);
      }
    });

    card.addEventListener('mouseenter', () => {
      const wrapper = card.querySelector('.card-title-wrapper');
      const text = card.querySelector('.card-title-text');
      if (wrapper && text && text.scrollWidth > wrapper.clientWidth) {
         const over = text.scrollWidth - wrapper.clientWidth + 15;
         text.style.transition = `transform ${over * 20}ms linear 0.2s`; // ligero delay inicial
         text.style.transform = `translateX(-${over}px)`;
      }
    });

    card.addEventListener('mouseleave', () => {
      const text = card.querySelector('.card-title-text');
      if (text) {
         text.style.transition = 'transform 0.4s cubic-bezier(0.2, 0.8, 0.2, 1)';
         text.style.transform = 'translateX(0)';
      }
    });

    card.querySelector('.unarch-btn').addEventListener('click', (e) => {
      e.stopPropagation();
      unarchiveChat(id);
    });
    
    card.querySelector('.del-btn').addEventListener('click', (e) => {
      e.stopPropagation();
      deleteChat(id);
      renderArchivedView();
    });
  });
}

function renderEmptyState(showInput = false) {
  currentChatId = null;
  currentMessages = [];
  
  toggleExportButton(false);
  
  const messagesContainer = document.getElementById('messages');
  if (messagesContainer) {
    messagesContainer.innerHTML = `
      <div id="emptyStateCTA" style="flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; height: 100%; animation: fadeUp 0.6s ease both;">
        <div style="width: 72px; height: 72px; border-radius: 50%; background: var(--surface-2); border: 1px solid var(--border); display: flex; align-items: center; justify-content: center; box-shadow: 0 0 30px rgba(240,168,50,0.08); margin-bottom: 24px;">
           <div class="logo-dot" style="width: 14px; height: 14px; box-shadow: 0 0 10px var(--amber); animation-duration: 3s;"></div>
        </div>
        <h2 style="font-family: 'DM Serif Display', serif; font-size: 24px; color: var(--text); margin-bottom: 12px; letter-spacing: 0.05em;">AXIOM Intelligence</h2>
        <p style="color: var(--text-dim); text-align: center; max-width: 320px; font-size: 13px; line-height: 1.6;">
          ${showInput 
            ? "Sistema en línea. ¿En qué te puedo ayudar hoy?" 
            : "Todos los canales bidireccionales están vacíos.<br><br>Inicia una 'Nueva conversación' desde el panel para restablecer el enlace."}
        </p>
      </div>
    `;
  }
  
  // Opción B: Ocultar el input completo hasta crear nuevo chat (Salvo cuando el usuario solicitó uno nuevo pero sin teclear)
  const inputEl = document.querySelector('chat-input');
  if (inputEl) {
    if (showInput) {
      inputEl.style.display = 'contents';
      setTimeout(() => document.getElementById('chatInput')?.focus(), 100);
    } else {
      inputEl.style.display = 'none';
    }
  }

  updateTopbarModel(defaultGlobalModel);
  updateTopbarReasoning(pendingReasoningEffort);
  refreshReasoningSupportForActiveModel();
  updateTopbarUsage();
  renderHistoryList(); // Refresca y quita cualquier clase "active" de la lista
}

// ======================================
// GESTIÓN DE PROYECTOS
// ======================================
function createProject(name, icon, color) {
  const newProject = {
    id: Date.now().toString(),
    name: name || 'Nuevo Proyecto',
    icon: icon || '📁',
    color: color || '#cca457',
    createdAt: new Date().toISOString()
  };
  projects.unshift(newProject);
  saveState();
  return newProject;
}

function renameProject(projectId, newName, newIcon, newColor) {
  const project = projects.find(p => p.id === projectId);
  if (!project) return;
  if (newName) project.name = newName.trim();
  if (newIcon !== undefined) project.icon = newIcon;
  if (newColor) project.color = newColor;
  saveState();
}

function deleteProject(projectId) {
  // Desvincular todos los chats del proyecto (sin borrarlos)
  chatHistory.forEach(c => {
    if (c.projectId === projectId) {
      c.projectId = null;
    }
  });
  projects = projects.filter(p => p.id !== projectId);
  if (pendingProjectId === projectId) pendingProjectId = null;
  saveState();
}

function assignChatToProject(chatId, projectId) {
  const chat = chatHistory.find(c => c.id === chatId);
  if (!chat) return;
  // Si el projectId es null o vacío, desvinculamos
  chat.projectId = projectId || null;
  // Al mover a un proyecto, si estaba archivado lo desarchivamos
  if (projectId && chat.isArchived) {
    chat.isArchived = false;
  }
  saveState();
}

function openNewProjectModal() {
  const modal = document.getElementById('newProjectModal');
  if (!modal) return;
  
  // Reset campos
  document.getElementById('newProjNameInput').value = '';
  document.getElementById('newProjIconInput').value = '📁';
  document.getElementById('newProjColorInput').value = '#cca457';
  
  modal.style.display = 'flex';
  setTimeout(() => document.getElementById('newProjNameInput').focus(), 50);
  
  const cancelBtn = document.getElementById('newProjCancel');
  const createBtn = document.getElementById('newProjCreate');
  
  const closeModal = () => {
    modal.style.display = 'none';
    cancelBtn.onclick = null;
    createBtn.onclick = null;
  };
  
  cancelBtn.onclick = closeModal;
  createBtn.onclick = () => {
    const name = document.getElementById('newProjNameInput').value.trim();
    const icon = document.getElementById('newProjIconInput').value.trim() || '📁';
    const color = document.getElementById('newProjColorInput').value;
    if (!name) { document.getElementById('newProjNameInput').focus(); return; }
    createProject(name, icon, color);
    closeModal();
  };
}

function openEditProjectModal(projectId) {
  const project = projects.find(p => p.id === projectId);
  if (!project) return;
  
  const modal = document.getElementById('editProjectModal');
  document.getElementById('editProjNameInput').value = project.name;
  document.getElementById('editProjIconInput').value = project.icon || '📁';
  document.getElementById('editProjColorInput').value = project.color || '#cca457';
  
  modal.style.display = 'flex';
  setTimeout(() => document.getElementById('editProjNameInput').focus(), 50);
  
  const cancelBtn = document.getElementById('editProjCancel');
  const saveBtn = document.getElementById('editProjSave');
  
  const closeModal = () => {
    modal.style.display = 'none';
    cancelBtn.onclick = null;
    saveBtn.onclick = null;
  };
  
  cancelBtn.onclick = closeModal;
  saveBtn.onclick = () => {
    const name = document.getElementById('editProjNameInput').value.trim();
    const icon = document.getElementById('editProjIconInput').value.trim() || '📁';
    const color = document.getElementById('editProjColorInput').value;
    if (!name) return;
    renameProject(projectId, name, icon, color);
    closeModal();
  };
}

function editChat(id) {
  const chat = chatHistory.find(c => c.id === id);
  if (!chat) return;
  
  const modal = document.getElementById('editModal');
  const input = document.getElementById('editModalInput');
  const cancelBtn = document.getElementById('editModalCancel');
  const saveBtn = document.getElementById('editModalSave');
  const projSelect = document.getElementById('editModalProjectSelect');
  
  input.value = chat.title;
  
  // Poblar el selector de proyectos dinámicamente
  projSelect.innerHTML = '<option value="">— Sin proyecto (Recientes) —</option>';
  projects.forEach(p => {
    const opt = document.createElement('option');
    opt.value = p.id;
    opt.textContent = `${p.icon || '📁'} ${p.name}`;
    if (chat.projectId === p.id) opt.selected = true;
    projSelect.appendChild(opt);
  });
  
  modal.style.display = 'flex';
  setTimeout(() => input.focus(), 50);
  
  const closeAndClean = () => {
    modal.style.display = 'none';
    cancelBtn.onclick = null;
    saveBtn.onclick = null;
    input.onkeydown = null;
  };

  cancelBtn.onclick = closeAndClean;
  
  saveBtn.onclick = () => {
    const newTitle = input.value;
    if (newTitle && newTitle.trim().length > 0) {
      chat.title = newTitle.trim();
      if (currentChatId === id) {
        const internalTitle = document.getElementById('chatInternalTitle');
        if (internalTitle) internalTitle.innerText = chat.title;
      }
    }
    // Guardar la asignación de proyecto
    const selectedProjectId = projSelect.value || null;
    assignChatToProject(id, selectedProjectId);
    // assignChatToProject llama saveState() internamente
    closeAndClean();
  };

  input.onkeydown = (e) => {
    if (e.key === 'Enter') saveBtn.onclick();
    if (e.key === 'Escape') closeAndClean();
  };
}

// ======================================
// COMPONENTES DE AJUSTES Y MODALES INYECTADOS
// ======================================
function setupEditModal() {
  if (document.getElementById('editModal')) return;
  
  const sharedStyle = `padding: 12px 14px; background: var(--bg); border: 1px solid var(--border); color: var(--text); border-radius: var(--radius); font-family: inherit; font-size: 14px; outline: none; transition: border-color 0.2s; width: 100%; box-sizing: border-box;`;
  const sharedBtnCancel = `padding: 8px 16px; background: transparent; border: 1px solid var(--border); color: var(--text-muted); font-size: 13px; border-radius: var(--radius); cursor: pointer; transition: all 0.2s;`;
  const sharedBtnSave = `padding: 8px 16px; background: var(--amber); border: none; color: #0f0e0d; font-size: 13px; font-weight: 500; border-radius: var(--radius); cursor: pointer; transition: all 0.2s;`;
  
  const modalHTML = `
    <!-- Modal Editar Chat -->
    <div id="editModal" style="display: none; position: fixed; inset: 0; background: rgba(15, 14, 13, 0.85); z-index: 10000; align-items: center; justify-content: center; backdrop-filter: blur(2px);">
      <div style="background: var(--surface); padding: 24px; border-radius: 8px; border: 1px solid var(--border); width: 400px; max-width: 90%; animation: slideIn 0.3s ease;">
        <h3 style="margin-bottom: 16px; font-weight: 500; font-size: 16px; color: var(--text); letter-spacing: 0.02em;">Editar conversación</h3>
        <label style="display: block; font-size: 12px; color: var(--text-muted); margin-bottom: 6px;">Nombre</label>
        <input type="text" id="editModalInput" style="${sharedStyle} margin-bottom: 16px;" onfocus="this.style.borderColor='var(--amber-dim)'" onblur="this.style.borderColor='var(--border)'" />
        <label style="display: block; font-size: 12px; color: var(--text-muted); margin-bottom: 6px;">Mover a Proyecto</label>
        <select id="editModalProjectSelect" style="${sharedStyle} margin-bottom: 20px; cursor: pointer; color: var(--text); appearance: none; background-image: url('data:image/svg+xml,<svg xmlns=%22http://www.w3.org/2000/svg%22 width=%2212%22 height=%2212%22 fill=%22%23888%22 viewBox=%220 0 16 16%22><path d=%22M7.247 11.14L2.451 5.658C1.885 5.013 2.345 4 3.204 4h9.592a1 1 0 0 1 .753 1.659l-4.796 5.48a1 1 0 0 1-1.506 0z%22/></svg>'); background-repeat: no-repeat; background-position: right 12px center; padding-right: 32px;">
          <option value="">— Sin proyecto (Recientes) —</option>
        </select>
        <div style="display: flex; justify-content: flex-end; gap: 10px;">
          <button id="editModalCancel" style="${sharedBtnCancel}" onmouseover="this.style.color='var(--text)'; this.style.borderColor='var(--amber-dim)';" onmouseout="this.style.color='var(--text-muted)'; this.style.borderColor='var(--border)';">Cancelar</button>
          <button id="editModalSave" style="${sharedBtnSave}">Guardar</button>
        </div>
      </div>
    </div>

    <!-- Modal Nuevo Proyecto -->
    <div id="newProjectModal" style="display: none; position: fixed; inset: 0; background: rgba(15, 14, 13, 0.85); z-index: 10000; align-items: center; justify-content: center; backdrop-filter: blur(2px);">
      <div style="background: var(--surface); padding: 24px; border-radius: 8px; border: 1px solid var(--border); width: 400px; max-width: 90%; animation: slideIn 0.3s ease;">
        <h3 style="margin-bottom: 6px; font-weight: 500; font-size: 16px; color: var(--text);">Nuevo Proyecto</h3>
        <p style="font-size: 12px; color: var(--text-dim); margin-bottom: 20px;">Los proyectos agrupan conversaciones relacionadas.</p>
        <label style="display: block; font-size: 12px; color: var(--text-muted); margin-bottom: 6px;">Nombre del proyecto</label>
        <input type="text" id="newProjNameInput" placeholder="Ej: Desarrollo Web" style="${sharedStyle} margin-bottom: 16px;" onfocus="this.style.borderColor='var(--amber-dim)'" onblur="this.style.borderColor='var(--border)'" />
        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 20px;">
          <div>
            <label style="display: block; font-size: 12px; color: var(--text-muted); margin-bottom: 6px;">Icono (emoji o letra)</label>
            <input type="text" id="newProjIconInput" placeholder="📁" maxlength="4" style="${sharedStyle} text-align: center; font-size: 20px;" onfocus="this.style.borderColor='var(--amber-dim)'" onblur="this.style.borderColor='var(--border)'" />
          </div>
          <div>
            <label style="display: block; font-size: 12px; color: var(--text-muted); margin-bottom: 6px;">Color de acento</label>
            <input type="color" id="newProjColorInput" value="#cca457" style="width: 100%; height: 46px; border: 1px solid var(--border); border-radius: var(--radius); cursor: pointer; background: var(--bg); padding: 4px;" />
          </div>
        </div>
        <div style="display: flex; justify-content: flex-end; gap: 10px;">
          <button id="newProjCancel" style="${sharedBtnCancel}" onmouseover="this.style.color='var(--text)'; this.style.borderColor='var(--amber-dim)';" onmouseout="this.style.color='var(--text-muted)'; this.style.borderColor='var(--border)';">Cancelar</button>
          <button id="newProjCreate" style="${sharedBtnSave}">Crear Proyecto</button>
        </div>
      </div>
    </div>

    <!-- Modal Editar Proyecto -->
    <div id="editProjectModal" style="display: none; position: fixed; inset: 0; background: rgba(15, 14, 13, 0.85); z-index: 10000; align-items: center; justify-content: center; backdrop-filter: blur(2px);">
      <div style="background: var(--surface); padding: 24px; border-radius: 8px; border: 1px solid var(--border); width: 400px; max-width: 90%; animation: slideIn 0.3s ease;">
        <h3 style="margin-bottom: 20px; font-weight: 500; font-size: 16px; color: var(--text);">Editar Proyecto</h3>
        <label style="display: block; font-size: 12px; color: var(--text-muted); margin-bottom: 6px;">Nombre</label>
        <input type="text" id="editProjNameInput" style="${sharedStyle} margin-bottom: 16px;" onfocus="this.style.borderColor='var(--amber-dim)'" onblur="this.style.borderColor='var(--border)'" />
        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 20px;">
          <div>
            <label style="display: block; font-size: 12px; color: var(--text-muted); margin-bottom: 6px;">Icono</label>
            <input type="text" id="editProjIconInput" maxlength="4" style="${sharedStyle} text-align: center; font-size: 20px;" onfocus="this.style.borderColor='var(--amber-dim)'" onblur="this.style.borderColor='var(--border)'" />
          </div>
          <div>
            <label style="display: block; font-size: 12px; color: var(--text-muted); margin-bottom: 6px;">Color</label>
            <input type="color" id="editProjColorInput" style="width: 100%; height: 46px; border: 1px solid var(--border); border-radius: var(--radius); cursor: pointer; background: var(--bg); padding: 4px;" />
          </div>
        </div>
        <div style="display: flex; justify-content: flex-end; gap: 10px;">
          <button id="editProjCancel" style="${sharedBtnCancel}" onmouseover="this.style.color='var(--text)'; this.style.borderColor='var(--amber-dim)';" onmouseout="this.style.color='var(--text-muted)'; this.style.borderColor='var(--border)';">Cancelar</button>
          <button id="editProjSave" style="${sharedBtnSave}">Guardar</button>
        </div>
      </div>
    </div>

    <!-- Modal Confirmación de Eliminación de Proyecto -->
    <div id="deleteProjectModal" style="display: none; position: fixed; inset: 0; background: rgba(15, 14, 13, 0.88); z-index: 10001; align-items: center; justify-content: center; backdrop-filter: blur(4px);">
      <div style="background: var(--surface); padding: 28px; border-radius: 8px; border: 1px solid #5a2e2e; width: 380px; max-width: 90%; animation: slideIn 0.25s ease;">
        <div style="display: flex; align-items: flex-start; gap: 14px; margin-bottom: 20px;">
          <div style="width: 36px; height: 36px; border-radius: 50%; background: rgba(209, 85, 85, 0.1); border: 1px solid #5a2e2e; display: flex; align-items: center; justify-content: center; flex-shrink: 0;">
            <svg width="16" height="16" viewBox="0 0 14 14" fill="none" stroke="#d15555" stroke-width="1.5" stroke-linecap="round"><path d="M1 3h12M4 3V1a1 1 0 011-1h4a1 1 0 011 1v2M2.5 3l1 10a1 1 0 001 1h5a1 1 0 001-1l1-10"/></svg>
          </div>
          <div>
            <h3 id="deleteProjectModalTitle" style="margin: 0 0 6px; font-weight: 500; font-size: 15px; color: var(--text);">Eliminar Proyecto</h3>
            <p id="deleteProjectModalMsg" style="margin: 0; font-size: 13px; color: var(--text-muted); line-height: 1.5;"></p>
          </div>
        </div>
        <div style="display: flex; justify-content: flex-end; gap: 10px;">
          <button id="deleteProjectCancel" style="${sharedBtnCancel}" onmouseover="this.style.color='var(--text)'; this.style.borderColor='var(--amber-dim)';" onmouseout="this.style.color='var(--text-muted)'; this.style.borderColor='var(--border)';">Cancelar</button>
          <button id="deleteProjectConfirm" style="padding: 8px 16px; background: #d15555; border: none; color: #fff; font-size: 13px; font-weight: 500; border-radius: var(--radius); cursor: pointer; transition: all 0.2s;" onmouseover="this.style.opacity='0.85'" onmouseout="this.style.opacity='1'">Eliminar</button>
        </div>
      </div>
    </div>
  `;
  document.body.insertAdjacentHTML('beforeend', modalHTML);
}

// Muestra un modal de confirmación de acción destructiva
function showConfirmModal(projectName, chatsCount, onConfirm) {
  const modal = document.getElementById('deleteProjectModal');
  const msgEl = document.getElementById('deleteProjectModalMsg');
  const cancelBtn = document.getElementById('deleteProjectCancel');
  const confirmBtn = document.getElementById('deleteProjectConfirm');
  
  const chatsText = chatsCount > 0
    ? `El proyecto <strong style="color: var(--text);">${projectName}</strong> tiene <strong style="color: var(--text);">${chatsCount}</strong> conversación${chatsCount !== 1 ? 'es' : ''}. Estas quedarán libres en <em>Recientes</em> y no se eliminarán.`
    : `El proyecto <strong style="color: var(--text);">${projectName}</strong> está vacío. Se eliminará sin afectar ninguna conversación.`;
  
  msgEl.innerHTML = chatsText;
  modal.style.display = 'flex';
  
  const cleanup = () => {
    modal.style.display = 'none';
    cancelBtn.onclick = null;
    confirmBtn.onclick = null;
  };
  
  cancelBtn.onclick = cleanup;
  confirmBtn.onclick = () => {
    cleanup();
    onConfirm();
  };
}

// ======================================
// GESTIÓN DE DATOS (EXPORT / IMPORT)
// ======================================

function exportAllData() {
  // Fuente única de verdad: mismo snapshot que se respalda en la nube,
  // para que el archivo manual nunca omita claves (modelos, contexto...).
  const payload = {
    version: 2,
    exported_at: new Date().toISOString(),
    data: getBackupSnapshotFromLocalStorage(),
  };

  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url  = URL.createObjectURL(blob);
  const date = new Date().toISOString().slice(0, 10);

  const a = document.createElement('a');
  a.href = url;
  a.download = `axiom-backup-${date}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function importAllData(event) {
  const file = event.target.files[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = async (e) => {
    let parsed;
    try {
      parsed = JSON.parse(e.target.result);
    } catch {
      await appAlert('El archivo seleccionado no es un JSON válido.', { tone: 'error' });
      event.target.value = '';
      return;
    }

    if (!parsed || typeof parsed.data !== 'object' || Array.isArray(parsed.data)) {
      await appAlert('El archivo no tiene el formato esperado de un respaldo de AXIOM.', { tone: 'error' });
      event.target.value = '';
      return;
    }

    const { data } = parsed;
    const mergedSnapshot = mergeBackupDataSnapshots(getBackupSnapshotFromLocalStorage(), data);
    const mergeCounts = countBackupCollections(mergedSnapshot);

    applyBackupSnapshotToLocalStorage(mergedSnapshot, parsed.modifiedAt || null);
    // Importar + fusionar genera un estado local nuevo que puede no existir aun en nube.
    markLocalDataModified();

    await appAlert(`Importación fusionada: ${mergeCounts.chats} conversaciones y ${mergeCounts.projects} proyectos disponibles.`, { tone: 'success' });

    event.target.value = '';
    location.reload();
  };

  reader.readAsText(file);
}

// ======================================
// VISOR DE IMÁGENES (LIGHTBOX)
// ======================================

function setupImageViewer() {
  if (document.getElementById('imageLightbox')) return;

  const viewerHTML = `
    <div id="imageLightbox" class="image-lightbox" style="display: none;" aria-hidden="true">
      <button id="imageLightboxClose" class="image-lightbox-close" type="button" aria-label="Cerrar imagen ampliada">×</button>
      <img id="imageLightboxImg" class="image-lightbox-img" src="" alt="Imagen ampliada" />
    </div>
  `;

  document.body.insertAdjacentHTML('beforeend', viewerHTML);

  const viewer = document.getElementById('imageLightbox');
  const closeBtn = document.getElementById('imageLightboxClose');
  const messages = document.getElementById('messages');

  if (messages) {
    messages.addEventListener('click', (event) => {
      const target = event.target;
      if (!(target instanceof HTMLImageElement)) return;
      if (!target.classList.contains('message-image-thumb')) return;
      openImageViewer(target.src);
    });
  }

  if (closeBtn) {
    closeBtn.addEventListener('click', closeImageViewer);
  }

  if (viewer) {
    viewer.addEventListener('click', (event) => {
      if (event.target === viewer) closeImageViewer();
    });
  }

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') closeImageViewer();
  });
}

function openImageViewer(src) {
  const viewer = document.getElementById('imageLightbox');
  const img = document.getElementById('imageLightboxImg');
  if (!viewer || !img) return;

  img.src = src;
  viewer.style.display = 'flex';
  viewer.setAttribute('aria-hidden', 'false');
  document.body.style.overflow = 'hidden';
}

function closeImageViewer() {
  const viewer = document.getElementById('imageLightbox');
  const img = document.getElementById('imageLightboxImg');
  if (!viewer || !img) return;

  viewer.style.display = 'none';
  viewer.setAttribute('aria-hidden', 'true');
  img.src = '';
  document.body.style.overflow = '';
}

// ======================================
// VISOR DE ARCHIVOS DE TEXTO/CÓDIGO
// ======================================

function getFileLang(filename) {
  const ext = filename.split('.').pop().toLowerCase();
  const map = {
    js: 'javascript', ts: 'typescript', jsx: 'javascript', tsx: 'typescript',
    py: 'python', html: 'html', css: 'css', json: 'json',
    md: 'markdown', txt: 'texto', csv: 'csv', xml: 'xml',
    sh: 'bash', yml: 'yaml', yaml: 'yaml', sql: 'sql',
    rb: 'ruby', java: 'java', php: 'php', rs: 'rust', go: 'go',
    c: 'c', cpp: 'c++'
  };
  return map[ext] || ext || 'texto';
}

function setupFileViewer() {
  if (document.getElementById('fileViewerModal')) return;

  const modalHTML = `
    <div id="fileViewerModal" class="file-viewer-overlay" style="display: none;" aria-hidden="true">
      <div class="file-viewer-modal">
        <div class="file-viewer-header">
          <div class="file-viewer-title">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0; color: var(--amber-dim)"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline></svg>
            <span id="fileViewerName" style="overflow: hidden; text-overflow: ellipsis; white-space: nowrap;"></span>
            <span id="fileViewerLang" class="file-viewer-lang"></span>
          </div>
          <button id="fileViewerClose" class="file-viewer-close" type="button" aria-label="Cerrar vista previa">&times;</button>
        </div>
        <div class="file-viewer-body">
          <pre id="fileViewerPre"><code id="fileViewerCode"></code></pre>
        </div>
      </div>
    </div>
  `;

  document.body.insertAdjacentHTML('beforeend', modalHTML);

  const overlay = document.getElementById('fileViewerModal');
  const closeBtn = document.getElementById('fileViewerClose');
  const messages = document.getElementById('messages');

  if (messages) {
    messages.addEventListener('click', (e) => {
      const pill = e.target.closest('.rag-file-pill');
      if (!pill) return;
      const name = decodeURIComponent(pill.getAttribute('data-name') || '');
      const content = decodeURIComponent(pill.getAttribute('data-content') || '');
      openFileViewer(name, content);
    });
  }

  closeBtn.addEventListener('click', closeFileViewer);
  overlay.addEventListener('click', (e) => { if (e.target === overlay) closeFileViewer(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeFileViewer(); });
}

function openFileViewer(name, content) {
  const overlay = document.getElementById('fileViewerModal');
  const nameEl = document.getElementById('fileViewerName');
  const langEl = document.getElementById('fileViewerLang');
  const codeEl = document.getElementById('fileViewerCode');
  if (!overlay || !nameEl || !langEl || !codeEl) return;

  nameEl.textContent = name;
  langEl.textContent = getFileLang(name).toUpperCase();
  codeEl.textContent = content;

  overlay.style.display = 'flex';
  overlay.setAttribute('aria-hidden', 'false');
  document.body.style.overflow = 'hidden';
}

function closeFileViewer() {
  const overlay = document.getElementById('fileViewerModal');
  if (!overlay || overlay.style.display === 'none') return;
  overlay.style.display = 'none';
  overlay.setAttribute('aria-hidden', 'true');
  document.body.style.overflow = '';
}

function setupSettingsModal() {
  if (document.getElementById('settingsModal')) return;

  const modalHTML = `
    <div id="settingsModal" class="settings-modal" style="display: none;" role="dialog" aria-modal="true" aria-labelledby="settingsModalTitle">
      <div class="settings-panel" id="settingsModalContent">
        <header class="settings-header">
          <div class="settings-heading">
            <h3 class="settings-title" id="settingsModalTitle">Ajustes del Sistema</h3>
            <p class="settings-subtitle">Selecciona el motor de procesamiento para las nuevas sesiones. Las sesiones históricas mantendrán inmutablemente su motor de creación.</p>
          </div>
          <button type="button" class="settings-close" id="settingsCloseBtn" aria-label="Cerrar ajustes" title="Cerrar (Esc)">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
          </button>
        </header>

        <div class="settings-body">
          <div class="settings-col">

            <section class="settings-section">
              <h4 class="settings-section-title">Apariencia</h4>
              <div class="settings-theme-row" id="settingsThemeOptions">
                <button class="theme-option" data-theme-val="auto">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0"><rect x="2" y="3" width="20" height="14" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/></svg>
                  Automático
                </button>
                <button class="theme-option" data-theme-val="dark">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>
                  Oscuro
                </button>
                <button class="theme-option" data-theme-val="light">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0"><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/></svg>
                  Claro
                </button>
              </div>
            </section>

            <section class="settings-section">
              <h4 class="settings-section-title">Motor de Inferencia Personalizado</h4>
              <div class="settings-model-grid" id="settingsModelOptions">
                <!-- Originamente vacío. El usuario agrega modelos aquí. -->
              </div>
            </section>

            <section class="settings-section">
              <h4 class="settings-section-title">Modelo OpenRouter Personalizado (ID)</h4>
              <input type="text" id="settingsCustomModelInput" class="settings-input settings-autocomplete-input" placeholder="ej: openai/gpt-4.1-mini" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" name="axiom-custom-model-id" data-lpignore="true" data-1p-ignore="true" data-bwignore="true" data-form-type="other" role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="settingsCustomModelList" aria-haspopup="listbox" />
              <p class="settings-hint">Escribe para ver sugerencias del catálogo de OpenRouter en vivo (listarlo no consume créditos). Haz clic en «Agregar» para incluir la IA seleccionada en tu motor de inferencia personalizado.</p>
              <div class="settings-btn-row">
                <button id="settingsCustomModelAddBtn" class="data-action-btn" style="color: var(--amber); border-color: var(--amber-dim);">Agregar</button>
                <button id="settingsCustomModelValidateBtn" class="data-action-btn">Validar ID</button>
                <button id="settingsCustomModelClearBtn" class="data-action-btn" style="color: #d15555; border-color: rgba(209, 85, 85, 0.35);">Limpiar</button>
              </div>
            </section>

            <section class="settings-section">
              <h4 class="settings-section-title">Contexto Extendido</h4>
              <textarea id="settingsExtendedContextInput" class="settings-input settings-textarea" rows="6" placeholder="Instrucciones permanentes, preferencias y datos que la IA debe recordar siempre. Ej: Responde siempre en español. Prefiero respuestas breves y directas. Trabajo en Roblox Studio..." spellcheck="false"></textarea>
              <p class="settings-hint">Texto permanente que se envía completo junto al contexto habitual en cada respuesta, sin recortes por la ventana de contexto. Máximo fijo: 4.000 caracteres.</p>
              <div class="settings-extended-row">
                <span class="settings-extended-counter" id="settingsExtendedContextCounter">0 / 4000</span>
              </div>
            </section>

          </div>

          <div class="settings-col">

            <section class="settings-card">
              <h4 class="settings-section-title">Acceso remoto</h4>
              <p class="settings-hint" style="margin-top: 0; margin-bottom: 10px;">Usa tu contraseña para habilitar el chat, la búsqueda web y el respaldo en GitHub.</p>
              <div class="settings-field">
                <input type="text" id="settingsCloudPasswordInput" class="settings-input is-secret" placeholder="Contraseña cloud" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" name="axiom-cloud-unlock-field" data-lpignore="true" data-1p-ignore="true" data-bwignore="true" data-form-type="other" />
                <div class="settings-field-actions">
                  <button type="button" class="settings-field-btn" id="settingsCloudPasswordToggle" aria-label="Mostrar contraseña" title="Mostrar u ocultar la contraseña">Mostrar</button>
                  <button type="button" class="settings-field-btn" id="settingsCloudPasswordCopy" aria-label="Copiar contraseña" title="Copiar la contraseña al portapapeles">Copiar</button>
                </div>
              </div>
              <div class="settings-btn-row">
                <button id="settingsCloudUnlockBtn" class="data-action-btn">Desbloquear acceso</button>
              </div>
              <div class="settings-btn-grid">
                <button id="settingsCloudBackupBtn" class="data-action-btn" disabled style="opacity: 0.45; cursor: not-allowed;">Respaldar en Nube</button>
                <button id="settingsCloudRestoreBtn" class="data-action-btn" disabled style="opacity: 0.45; cursor: not-allowed;">Restaurar desde Nube</button>
              </div>
              <p id="settingsCloudStatusText" class="settings-status">Acceso remoto bloqueado.</p>
            </section>

            <section class="settings-card">
              <h4 class="settings-section-title">Gestión de Datos</h4>
              <p class="settings-hint" style="margin-top: 0; margin-bottom: 10px;">Exporta toda la información de la plataforma (conversaciones, proyectos, configuración) a un archivo JSON. Al importar un archivo, AXIOM fusiona datos locales y externos para minimizar pérdidas.</p>
              <div class="settings-btn-grid">
                <button id="settingsExportBtn" class="data-action-btn">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
                  Exportar Datos
                </button>
                <button id="settingsImportBtn" class="data-action-btn">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10" transform="rotate(180 12 12)"/><line x1="12" y1="9" x2="12" y2="21"/></svg>
                  Importar Datos
                </button>
              </div>
              <input type="file" id="settingsImportFileInput" accept=".json" style="position: absolute; opacity: 0; pointer-events: none; width: 0; height: 0;" />
            </section>

            <section class="settings-card">
              <h4 class="settings-section-title">Estado Local</h4>
              <dl class="settings-stats" id="settingsLocalStats">
                <div><dt>Conversaciones</dt><dd data-stat="chats">—</dd></div>
                <div><dt>Proyectos</dt><dd data-stat="projects">—</dd></div>
                <div><dt>Mensajes</dt><dd data-stat="messages">—</dd></div>
                <div><dt>Almacenamiento</dt><dd data-stat="storage">—</dd></div>
              </dl>
            </section>

          </div>
        </div>

        <footer class="settings-footer">
          <span class="settings-footer-hint">Esc o «Descartar» para salir sin aplicar.</span>
          <div class="settings-footer-actions">
            <button id="setModalCancel" class="settings-btn-ghost">Descartar</button>
            <button id="setModalSave" class="settings-btn-primary">Aplicar Cambios</button>
          </div>
        </footer>
      </div>
    </div>
  `;

  document.body.insertAdjacentHTML('beforeend', modalHTML);
}

function openSettingsModal() {
  const modal = document.getElementById('settingsModal');
  const cancelBtn = document.getElementById('setModalCancel');
  const saveBtn = document.getElementById('setModalSave');
  const themeOptions = modal.querySelectorAll('.theme-option');
  const customModelInput = document.getElementById('settingsCustomModelInput');
  const customModelValidateBtn = document.getElementById('settingsCustomModelValidateBtn');
  const customModelClearBtn = document.getElementById('settingsCustomModelClearBtn');
  const extendedContextInput = document.getElementById('settingsExtendedContextInput');
  const extendedContextCounter = document.getElementById('settingsExtendedContextCounter');
  const cloudPasswordInput = document.getElementById('settingsCloudPasswordInput');
  const cloudPasswordToggleBtn = document.getElementById('settingsCloudPasswordToggle');
  const cloudPasswordCopyBtn = document.getElementById('settingsCloudPasswordCopy');
  const cloudUnlockBtn = document.getElementById('settingsCloudUnlockBtn');
  const cloudBackupBtn = document.getElementById('settingsCloudBackupBtn');
  const cloudRestoreBtn = document.getElementById('settingsCloudRestoreBtn');
  const cloudStatusText = document.getElementById('settingsCloudStatusText');
  const closeBtn = document.getElementById('settingsCloseBtn');

  const supportsTextSecurity = (() => {
    try {
      return typeof CSS !== 'undefined' && typeof CSS.supports === 'function'
        && (CSS.supports('-webkit-text-security', 'disc') || CSS.supports('text-security', 'disc'));
    } catch {
      return false;
    }
  })();

  if (customModelInput) customModelInput.value = localStorage.getItem(CUSTOM_MODEL_STORAGE_KEY) || '';

  // Contexto extendido: cargar texto, con contador en vivo (máximo fijo).
  const updateExtendedCounter = () => {
    if (!extendedContextCounter) return;
    const length = extendedContextInput ? extendedContextInput.value.length : 0;
    extendedContextCounter.textContent = `${length} / ${EXTENDED_CONTEXT_FIXED_MAX}`;
  };
  if (extendedContextInput) {
    extendedContextInput.value = localStorage.getItem(EXTENDED_CONTEXT_STORAGE_KEY) || '';
    extendedContextInput.maxLength = EXTENDED_CONTEXT_FIXED_MAX;
    extendedContextInput.oninput = updateExtendedCounter;
  }
  updateExtendedCounter();

  const localStatsEl = document.getElementById('settingsLocalStats');
  if (localStatsEl) {
    const chats = Array.isArray(chatHistory) ? chatHistory : [];
    const projectsCount = Array.isArray(projects) ? projects.length : 0;
    const messagesCount = chats.reduce(
      (total, chat) => total + (chat && Array.isArray(chat.messages) ? chat.messages.length : 0),
      0
    );

    // localStorage suele almacenar UTF-16: ~2 bytes por caracter.
    const storedBytes = BACKUP_STORAGE_KEYS.reduce((total, key) => {
      const value = localStorage.getItem(key);
      return value ? total + (key.length + value.length) * 2 : total;
    }, 0);
    const usedKB = storedBytes / 1024;
    const storageLabel = usedKB >= 1024
      ? `${(usedKB / 1024).toFixed(1)} MB`
      : `${Math.max(1, Math.round(usedKB))} KB`;

    const setStat = (name, value) => {
      const el = localStatsEl.querySelector(`[data-stat="${name}"]`);
      if (el) el.innerText = value;
    };

    setStat('chats', String(chats.length));
    setStat('projects', String(projectsCount));
    setStat('messages', String(messagesCount));
    setStat('storage', storageLabel);
  }

  let themeDraft = currentTheme;

  // Set UI selection based on state
  let selectedDraft = defaultGlobalModel;

  const getCustomModelDraft = () => customModelInput ? customModelInput.value.trim() : '';

  const validateCustomModelFormat = (customModelId) => {
    if (!customModelId) {
      return { valid: false, message: 'Debes escribir una ID de modelo para agregarla.' };
    }
    if (!customModelId.includes('/')) {
      return { valid: false, message: 'La ID parece invalida. Usa el formato proveedor/modelo (ejemplo: openai/gpt-4.1-mini).' };
    }
    return { valid: true };
  };

  const setCloudStatusText = (message, tone = 'muted') => {
    if (!cloudStatusText) return;
    cloudStatusText.innerText = message;
    if (tone === 'ok') {
      cloudStatusText.style.color = 'var(--text)';
    } else if (tone === 'warn') {
      cloudStatusText.style.color = '#d5a45d';
    } else if (tone === 'error') {
      cloudStatusText.style.color = '#d15555';
    } else {
      cloudStatusText.style.color = 'var(--text-muted)';
    }
  };

  const setCloudActionAvailability = (enabled) => {
    setCloudButtonEnabled(cloudBackupBtn, enabled);
    setCloudButtonEnabled(cloudRestoreBtn, enabled);
  };

  const refreshCloudStatus = async (silent = false) => {
    try {
      const status = await getCloudStatus();

      if (!status.authenticated) {
        setCloudActionAvailability(false);
        setCloudStatusText('Acceso remoto bloqueado.', 'muted');
        return status;
      }

      setCloudActionAvailability(true);

      if (status.hasBackup) {
        setCloudStatusText(`Nube desbloqueada. Último respaldo remoto: ${formatCloudTimestamp(status.modifiedAt)}.`, 'ok');
        if (status.modifiedAt) {
          localStorage.setItem(CLOUD_LAST_REMOTE_MODIFIED_AT_KEY, status.modifiedAt);
        }
      } else {
        setCloudStatusText('Nube desbloqueada. No hay respaldo remoto todavía.', 'warn');
      }

      return status;
    } catch (error) {
      setCloudActionAvailability(false);
      setCloudStatusText(`No se pudo consultar el estado cloud: ${error.message}`, 'error');
      if (!silent) {
        await appAlert(`No se pudo consultar el estado cloud: ${error.message}`, { tone: 'error' });
      }
      return null;
    }
  };

  const customModelAddBtn = document.getElementById('settingsCustomModelAddBtn');
  let userModels = [];
  try {
    userModels = JSON.parse(localStorage.getItem('axiom_user_models')) || [];
  } catch {
    userModels = [];
  }

  const saveUserModels = () => {
    localStorage.setItem('axiom_user_models', JSON.stringify(userModels));
    markLocalDataModified();
  };

  const getUserModelOptions = () => modal.querySelectorAll('.settings-option');

  const renderUserModelsList = () => {
    const container = document.getElementById('settingsModelOptions');
    if (!container) return;
    container.innerHTML = '';

    if (!userModels.length) {
      container.innerHTML = `
        <div style="padding: 16px; text-align: center; color: var(--text-muted); font-size: 12.5px; border: 1px dashed var(--border); border-radius: var(--radius); background: var(--surface);">
          No hay modelos agregados. Escribe o selecciona una ID en el buscador inferior y haz clic en «Agregar».
        </div>
      `;
      return;
    }

    userModels.forEach((modelId) => {
      const opt = document.createElement('div');
      opt.className = `settings-option ${selectedDraft === modelId ? 'selected' : ''}`;
      opt.setAttribute('data-model', modelId);

      const radio = document.createElement('div');
      radio.className = 'option-radio';

      const details = document.createElement('div');
      details.className = 'option-details';

      const nameEl = document.createElement('div');
      nameEl.className = 'option-name';
      nameEl.textContent = modelId;

      const descEl = document.createElement('div');
      descEl.className = 'option-desc';
      descEl.textContent = 'Motor de inferencia personalizado';

      details.append(nameEl, descEl);

      const deleteBtn = document.createElement('button');
      deleteBtn.type = 'button';
      deleteBtn.title = 'Eliminar modelo';
      deleteBtn.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>`;
      deleteBtn.style.cssText = 'background: transparent; border: none; color: var(--text-muted); cursor: pointer; padding: 6px; border-radius: 4px; display: flex; align-items: center; justify-content: center; transition: color 0.2s;';
      deleteBtn.onmouseover = () => deleteBtn.style.color = '#d15555';
      deleteBtn.onmouseout = () => deleteBtn.style.color = 'var(--text-muted)';
      deleteBtn.onclick = async (e) => {
        e.stopPropagation();
        const confirmed = await appConfirm(
          `¿Quitar el modelo "${modelId}" de tu motor de inferencia personalizado?`,
          { tone: 'warn', danger: true, title: 'Quitar modelo', confirmLabel: 'Quitar', cancelLabel: 'Cancelar' }
        );
        if (!confirmed) return;
        userModels = userModels.filter(m => m !== modelId);
        saveUserModels();
        if (selectedDraft === modelId) {
          selectedDraft = userModels.length > 0 ? userModels[0] : DEFAULT_MODEL_FALLBACK;
        }
        renderUserModelsList();
      };

      opt.append(radio, details, deleteBtn);
      opt.onclick = () => {
        getUserModelOptions().forEach(o => o.classList.remove('selected'));
        opt.classList.add('selected');
        selectedDraft = modelId;
      };

      container.appendChild(opt);
    });
  };

  renderUserModelsList();

  if (customModelAddBtn) {
    customModelAddBtn.onclick = async () => {
      const customModelId = getCustomModelDraft();
      const formatCheck = validateCustomModelFormat(customModelId);
      if (!formatCheck.valid) {
        await appAlert(formatCheck.message, { tone: 'warn' });
        return;
      }

      if (!userModels.includes(customModelId)) {
        userModels.push(customModelId);
        saveUserModels();
      }

      selectedDraft = customModelId;
      renderUserModelsList();
      if (customModelInput) customModelInput.value = '';

      await appAlert(`Modelo "${customModelId}" agregado a tu motor de inferencia personalizado.`, { tone: 'success' });
    };
  }

  if (customModelInput) {
    customModelInput.oninput = () => {
      openCustomModelSuggestions();
    };
  }

  // --- Autocompletado del modelo personalizado (catálogo de OpenRouter) ---
  const staleModelList = document.getElementById('settingsCustomModelList');
  if (staleModelList) staleModelList.remove();

  const customModelList = document.createElement('div');
  customModelList.className = 'settings-autocomplete-list';
  customModelList.id = 'settingsCustomModelList';
  customModelList.setAttribute('role', 'listbox');
  customModelList.setAttribute('aria-label', 'Modelos disponibles en OpenRouter');
  customModelList.hidden = true;
  document.body.appendChild(customModelList);

  let openRouterModels = null;
  let modelsLoadState = 'idle'; // idle | loading | ready | error
  let modelsLoadError = '';
  let modelListOpen = false;
  let modelListItems = [];
  let modelListActiveIndex = -1;

  const closeCustomModelSuggestions = () => {
    modelListOpen = false;
    modelListActiveIndex = -1;
    modelListItems = [];
    customModelList.hidden = true;
    if (customModelList.childElementCount) customModelList.innerHTML = '';
    if (customModelInput) {
      customModelInput.setAttribute('aria-expanded', 'false');
      customModelInput.removeAttribute('aria-activedescendant');
    }
  };

  // La lista vive fuera del panel (position: fixed) para que el scroll del
  // modal no la recorte. Se recoloca respecto al campo al abrir o redimensionar.
  const positionCustomModelList = () => {
    if (!customModelInput || customModelList.hidden) return;

    const rect = customModelInput.getBoundingClientRect();
    const width = Math.min(Math.max(rect.width, 280), window.innerWidth - 16);
    const spaceBelow = window.innerHeight - rect.bottom - 12;
    const spaceAbove = rect.top - 12;
    const openUp = spaceBelow < 200 && spaceAbove > spaceBelow;
    const maxHeight = Math.max(140, Math.min(320, openUp ? spaceAbove - 6 : spaceBelow - 6));

    customModelList.style.width = `${width}px`;
    customModelList.style.maxHeight = `${maxHeight}px`;
    customModelList.style.left = `${Math.min(Math.max(8, rect.left), window.innerWidth - width - 8)}px`;

    if (openUp) {
      customModelList.style.top = `${rect.top - 6}px`;
      customModelList.style.transform = 'translateY(-100%)';
    } else {
      customModelList.style.top = `${rect.bottom + 6}px`;
      customModelList.style.transform = 'none';
    }
  };

  const appendModelListNotice = (message, className, retry) => {
    const notice = document.createElement('div');
    notice.className = `settings-autocomplete-notice${className ? ` ${className}` : ''}`;

    const text = document.createElement('span');
    text.textContent = message;
    notice.appendChild(text);

    if (retry) {
      const retryBtn = document.createElement('button');
      retryBtn.type = 'button';
      retryBtn.className = 'settings-autocomplete-retry';
      retryBtn.textContent = 'Reintentar';
      retryBtn.onclick = retry;
      notice.appendChild(retryBtn);
    }

    customModelList.appendChild(notice);
  };

  const formatModelContext = (tokens) => {
    if (!tokens || tokens <= 0) return '';
    if (tokens >= 1000000) {
      const millions = tokens / 1000000;
      return `${millions % 1 === 0 ? millions : millions.toFixed(1)}M ctx`;
    }
    if (tokens >= 1000) return `${Math.round(tokens / 1000)}K ctx`;
    return `${tokens} ctx`;
  };

  const formatModelPrice = (promptPrice) => {
    if (promptPrice === null || promptPrice === undefined || !Number.isFinite(promptPrice)) return '';
    if (promptPrice <= 0) return 'GRATIS';
    const perMillion = promptPrice * 1000000;
    const digits = perMillion < 0.1 ? 3 : 2;
    return `$${perMillion.toFixed(digits).replace(/\.?0+$/, '')}/M`;
  };

  const selectCustomModel = (model) => {
    if (!customModelInput || !model) return;
    customModelInput.value = model.id;
    customModelInput.dispatchEvent(new Event('input', { bubbles: true }));
    closeCustomModelSuggestions();
    customModelInput.focus({ preventScroll: true });
  };

  const buildModelOption = (model, index) => {
    const item = document.createElement('button');
    item.type = 'button';
    item.className = 'settings-autocomplete-item';
    item.id = `settingsCustomModelOption-${index}`;
    item.setAttribute('role', 'option');
    item.setAttribute('aria-selected', 'false');

    const idEl = document.createElement('span');
    idEl.className = 'settings-autocomplete-id';
    idEl.textContent = model.id;

    const metaEl = document.createElement('span');
    metaEl.className = 'settings-autocomplete-meta';

    const contextLabel = formatModelContext(model.context);
    if (contextLabel) {
      const contextEl = document.createElement('span');
      contextEl.textContent = contextLabel;
      metaEl.appendChild(contextEl);
    }

    const priceLabel = formatModelPrice(model.prompt);
    if (priceLabel) {
      const priceEl = document.createElement('span');
      priceEl.textContent = priceLabel;
      if (priceLabel === 'GRATIS') priceEl.classList.add('is-free');
      metaEl.appendChild(priceEl);
    }

    const nameEl = document.createElement('span');
    nameEl.className = 'settings-autocomplete-name';
    nameEl.textContent = model.name;

    item.append(idEl, metaEl, nameEl);
    // Evita que el campo pierda el foco antes de procesar el clic.
    item.addEventListener('mousedown', (event) => event.preventDefault());
    item.onclick = () => selectCustomModel(model);

    return item;
  };

  const renderCustomModelSuggestions = () => {
    if (!customModelInput) return;

    customModelList.innerHTML = '';
    modelListItems = [];
    modelListActiveIndex = -1;
    customModelInput.removeAttribute('aria-activedescendant');

    if (modelsLoadState === 'loading' && !openRouterModels) {
      appendModelListNotice('Cargando catálogo de OpenRouter…', 'is-loading');
    } else if (modelsLoadState === 'error' && !openRouterModels) {
      appendModelListNotice(`No se pudo cargar el catálogo: ${modelsLoadError}`, 'is-error', () => ensureOpenRouterModels(true));
    } else if (openRouterModels) {
      const { items, total } = filterOpenRouterModels(openRouterModels, customModelInput.value, 60);
      modelListItems = items;

      if (!items.length) {
        appendModelListNotice(`Sin coincidencias para “${customModelInput.value.trim()}”.`, 'is-empty');
      } else {
        items.forEach((model, index) => {
          customModelList.appendChild(buildModelOption(model, index));
        });

        const footer = document.createElement('div');
        footer.className = 'settings-autocomplete-footer';
        if (total > items.length) {
          footer.textContent = `Mostrando ${items.length} de ${total} coincidencias · sigue escribiendo para afinar`;
        } else {
          footer.textContent = `${total} ${total === 1 ? 'modelo' : 'modelos'} · ${openRouterModels.length} en el catálogo`;
        }
        customModelList.appendChild(footer);
      }
    }

    const hasContent = customModelList.childElementCount > 0;
    customModelList.hidden = !hasContent;
    if (hasContent) positionCustomModelList();
    customModelInput.setAttribute('aria-expanded', String(hasContent && modelListOpen));
  };

  const setModelListActive = (index) => {
    if (!modelListItems.length) return;

    const total = modelListItems.length;
    modelListActiveIndex = ((index % total) + total) % total;

    Array.from(customModelList.querySelectorAll('.settings-autocomplete-item')).forEach((el, itemIndex) => {
      const isActive = itemIndex === modelListActiveIndex;
      el.classList.toggle('is-active', isActive);
      el.setAttribute('aria-selected', String(isActive));
      if (isActive) el.scrollIntoView({ block: 'nearest' });
    });

    const activeEl = customModelList.querySelector(`#settingsCustomModelOption-${modelListActiveIndex}`);
    if (activeEl) customModelInput.setAttribute('aria-activedescendant', activeEl.id);
  };

  const moveModelListActive = (delta) => {
    if (!modelListItems.length) return;
    const nextIndex = modelListActiveIndex < 0
      ? (delta > 0 ? 0 : modelListItems.length - 1)
      : modelListActiveIndex + delta;
    setModelListActive(nextIndex);
  };

  const applyOpenRouterModels = (models) => {
    if (!models || !models.length) return;
    openRouterModels = models;
    modelsLoadState = 'ready';
    modelsLoadError = '';
    if (modelListOpen) renderCustomModelSuggestions();
  };

  const ensureOpenRouterModels = (force = false) => {
    if (!force && !openRouterModels) {
      const cached = readOpenRouterModelsCache();
      if (cached) {
        openRouterModels = cached;
        modelsLoadState = 'ready';
        if (modelListOpen) renderCustomModelSuggestions();
        // Catálogo cacheado pero caducado: se refresca en segundo plano.
        if (isOpenRouterModelsCacheStale()) {
          fetchOpenRouterModels(true).then(applyOpenRouterModels).catch(() => {});
        }
        return;
      }
    }

    if (openRouterModels && !force) return;
    if (modelsLoadState === 'loading') return;

    modelsLoadState = 'loading';
    modelsLoadError = '';
    if (modelListOpen) renderCustomModelSuggestions();

    fetchOpenRouterModels(force)
      .then(applyOpenRouterModels)
      .catch((error) => {
        modelsLoadState = 'error';
        modelsLoadError = error && error.message ? error.message : 'Error desconocido';
        if (modelListOpen) renderCustomModelSuggestions();
      });
  };

  const openCustomModelSuggestions = () => {
    if (!customModelInput) return;
    modelListOpen = true;
    ensureOpenRouterModels();
    renderCustomModelSuggestions();
  };

  const handleSettingsPointerDown = (event) => {
    if (!modelListOpen) return;
    if (customModelList.contains(event.target)) return;
    if (customModelInput && customModelInput.contains(event.target)) return;
    closeCustomModelSuggestions();
  };

  const handleSettingsScroll = () => {
    // Al hacer scroll (o al desplazar el navegador el campo a la vista) la
    // lista se recoloca junto al campo en lugar de cerrarse.
    if (modelListOpen) positionCustomModelList();
  };

  if (customModelInput) {
    customModelInput.onfocus = () => openCustomModelSuggestions();
    customModelInput.onclick = () => {
      if (!modelListOpen) openCustomModelSuggestions();
    };
    customModelInput.onkeydown = (event) => {
      if (event.key === 'Escape') {
        if (modelListOpen) {
          event.preventDefault();
          event.stopPropagation();
          closeCustomModelSuggestions();
        }
        return;
      }

      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        if (!modelListOpen) {
          openCustomModelSuggestions();
          if (event.key === 'ArrowDown') setModelListActive(0);
          event.preventDefault();
          return;
        }
        event.preventDefault();
        moveModelListActive(event.key === 'ArrowDown' ? 1 : -1);
        return;
      }

      if (event.key === 'Enter') {
        if (modelListOpen && modelListActiveIndex >= 0 && modelListItems[modelListActiveIndex]) {
          event.preventDefault();
          event.stopPropagation();
          selectCustomModel(modelListItems[modelListActiveIndex]);
        }
        return;
      }

      if (event.key === 'Tab') {
        closeCustomModelSuggestions();
      }
    };
  }

  document.addEventListener('mousedown', handleSettingsPointerDown, true);
  window.addEventListener('resize', positionCustomModelList);
  // Captura cualquier scroll (incluido el del cuerpo del modal).
  window.addEventListener('scroll', handleSettingsScroll, true);
  

  
  themeOptions.forEach(opt => {
    opt.classList.remove('selected');
    if (opt.getAttribute('data-theme-val') === themeDraft) opt.classList.add('selected');
    opt.onclick = () => {
      themeOptions.forEach(o => o.classList.remove('selected'));
      opt.classList.add('selected');
      themeDraft = opt.getAttribute('data-theme-val');
      // Previsualiza el tema al instante: si el usuario descarta, closeModal()
      // restaura el tema guardado en currentTheme.
      applyTheme(themeDraft);
    };
  });

  modal.style.display = 'flex';

  const exportBtn = document.getElementById('settingsExportBtn');
  const importBtn = document.getElementById('settingsImportBtn');
  const importFileInput = document.getElementById('settingsImportFileInput');

  if (exportBtn) exportBtn.onclick = exportAllData;
  if (importBtn) importBtn.onclick = () => importFileInput.click();
  if (importFileInput) importFileInput.onchange = importAllData;

  let cloudPasswordHidden = true;

  const applyCloudPasswordVisibility = () => {
    if (!cloudPasswordInput) return;
    if (supportsTextSecurity) {
      // Enmascarado por CSS: sin type="password" el navegador no ofrece su
      // gestor de contraseñas encima del autocompletado de modelos.
      cloudPasswordInput.type = 'text';
      cloudPasswordInput.classList.toggle('is-secret', cloudPasswordHidden);
    } else {
      cloudPasswordInput.classList.remove('is-secret');
      cloudPasswordInput.type = cloudPasswordHidden ? 'password' : 'text';
    }
    if (cloudPasswordToggleBtn) {
      cloudPasswordToggleBtn.innerText = cloudPasswordHidden ? 'Mostrar' : 'Ocultar';
      cloudPasswordToggleBtn.classList.toggle('active', !cloudPasswordHidden);
      cloudPasswordToggleBtn.setAttribute('aria-label', cloudPasswordHidden ? 'Mostrar contraseña' : 'Ocultar contraseña');
    }
  };

  if (cloudPasswordInput) {
    cloudPasswordHidden = true;
    applyCloudPasswordVisibility();
    cloudPasswordInput.onkeydown = (event) => {
      if (event.key === 'Enter' && cloudUnlockBtn) {
        event.preventDefault();
        cloudUnlockBtn.click();
      }
    };
  }

  if (cloudPasswordToggleBtn) {
    cloudPasswordToggleBtn.onclick = () => {
      cloudPasswordHidden = !cloudPasswordHidden;
      applyCloudPasswordVisibility();
      if (cloudPasswordInput) cloudPasswordInput.focus({ preventScroll: true });
    };
  }

  if (cloudPasswordCopyBtn) {
    const copyLabel = cloudPasswordCopyBtn.innerText;
    cloudPasswordCopyBtn.onclick = async () => {
      const value = cloudPasswordInput ? cloudPasswordInput.value.trim() : '';
      if (!value) {
        cloudPasswordCopyBtn.innerText = 'Vacía';
        setTimeout(() => { cloudPasswordCopyBtn.innerText = copyLabel; }, 1200);
        return;
      }
      const copied = await copyTextToClipboard(value);
      cloudPasswordCopyBtn.innerText = copied ? 'Copiado' : 'Error';
      setTimeout(() => { cloudPasswordCopyBtn.innerText = copyLabel; }, 1200);
    };
  }

  if (cloudUnlockBtn) {
    cloudUnlockBtn.onclick = async () => {
      const password = cloudPasswordInput ? cloudPasswordInput.value.trim() : '';
      if (!password) {
        await appAlert('Ingresa la contraseña cloud para desbloquear el acceso remoto.', { tone: 'warn' });
        return;
      }

      const originalLabel = cloudUnlockBtn.innerText;
      setCloudButtonEnabled(cloudUnlockBtn, false);
      cloudUnlockBtn.innerText = 'Desbloqueando...';

      try {
        await unlockCloudSession(password);
        if (cloudPasswordInput) cloudPasswordInput.value = '';
        await refreshCloudStatus(true);
        await appAlert('Acceso remoto habilitado por 7 días en este navegador.', { tone: 'success' });
      } catch (error) {
        await appAlert(`No se pudo desbloquear el acceso cloud: ${error.message}`, { tone: 'error' });
      } finally {
        setCloudButtonEnabled(cloudUnlockBtn, true);
        cloudUnlockBtn.innerText = originalLabel;
      }
    };
  }

  if (cloudBackupBtn) {
    cloudBackupBtn.onclick = async () => {
      const originalLabel = cloudBackupBtn.innerText;
      setCloudButtonEnabled(cloudBackupBtn, false);
      cloudBackupBtn.innerText = 'Respaldando...';

      try {
        const result = await backupDataToCloud();
        await appAlert(`Respaldo cloud completado. Marca remota: ${formatCloudTimestamp(result.modifiedAt)}.`, { tone: 'success' });
      } catch (error) {
        await appAlert(`No se pudo completar el respaldo cloud: ${error.message}`, { tone: 'error' });
      } finally {
        cloudBackupBtn.innerText = originalLabel;
        await refreshCloudStatus(true);
      }
    };
  }

  if (cloudRestoreBtn) {
    cloudRestoreBtn.onclick = async () => {
      try {
        await restoreDataFromCloudAndReload({ skipConfirm: false });
      } catch (error) {
        await appAlert(`No se pudo restaurar el respaldo cloud: ${error.message}`, { tone: 'error' });
      }
    };
  }

  refreshCloudStatus(true);

  if (customModelValidateBtn) {
    customModelValidateBtn.onclick = async () => {
      const customModelId = getCustomModelDraft();
      const formatCheck = validateCustomModelFormat(customModelId);
      if (!formatCheck.valid) {
        await appAlert(formatCheck.message, { tone: 'warn' });
        return;
      }

      const originalLabel = customModelValidateBtn.innerText;
      customModelValidateBtn.disabled = true;
      customModelValidateBtn.style.opacity = '0.65';
      customModelValidateBtn.innerText = 'Validando...';

      try {
        // Reutiliza el catálogo ya cargado/cacheado por el autocompletado.
        const models = await fetchOpenRouterModels();
        const exists = models.some(model => model && typeof model.id === 'string' && model.id.toLowerCase() === customModelId.toLowerCase());

        if (exists) {
          await appAlert(`ID validada correctamente en OpenRouter:\n${customModelId}`, { tone: 'success' });
        } else {
          await appAlert(`No se encontró la ID "${customModelId}" en el catálogo de OpenRouter.`, { tone: 'warn' });
        }
      } catch (error) {
        console.error('No se pudo validar la ID de modelo en OpenRouter:', error);
        await appAlert(`No se pudo validar la ID con OpenRouter.\n\n${error.message}`, { tone: 'error' });
      } finally {
        customModelValidateBtn.disabled = false;
        customModelValidateBtn.style.opacity = '1';
        customModelValidateBtn.innerText = originalLabel;
      }
    };
  }
  
  if (customModelClearBtn) {
    customModelClearBtn.onclick = async () => {
      const customStoredId = localStorage.getItem(CUSTOM_MODEL_STORAGE_KEY) || '';
      localStorage.removeItem(CUSTOM_MODEL_STORAGE_KEY);
      if (customStoredId) {
        markLocalDataModified();
      }
      if (customModelInput) customModelInput.value = '';

      await appAlert('Campo de modelo personalizado limpio.', { tone: 'info' });
    };
  }
  
  const handleEscape = (event) => {
    if (event.key === 'Escape') closeModal();
  };

  const closeModal = () => {
    // Si el usuario previsualizó un tema y no guardó, se vuelve al tema real.
    applyTheme(currentTheme);
    modal.style.display = 'none';
    document.removeEventListener('keydown', handleEscape);
    modal.onclick = null;
    themeOptions.forEach(opt => opt.onclick = null);
    if (customModelInput) {
      customModelInput.oninput = null;
      customModelInput.onfocus = null;
      customModelInput.onclick = null;
      customModelInput.onkeydown = null;
    }
    closeCustomModelSuggestions();
    customModelList.remove();
    document.removeEventListener('mousedown', handleSettingsPointerDown, true);
    window.removeEventListener('resize', positionCustomModelList);
    window.removeEventListener('scroll', handleSettingsScroll, true);
    if (cloudPasswordInput) cloudPasswordInput.onkeydown = null;
    if (importFileInput) importFileInput.onchange = null;
    if (cloudUnlockBtn) cloudUnlockBtn.onclick = null;
    if (cloudBackupBtn) cloudBackupBtn.onclick = null;
    if (cloudRestoreBtn) cloudRestoreBtn.onclick = null;
    if (customModelValidateBtn) customModelValidateBtn.onclick = null;
    if (customModelClearBtn) customModelClearBtn.onclick = null;
    if (customModelAddBtn) customModelAddBtn.onclick = null;
    if (closeBtn) closeBtn.onclick = null;
    if (cloudPasswordToggleBtn) cloudPasswordToggleBtn.onclick = null;
    if (cloudPasswordCopyBtn) cloudPasswordCopyBtn.onclick = null;
  };

  document.addEventListener('keydown', handleEscape);
  modal.onclick = (event) => {
    if (event.target === modal) closeModal();
  };
  if (closeBtn) closeBtn.onclick = closeModal;

  cancelBtn.onclick = closeModal;
  
  saveBtn.onclick = async () => {
    const previousModel = defaultGlobalModel;
    const previousTheme = currentTheme;
    const previousExtendedContext = localStorage.getItem(EXTENDED_CONTEXT_STORAGE_KEY) || '';

    if (extendedContextInput) {
      localStorage.setItem(EXTENDED_CONTEXT_STORAGE_KEY, extendedContextInput.value.slice(0, EXTENDED_CONTEXT_FIXED_MAX));
    }

    defaultGlobalModel = selectedDraft || DEFAULT_MODEL_FALLBACK;
    localStorage.setItem('axiom_model', defaultGlobalModel);

    currentTheme = themeDraft;
    try {
      localStorage.setItem('axiom_theme', currentTheme);
    } catch (error) {
      console.warn('No se pudo guardar el tema en localStorage:', error);
    }
    applyTheme(currentTheme);

    const hasLocalChanges = previousModel !== defaultGlobalModel
      || previousTheme !== currentTheme
      || previousExtendedContext !== (localStorage.getItem(EXTENDED_CONTEXT_STORAGE_KEY) || '');
    if (hasLocalChanges) {
      markLocalDataModified();
    }
    
    // Si estamos en la pantalla vacía de bienvenida (Fantasma), 
    // actualizar el badge inmediatamente para el inminente chat.
    if (!currentChatId) {
      updateTopbarModel(defaultGlobalModel);
      refreshReasoningSupportForActiveModel();
    }
    
    closeModal();
  };
}

// ======================================
// RENDERIZADO VISUAL
// ======================================

// Track del proyecto actualmente visto (null = vista normal)
let currentProjectViewId = null;

// Helper para construir un history-item DOM (reutilizable)
function buildHistoryItem(chat, inProject = false) {
  const dateObj = new Date(chat.date);
  const dateStr = dateObj.toLocaleDateString('es-ES', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  
  const div = document.createElement('div');
  div.className = `history-item ${chat.id === currentChatId ? 'active' : ''}`;
  div.onclick = () => loadChat(chat.id);
  
  const archiveBtn = !inProject ? `
    <button class="action-btn archive-btn-trigger" style="padding: 2px;" title="Archivar">
      <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="21 8 21 21 3 21 3 8"></polyline><rect x="1" y="3" width="22" height="5"></rect><line x1="10" y1="12" x2="14" y2="12"></line></svg>
    </button>` : '';

  div.innerHTML = `
    <div style="display: flex; justify-content: space-between; align-items: center; width: 100%; min-width: 0;">
      <div class="history-title-wrapper" style="flex: 1; margin-right: 8px; overflow: hidden; white-space: nowrap; mask-image: linear-gradient(to right, black 85%, transparent 100%); -webkit-mask-image: linear-gradient(to right, black 85%, transparent 100%);">
        <div class="history-title" style="display: inline-block;">${chat.title}</div>
      </div>
      <div style="display: flex; gap: 4px; opacity: 0; pointer-events: none; shrink: 0;" class="hover-actions">
        <button class="action-btn edit-btn-trigger" style="padding: 2px;" title="Editar">
          <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"></path><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"></path></svg>
        </button>
        ${archiveBtn}
        <button class="action-btn delete-btn-trigger" style="padding: 2px;" title="Eliminar">
          <svg width="10" height="10" viewBox="0 0 14 14" fill="none" stroke="currentColor"><path d="M1 3h12M4 3V1a1 1 0 011-1h4a1 1 0 011 1v2M2.5 3l1 10a1 1 0 001 1h5a1 1 0 001-1l1-10" stroke-width="1.5" stroke-linecap="round"/></svg>
        </button>
      </div>
    </div>
    <div class="history-meta">${dateStr}</div>
  `;
  
  div.onmouseenter = () => { 
    const a = div.querySelector('.hover-actions'); 
    if(a) { a.style.opacity = '1'; a.style.pointerEvents = 'auto'; }
    const titleWrapper = div.querySelector('.history-title-wrapper');
    const titleText = div.querySelector('.history-title');
    if (titleWrapper && titleText && titleText.scrollWidth > titleWrapper.clientWidth) {
      const over = titleText.scrollWidth - titleWrapper.clientWidth + 15;
      titleText.style.transition = `transform ${over * 20}ms linear 0.2s`;
      titleText.style.transform = `translateX(-${over}px)`;
    }
  };
  
  div.onmouseleave = () => { 
    const a = div.querySelector('.hover-actions'); 
    if(a) { a.style.opacity = '0'; a.style.pointerEvents = 'none'; }
    const titleText = div.querySelector('.history-title');
    if (titleText) {
      titleText.style.transition = 'transform 0.4s cubic-bezier(0.2, 0.8, 0.2, 1)';
      titleText.style.transform = 'translateX(0)';
    }
  };
  
  const editBtn = div.querySelector('.edit-btn-trigger');
  if (editBtn) editBtn.addEventListener('click', (e) => { e.stopPropagation(); editChat(chat.id); });
  
  const archBtn = div.querySelector('.archive-btn-trigger');
  if (archBtn) archBtn.addEventListener('click', (e) => { e.stopPropagation(); archiveChat(chat.id); });
  
  const deleteBtn = div.querySelector('.delete-btn-trigger');
  if (deleteBtn) deleteBtn.addEventListener('click', (e) => { e.stopPropagation(); deleteChat(chat.id); });
  
  return div;
}

function renderHistoryList() {
  const container = document.getElementById('historyList');
  if (!container) return;
  
  container.innerHTML = '';

  // Proyecto de la conversación abierta (si pertenece a alguno): su tarjeta
  // debe quedar resaltada igual que cuando estás dentro de la vista del proyecto.
  const activeChat = currentChatId ? chatHistory.find(c => c.id === currentChatId) : null;
  const activeChatProjectId = activeChat && activeChat.projectId ? activeChat.projectId : null;
  
  // 1. Sección de Proyectos — tarjetas compactas clickables
  if (projects.length > 0) {
    const projLabel = document.createElement('div');
    projLabel.className = 'history-label';
    projLabel.textContent = 'Proyectos';
    container.appendChild(projLabel);

    const projGrid = document.createElement('div');
    projGrid.className = 'project-cards-grid';
    
    projects.forEach(project => {
      const chatsInProject = chatHistory.filter(c => c.projectId === project.id);
      const isActive = currentProjectViewId === project.id || activeChatProjectId === project.id;
      
      const card = document.createElement('div');
      card.className = `project-card ${isActive ? 'active' : ''}`;
      card.style.setProperty('--project-color', project.color);
      card.innerHTML = `
        <div class="project-card-icon" style="background: ${project.color}18; border-color: ${project.color}44;">${project.icon || '📁'}</div>
        <div class="project-card-info">
          <div class="project-card-name">${project.name}</div>
          <div class="project-card-meta">${chatsInProject.length} conversación${chatsInProject.length !== 1 ? 'es' : ''}</div>
        </div>
        <div class="project-card-actions">
          <button class="action-btn proj-edit-btn" title="Editar proyecto">
            <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 20h9"></path><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"></path></svg>
          </button>
          <button class="action-btn proj-delete-btn" title="Eliminar proyecto">
            <svg width="10" height="10" viewBox="0 0 14 14" fill="none" stroke="currentColor"><path d="M1 3h12M4 3V1a1 1 0 011-1h4a1 1 0 011 1v2M2.5 3l1 10a1 1 0 001 1h5a1 1 0 001-1l1-10" stroke-width="1.5" stroke-linecap="round"/></svg>
          </button>
        </div>
      `;
      
      // Clic principal = abrir vista del proyecto
      card.addEventListener('click', () => renderProjectView(project.id));
      
      card.querySelector('.proj-edit-btn').addEventListener('click', (e) => {
        e.stopPropagation();
        openEditProjectModal(project.id);
      });
      
      card.querySelector('.proj-delete-btn').addEventListener('click', (e) => {
        e.stopPropagation();
        const chatsInProject = chatHistory.filter(c => c.projectId === project.id).length;
        showConfirmModal(project.name, chatsInProject, () => {
          deleteProject(project.id);
          if (currentProjectViewId === project.id) {
            currentProjectViewId = null;
            renderEmptyState(false);
          }
        });
      });
      
      projGrid.appendChild(card);
    });
    
    container.appendChild(projGrid);

    // Separador
    const sep = document.createElement('div');
    sep.className = 'history-label';
    sep.style.paddingTop = '12px';
    sep.textContent = 'Recientes';
    container.appendChild(sep);
  }
  
  // 2. Chats sin proyecto (solitarios, no archivados)
  const soloChats = chatHistory.filter(c => !c.isArchived && !c.projectId);
  soloChats.forEach(chat => {
    container.appendChild(buildHistoryItem(chat, false));
  });
}

// Vista principal del proyecto (área de chat)
function renderProjectView(projectId) {
  closeMobileMenu();
  currentProjectViewId = projectId;
  currentChatId = null;
  currentMessages = [];
  pendingProjectId = null; // entrar en un proyecto descarta el pendiente anterior
  
  toggleExportButton(false);
  
  const inputEl = document.querySelector('chat-input');
  if (inputEl) inputEl.style.display = 'none';
  
  const messagesContainer = document.getElementById('messages');
  if (!messagesContainer) return;
  
  const project = projects.find(p => p.id === projectId);
  if (!project) return;
  
  const projectChats = chatHistory.filter(c => c.projectId === projectId);
  
  // Construir HTML de tarjetas de chats
  let cardsHTML = '';
  if (projectChats.length === 0) {
    cardsHTML = `
      <div style="grid-column: 1/-1; display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 48px 0; gap: 16px;">
        <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="var(--border)" stroke-width="1"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path></svg>
        <p style="color: var(--text-dim); font-size: 13px; text-align: center; max-width: 260px; line-height: 1.6;">
          Ninguna conversación asignada a este proyecto todavía.<br>
          Edita cualquier chat y asígnalo desde el menú de ajustes.
        </p>
      </div>`;
  } else {
    cardsHTML = projectChats.map(c => {
      const d = new Date(c.date).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' });
      const lastMsg = c.messages.length > 0 ? c.messages[c.messages.length - 1].content.slice(0, 90) : 'Sin mensajes aún.';
      return `
        <div class="project-chat-card" data-id="${c.id}">
          <div class="project-chat-card-header">
            <div class="project-chat-card-title-wrap">
              <div class="project-chat-card-title">${c.title}</div>
            </div>
            <div style="display: flex; align-items: center; gap: 6px; flex-shrink: 0;">
              <span class="card-date">${d}</span>
              <button class="action-btn proj-chat-delete-btn" title="Eliminar conversación" style="padding: 3px; color: #d15555; opacity: 0; transition: opacity 0.15s;">
                <svg width="11" height="11" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"><path d="M1 3h12M4 3V1a1 1 0 011-1h4a1 1 0 011 1v2M2.5 3l1 10a1 1 0 001 1h5a1 1 0 001-1l1-10"/></svg>
              </button>
            </div>
          </div>
          <p class="project-chat-card-preview">${lastMsg}${lastMsg.length >= 90 ? '…' : ''}</p>
          <div class="project-chat-card-footer">
            <span>${c.messages.length} mensaje${c.messages.length !== 1 ? 's' : ''}</span>
            <button class="card-btn proj-chat-open-btn" style="color: var(--amber);">Abrir →</button>
          </div>
        </div>`;
    }).join('');
  }

  messagesContainer.innerHTML = `
    <div class="project-view-container" style="animation: msgIn 0.3s ease both;">
      <div class="project-view-header" style="border-bottom-color: ${project.color}44;">
        <div class="project-view-title-row">
          <span class="project-view-icon" style="background: ${project.color}18; border-color: ${project.color}44;">${project.icon || '📁'}</span>
          <div>
            <h2 class="project-view-name">${project.name}</h2>
            <p class="project-view-sub">${projectChats.length} conversación${projectChats.length !== 1 ? 'es' : ''} en este proyecto</p>
          </div>
        </div>
        <div style="display: flex; gap: 10px;">
          <button class="card-btn proj-view-edit-btn" style="border-color: ${project.color}44; color: ${project.color};">✏️ Editar proyecto</button>
          <button class="card-btn proj-view-new-chat-btn" style="border-color: ${project.color}44; color: ${project.color};">+ Nueva conversación</button>
        </div>
      </div>
      <div class="project-chat-grid">
        ${cardsHTML}
      </div>
    </div>
  `;
  
  // Listeners de tarjetas de chat
  messagesContainer.querySelectorAll('.project-chat-card').forEach(card => {
    const id = card.getAttribute('data-id');
    const deleteBtn = card.querySelector('.proj-chat-delete-btn');
    const openBtn = card.querySelector('.proj-chat-open-btn');
    
    // Mostrar/ocultar botón de borrado en hover
    card.addEventListener('mouseenter', () => { if (deleteBtn) deleteBtn.style.opacity = '1'; });
    card.addEventListener('mouseleave', () => { if (deleteBtn) deleteBtn.style.opacity = '0'; });
    
    card.addEventListener('click', (e) => {
      if (!e.target.closest('button')) loadChat(id);
    });
    if (openBtn) openBtn.addEventListener('click', (e) => { e.stopPropagation(); loadChat(id); });
    if (deleteBtn) {
      deleteBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        deleteChat(id);
        renderProjectView(projectId); // refrescar la vista del proyecto
      });
    }
  });
  
  // Botón editar proyecto
  const editBtn = messagesContainer.querySelector('.proj-view-edit-btn');
  if (editBtn) editBtn.addEventListener('click', () => openEditProjectModal(projectId));

  // Botón nueva conversación dentro del proyecto
  const newChatBtn = messagesContainer.querySelector('.proj-view-new-chat-btn');
  if (newChatBtn) {
    newChatBtn.addEventListener('click', () => {
      // Crear nuevo chat conservando el contexto de este proyecto
      createNewChat({ projectId });
    });
  }
  
  renderHistoryList(); // Actualiza el sidebar para marcar el proyecto activo
}


function renderCurrentChat(isArchived = false) {
  const messagesContainer = document.getElementById('messages');
  if (!messagesContainer) return;
  
  messagesContainer.innerHTML = '';
  
  // Agregar Título en la Cabecera de los Mensajes
  const chat = chatHistory.find(c => c.id === currentChatId);
  if (chat) {
    const titleHeader = document.createElement('div');
    titleHeader.className = 'chat-internal-title';
    titleHeader.id = 'chatInternalTitle';
    titleHeader.innerText = chat.title;
    messagesContainer.appendChild(titleHeader);
  }
  
  currentMessages.forEach((msg, index) => {
    appendMessageToDOM(msg, index, isArchived);
  });

  updateTopbarUsage();
  scrollToBottom();
}

function appendMessageToDOM(msg, index, isArchived = false) {
  const messagesContainer = document.getElementById('messages');
  if (!messagesContainer) return;
  
  const el = document.createElement('chat-message');
  el.setAttribute('role', msg.role === 'user' ? 'user' : 'ai');
  el.setAttribute('name', msg.role === 'user' ? 'Luis' : 'Axiom');
  
  if (isArchived) {
    el.setAttribute('archived', 'true'); // Manda a mutar los botones del Web Component localmente
  }
  
  // Procesamiento del payload
  if (msg.role === 'ai') {
    const escapeHtml = (val) => String(val || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const reasoningHtml = msg.reasoning
      ? `<details class="reasoning-details"><summary><span>Razonamiento</span><svg class="reasoning-chevron" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg></summary><pre>${escapeHtml(msg.reasoning)}</pre></details>`
      : '';

    // Aviso del sistema: herramientas ejecutadas para generar esta respuesta
    const toolCallsHtml = Array.isArray(msg.toolCalls) && msg.toolCalls.length
      ? msg.toolCalls.map((tool) => {
          const toolName = escapeHtml(tool && tool.name ? tool.name : 'herramienta');
          const toolResult = escapeHtml(tool && tool.result ? tool.result : '');
          return `<div class="tool-execution-chip" title="Herramienta ejecutada por Axiom para generar esta respuesta"><svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg><span>Herramienta ejecutada: ${toolName}${toolResult ? ` → ${toolResult}` : ''}</span></div>`;
        }).join('')
      : '';

    // Tarjeta de escenario invocado por la IA (interactiva: clic en una opción)
    let scenarioCardHtml = '';
    if (msg.invokedScenario) {
      const s = msg.invokedScenario;
      const palette = ['#6b9fd4', '#6bc47a', '#d39f6b', '#b88ae6', '#e67d9d', '#7dcfc9'];
      const options = Array.isArray(s.options) && s.options.length > 0
        ? s.options
        : [s.optionA, s.optionB].filter(Boolean);
      const chosenLabel = msg.invokedScenarioChoice || '';

      scenarioCardHtml = `<div class="scenario-card scenario-card-ai">`
        + `<div class="scenario-card-header"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg> Escenario · invocado por Axiom</div>`
        + `<div class="scenario-card-body">${escapeHtml(s.scenario || msg.content).replace(/\n/g, '<br>')}</div>`
        + `<div class="scenario-card-options">`;
      options.forEach((opt, idx) => {
        const label = getScenarioOptionLabel(idx);
        const accent = palette[idx % palette.length];
        const isChosen = chosenLabel === label;
        scenarioCardHtml += `<button type="button" class="scenario-card-opt scenario-choice-btn${idx === 0 ? ' scenario-card-opt-a' : idx === 1 ? ' scenario-card-opt-b' : ''}${isChosen ? ' is-selected' : ''}" style="--opt-accent:${accent}" data-choice-label="${label}" data-choice-text="${encodeURIComponent(opt)}" data-choice-scenario="${encodeURIComponent(s.scenario || '')}"${chosenLabel ? ' disabled' : ''}>`
          + `<div class="scenario-card-opt-label">OPCION ${label}</div>`
          + `<div class="scenario-card-opt-text">${escapeHtml(opt)}</div>`
          + `</button>`;
      });
      scenarioCardHtml += `</div>`
        + `<div class="scenario-card-hint">${chosenLabel ? `Elección registrada: Opcion ${chosenLabel}` : 'Haz clic en una opción para que Axiom la analice'}</div>`
        + `</div>`;
    }

    el.innerHTML = reasoningHtml + toolCallsHtml + renderLocalMarkdown(msg.content) + scenarioCardHtml;
  } else {
    const getScenarioOptionLabel = (idx) => {
      let value = idx;
      let label = '';
      do {
        label = String.fromCharCode(65 + (value % 26)) + label;
        value = Math.floor(value / 26) - 1;
      } while (value >= 0);
      return label;
    };

    const escapeSafe = (val) => (val || '').toString().replace(/</g, '&lt;').replace(/>/g, '&gt;');

    // Renderizar tarjeta de escenario si aplica
    let html = '';
    if (msg.scenarioTool) {
      const s = msg.scenarioTool;
      const escScenario = escapeSafe(s.scenario || msg.content).replace(/\n/g, '<br>');
      const options = Array.isArray(s.options) && s.options.length > 0
        ? s.options
        : [s.optionA, s.optionB].filter(Boolean);
      const palette = ['#6b9fd4', '#6bc47a', '#d39f6b', '#b88ae6', '#e67d9d', '#7dcfc9'];

      html = `<div class="scenario-card">`
        + `<div class="scenario-card-header"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg> ESCENARIO</div>`
        + `<div class="scenario-card-body">${escScenario}</div>`
        + `<div class="scenario-card-options">`;

      options.forEach((opt, idx) => {
        const label = getScenarioOptionLabel(idx);
        const accent = palette[idx % palette.length];
        html += `<div class="scenario-card-opt" style="--opt-accent:${accent}">`
          + `<div class="scenario-card-opt-label">OPCION ${label}</div>`
          + `<div class="scenario-card-opt-text">${escapeSafe(opt)}</div>`
          + `</div>`;
      });

      html += `</div></div>`;
    } else {
      // Escapar el mensaje del usuario y renderizar saltos de línea de forma segura
      html = `<p>${msg.content.replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br>')}</p>`;
    }
    
    // Anexar visualizadores de imágenes blindados en Base64
    if (msg.images && msg.images.length > 0) {
       html += `<div style="margin-top: 12px; display: flex; gap: 10px; flex-wrap: wrap;">`;
       msg.images.forEach(img => {
         html += `<img src="${img}" class="message-image-thumb" alt="Imagen adjunta" loading="lazy">`;
       });
       html += `</div>`;
    }
    
    // Anexar pills clicables para archivos de texto/código (nuevo formato)
    if (msg.ragFiles && msg.ragFiles.length > 0) {
      html += `<div style="margin-top: 12px; display: flex; flex-wrap: wrap; gap: 8px;">`;
      msg.ragFiles.forEach(f => {
        const ext = f.name.split('.').pop().toLowerCase();
        const safeContent = encodeURIComponent(f.content);
        const safeName = encodeURIComponent(f.name);
        const displayName = f.name.replace(/</g, '&lt;').replace(/>/g, '&gt;');
        html += `<button class="rag-file-pill" type="button" data-name="${safeName}" data-content="${safeContent}">`
          + `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline></svg>`
          + `<span>${displayName}</span><span class="rag-file-ext">.${ext}</span>`
          + `</button>`;
      });
      html += `</div>`;
    } else if (msg.ragFilesCount) {
      // Fallback para mensajes anteriores sin metadatos individuales
      html += `<div style="margin-top: 12px; padding: 10px 14px; background: rgba(204, 164, 87, 0.08); border-left: 3px solid var(--amber); border-radius: 4px; font-size: 12px; color: var(--amber-dim); display: inline-flex; align-items: center; gap: 8px;"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline></svg>${msg.ragFilesCount} Archivo(s) de texto extraídos y sincronizados al contexto global.</div>`;
    }
    
    el.innerHTML = html;
  }
  
  el.setAttribute('data-index', index.toString());
  // Codificar el contenido puro del usuario (sin los archivos RAG) para que el modo de edición lo rescate limpio
  el.setAttribute('data-raw', encodeURIComponent(msg.content));
  // Uso individual de la respuesta (tokens/coste) para el chip por mensaje
  if (msg.usage) {
    el.setAttribute('data-usage', encodeURIComponent(JSON.stringify(msg.usage)));
  }
  
  // Si existe el typing, insertarlo antes de él. Si no, al final.
  const typing = document.getElementById('active-typing');
  if (typing) {
    messagesContainer.insertBefore(el, typing);
  } else {
    messagesContainer.appendChild(el);
  }

  // Escenario invocado por la IA: botones de opción interactivos.
  if (msg.invokedScenario) {
    el.querySelectorAll('.scenario-choice-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (isGenerating) return;
        const card = btn.closest('.scenario-card');
        const label = btn.getAttribute('data-choice-label') || '';
        const choiceText = decodeURIComponent(btn.getAttribute('data-choice-text') || '');
        const scenarioText = decodeURIComponent(btn.getAttribute('data-choice-scenario') || '');

        msg.invokedScenarioChoice = label;
        updateCurrentChat();

        if (card) {
          card.classList.add('is-chosen');
          card.querySelectorAll('.scenario-choice-btn').forEach((b) => {
            b.disabled = true;
            b.classList.toggle('is-selected', b === btn);
          });
          const hint = card.querySelector('.scenario-card-hint');
          if (hint) hint.textContent = `Elección registrada: Opcion ${label}`;
        }

        const inputEl = document.getElementById('chatInput');
        if (inputEl) {
          inputEl.value = `Elijo la Opcion ${label} del escenario "${scenarioText}": ${choiceText}. Analiza mi elección con argumentos concretos.`;
        }
        sendMessage();
      });
    });
  }

  scrollToBottom();
}

function scrollToBottom() {
  const msgs = document.getElementById('messages');
  if (msgs) msgs.scrollTop = msgs.scrollHeight;
}

function exportFullChat() {
  if (!currentMessages || currentMessages.length === 0) return;
  
  const formattedText = currentMessages.map(m => {
    const actor = m.role === 'user' ? 'Luis' : 'Axiom';
    let body = m.content || '';

    const getScenarioOptionLabel = (idx) => {
      let value = idx;
      let label = '';
      do {
        label = String.fromCharCode(65 + (value % 26)) + label;
        value = Math.floor(value / 26) - 1;
      } while (value >= 0);
      return label;
    };

    // Si el mensaje viene del modo Escenarios, exportar el bloque completo
    if (m.role === 'user' && m.scenarioTool) {
      const s = m.scenarioTool;
      const options = Array.isArray(s.options) && s.options.length > 0
        ? s.options
        : [s.optionA, s.optionB].filter(Boolean);
      body = [
        'ESCENARIO',
        s.scenario || ''
      ].concat(options.map((opt, idx) => `Opcion ${getScenarioOptionLabel(idx)}: ${opt}`)).join('\n');
    }

    const timestampLabel = formatMessageTimestamp(m.timestamp);
    return `${actor}${timestampLabel ? ` · ${timestampLabel}` : ''}\n${body}`;
  }).join('\n\n');

  // Copiado robusto: intenta Clipboard API sin tocar la selección del usuario.
  const copyWithFallback = async (text) => {
    if (navigator.clipboard && window.isSecureContext) {
      try {
        await navigator.clipboard.writeText(text);
        return;
      } catch (clipboardErr) {
        // Si la API moderna falla (permisos/política), degradar al fallback clásico.
      }
    }

    const previousActive = document.activeElement;
    const previousSelection = window.getSelection ? window.getSelection() : null;
    const previousRanges = [];
    if (previousSelection && previousSelection.rangeCount) {
      for (let i = 0; i < previousSelection.rangeCount; i++) {
        previousRanges.push(previousSelection.getRangeAt(i).cloneRange());
      }
    }

    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.top = '-9999px';
    textarea.style.left = '-9999px';
    textarea.style.opacity = '0';

    try {
      document.body.appendChild(textarea);
      textarea.focus();
      textarea.select();
      document.execCommand('copy');
    } finally {
      if (textarea.parentNode) textarea.parentNode.removeChild(textarea);

      if (previousSelection) {
        previousSelection.removeAllRanges();
        previousRanges.forEach(r => previousSelection.addRange(r));
      }

      if (previousActive && typeof previousActive.focus === 'function') {
        previousActive.focus();
      }
    }
  };

  copyWithFallback(formattedText)
    .then(() => {
      // Feedback visual pequeño en el botón
      const btn = document.querySelector('chat-topbar .export-chat-btn');
      if (btn) {
        const originalHtml = btn.innerHTML;
        btn.innerHTML = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#cca457" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path><polyline points="22 4 12 14.01 9 11.01"></polyline></svg>`;
        setTimeout(() => btn.innerHTML = originalHtml, 2000);
      }
    })
    .catch((err) => {
      console.error('Error al exportar: ', err);
    });
}

// ======================================
// INTERACCIÓN DE CHAT E IA (OPENROUTER)
// ======================================
function handleKey(e) {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    sendMessage();
  }
}

function autoResize(el) {
  el.style.height = 'auto';
  el.style.height = Math.min(el.scrollHeight, 160) + 'px';
}

async function sendMessage() {
  if (isGenerating) return;

  const inputEl = document.querySelector('chat-input');
  const input = document.getElementById('chatInput');
  if (!input || input.disabled) return;
  let text = input.value.trim();
  const files = inputEl ? inputEl.getFiles() : [];
  const toolData = inputEl ? inputEl.getToolData() : null;

  // Validar herramienta Escenarios
  if (toolData && toolData.tool === 'escenarios' && !toolData.valid) {
    await appAlert(toolData.reason || 'Debes completar escenario y todas las opciones.', { tone: 'warn' });
    return;
  }

  if (!text && files.length === 0 && !toolData) return;

  const chatId = currentChatId;
  input.disabled = true;
  if (!await ensureChatAccess() || currentChatId !== chatId || !input.isConnected || isGenerating) {
    input.disabled = false;
    return;
  }

  // Lógica Autocontrol Multimodal (Opción C)
  let attachmentsText = '';
  let imageAttachments = [];
  let textFiles = []; // metadatos individuales de archivos de texto/código para vista previa
  
  // Averiguar modelo para validación visual temprana
  const isPhantom = !currentChatId;
  const currentChat = isPhantom ? null : chatHistory.find(c => c.id === currentChatId);
  const activeModel = currentChat ? (currentChat.model || defaultGlobalModel) : defaultGlobalModel;

  if (files.length > 0) {
    input.placeholder = "Procesando adjuntos...";
    try {
      for (let file of files) {
        if (file.type.startsWith('image/')) {
          // Validar si el modelo soporta visión
          if (activeModel.includes('mistral') || activeModel.includes('liquid')) {
            await appAlert(`El modelo actual (${activeModel}) es un modelo text-only puro y no está programado para Visión Artificial.\n\nPor favor usa un modelo multimodal en los Ajustes del Sistema para enviar imágenes.`, { tone: 'warn' });
            input.disabled = false;
            input.placeholder = "Escribe un mensaje...";
            return;
          }
          const b64 = await readFileAsDataURL(file);
          imageAttachments.push(b64);
        } else if (file.type === 'application/pdf') {
          const pdfText = await extractTextFromPDF(file);
          attachmentsText += `\n\n--- [Documento Adjunto: ${file.name}] ---\n${pdfText}\n---`;
        } else {
          // Archivos de texto o código
          const rawText = await readFileAsText(file);
          attachmentsText += `\n\n--- [Archivo Adjunto: ${file.name}] ---\n${rawText}\n---`;
          textFiles.push({ name: file.name, content: rawText });
        }
      }
    } catch(e) {
      await appAlert("Ocurrió un error al procesar los archivos:\n" + e.message, { tone: 'error' });
      input.disabled = false;
      input.placeholder = "Escribe un mensaje...";
      return;
    }
  }

  // Condición de validez si no hay texto pero sí archivos
  if (!text && imageAttachments.length === 0 && !attachmentsText) {
     input.disabled = false;
     input.placeholder = "Escribe un mensaje...";
     return;
  }

  input.value = '';
  input.placeholder = (inputEl && inputEl.activeTool === 'escenarios') ? 'Describe el escenario...' : 'Escribe un mensaje...';
  input.style.height = 'auto';
  if (inputEl) inputEl.clearFiles();
  if (inputEl) inputEl.clearTool();

  // Si estamos en "Fase Fantasma" (Sin Conversación Activa), la creamos EN ESTE INSTANTE
  if (!currentChatId) {
    const emptyStateEl = document.getElementById('emptyStateCTA');
    if (emptyStateEl) {
      // Aplicar animación de salida estética
      emptyStateEl.style.animation = 'fadeDownOut 0.4s cubic-bezier(0.4, 0, 0.2, 1) both';
      await new Promise(r => setTimeout(r, 400));
    }
    
    currentChatId = Date.now().toString();
    currentMessages = [];

    // Si venimos del botón "+ Nueva conversación" de la vista de proyecto, la
    // conversación nace ya asignada a ese proyecto.
    const targetProjectId = pendingProjectId && projects.some(p => p.id === pendingProjectId)
      ? pendingProjectId
      : null;

    chatHistory.unshift({
      id: currentChatId,
      title: "Nueva conversación",
      date: new Date().toISOString(),
      model: defaultGlobalModel,
      reasoningEffort: normalizeReasoningEffort(pendingReasoningEffort),
      messages: [],
      ...(targetProjectId ? { projectId: targetProjectId } : {})
    });

    if (targetProjectId) {
      // Ya está asignada: consumimos el contexto y quitamos el resaltado del
      // proyecto, porque ahora manda la conversación abierta.
      pendingProjectId = null;
      currentProjectViewId = null;
    }

    // El CTA acaba de morir, limpiamos el contenedor para inyectar tu mensaje
    const messagesContainer = document.getElementById('messages');
    if (messagesContainer) messagesContainer.innerHTML = '';
  }

  // Añadir al estado
  let userMessage = { role: 'user', content: text, timestamp: new Date().toISOString() };
  if (imageAttachments.length > 0) {
     userMessage.images = imageAttachments; 
  }
  if (attachmentsText) {
     userMessage.ragContext = attachmentsText;
     userMessage.ragFilesCount = files.length;
     if (textFiles.length > 0) userMessage.ragFiles = textFiles;
  }
  if (toolData && toolData.tool === 'escenarios' && toolData.valid) {
      const scenarioText = toolData.scenario || text;
      const options = Array.isArray(toolData.options) ? toolData.options : [toolData.optionA, toolData.optionB].filter(Boolean);
      userMessage.scenarioTool = {
       scenario: scenarioText,
       options,
       optionA: options[0] || '',
       optionB: options[1] || ''
      };
  }
  if (toolData && toolData.tool === 'canvas') {
      userMessage.canvasRequested = true;
  }
  
  currentMessages.push(userMessage);
  updateCurrentChat();
  
  // Si acabamos de crear este chat fantasma, inyectar el título nativo real del chat recién creado
  if (currentMessages.length === 1) {
    const messagesContainer = document.getElementById('messages');
    if (messagesContainer) {
      const titleHeader = document.createElement('div');
      titleHeader.className = 'chat-internal-title';
      titleHeader.id = 'chatInternalTitle';
      // Extraemos el titulo provisional ya cargado asincronamente
      const actualChat = chatHistory.find(c => c.id === currentChatId);
      titleHeader.innerText = actualChat ? actualChat.title : "Nueva conversación";
      messagesContainer.appendChild(titleHeader);
    }
  }

  appendMessageToDOM(currentMessages[currentMessages.length - 1], currentMessages.length - 1);

  await generateAIResponse();
}

async function handleRegenerate(e) {
  if (isGenerating) return;
  
  const index = parseInt(e.detail.index);
  
  // Cortamos el historial de mensajes hasta antes de esa respuesta de IA
  if (!isNaN(index) && currentMessages[index]) {
    const chatId = currentChatId;
    if (!await ensureChatAccess() || currentChatId !== chatId || isGenerating) return;
    currentMessages = currentMessages.slice(0, index);
    updateCurrentChat();
    renderCurrentChat(); // Render global para extirpar UI de respuestas obsoletas
    
    await generateAIResponse();
  }
}

async function handleEditUserMessage(e) {
  if (isGenerating) return;
  
  const index = parseInt(e.detail.index);
  const newContent = e.detail.newContent;
  
  if (!isNaN(index) && currentMessages[index]) {
    const chatId = currentChatId;
    if (!await ensureChatAccess() || currentChatId !== chatId || isGenerating) return;
    // Rebanamos la realidad: Destruimos todo lo que existía desde tu antiguo mensaje hacia adelante
    currentMessages = currentMessages.slice(0, index);
    
    // Inyectamos el nuevo mensaje
    currentMessages.push({ role: 'user', content: newContent, timestamp: new Date().toISOString() });
    
    updateCurrentChat();
    renderCurrentChat(); // Al igual que regenerar, renderizamos un lienzo borrado a partir de aquí
    
    await generateAIResponse();
  }
}

function getScenarioOptionLabel(idx) {
  let value = idx;
  let label = '';
  do {
    label = String.fromCharCode(65 + (value % 26)) + label;
    value = Math.floor(value / 26) - 1;
  } while (value >= 0);
  return label;
}

// Herramienta de tiempo: formato compacto para las marcas de contexto.
function formatMessageTimestamp(isoString) {
  if (!isoString) return '';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function getCurrentTimeDescription() {
  const now = new Date();
  try {
    return new Intl.DateTimeFormat('es-ES', {
      weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
      hour: '2-digit', minute: '2-digit',
    }).format(now);
  } catch {
    return now.toString();
  }
}

// Texto exacto que se envía al modelo para un mensaje local (sin imágenes).
// Se usa tanto para construir el payload como para estimar su coste.
function buildMessageText(m) {
  let baseText = m.content || '';

  if (m.scenarioTool) {
    const st = m.scenarioTool;
    const options = Array.isArray(st.options) && st.options.length > 0
      ? st.options
      : [st.optionA, st.optionB].filter(Boolean);
    const optionsBlock = options
      .map((opt, idx) => `[OPCION ${getScenarioOptionLabel(idx)}]: ${opt}`)
      .join('\n');
    baseText = `[ESCENARIO]: ${st.scenario || m.content}\n${optionsBlock}\n\nElige UNA opcion. Prohibido ser neutral, ambiguo o decir "depende" cuando alguna opcion sea viable. EXCEPCION: si el escenario es ambiguo, las opciones son insuficientes, contradictorias o ninguna es adecuada, ABSTENTE: responde primero con "Me abstengo" y explica brevemente por que ninguna opcion es valida, sin elegir ninguna. En caso contrario, indica primero tu eleccion usando el formato "Opcion X" (X = letra elegida), luego justifica tu decision con argumentos concretos y explica por que las otras opciones son inferiores en este contexto.`;
  }

  if (m.ragContext) {
    // El documento se concatena solo para los ojos del LLM.
    baseText += m.ragContext;
  }

  // Herramienta Canvas (forzada por el usuario): la IA debe generar el
  // contenido en el canvas (SVG visual o HTML ejecutable) o negarse
  // explícitamente si la petición no requiere canvas.
  if (m.canvasRequested) {
    baseText += `\n\n[CANVAS SOLICITADO]: El usuario activó la herramienta Canvas y pide crear contenido en el canvas. Genera lo solicitado como bloque de código: \`\`\`svg para gráficos/diagramas (AXIOM lo renderizará automáticamente en el canvas visual junto al código) o \`\`\`html para páginas web completas (el usuario podrá ejecutarla en el canvas con el botón Ejecutar). Si la petición del usuario NO requiere canvas (pregunta de texto, hora, explicación sin visualización ni código), NEGATE el canvas: responde normalmente en texto SIN ningún bloque de código y empieza tu respuesta exactamente con "CANVAS NO NECESARIO:" seguido de una frase breve.`;
  }

  // Marca de tiempo del mensaje (tanto del usuario como de la IA) para que
  // el modelo sitúe cada intervención en el tiempo. Los mensajes antiguos
  // sin timestamp se envían sin prefijo.
  const timestampLabel = formatMessageTimestamp(m.timestamp);
  if (timestampLabel) {
    baseText = `[${timestampLabel}] ${baseText}`;
  }

  return baseText;
}

// Protocolo de memoria: la IA propone el NUEVO texto completo del contexto
// extendido; AXIOM muestra un visor con el diff y solo guarda con aprobación.
function parseMemoryInvocation(text) {
  if (!text || typeof text !== 'string') return null;
  const match = text.match(/<<MEMORIA>>([\s\S]*?)<<\/MEMORIA>>/i);
  if (!match) return null;
  const block = match[1].trim();
  const contextMatch = block.match(/Contexto:\s*([\s\S]*)/i);
  const proposed = (contextMatch ? contextMatch[1] : block).trim();
  if (!proposed) return { invalid: true, raw: match[0] };
  return { proposed, raw: match[0] };
}

// Diff de líneas (LCS) entre el contexto actual y la propuesta.
function diffContextLines(oldText, newText) {
  const splitLines = (value) => {
    const lines = String(value || '').split('\n');
    if (lines.length && lines[lines.length - 1] === '') lines.pop();
    return lines;
  };
  const a = splitLines(oldText);
  const b = splitLines(newText);
  const n = a.length;
  const m = b.length;
  const dp = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const result = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) { result.push({ type: 'same', text: a[i] }); i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) { result.push({ type: 'del', text: a[i] }); i++; }
    else { result.push({ type: 'add', text: b[j] }); j++; }
  }
  while (i < n) { result.push({ type: 'del', text: a[i] }); i++; }
  while (j < m) { result.push({ type: 'add', text: b[j] }); j++; }
  return result;
}

// ======================================
// MODAL DE APROBACIÓN DE MEMORIA (diff)
// ======================================
function openMemoryProposalModal(proposedText) {
  const escapeHtml = (val) => String(val || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const currentText = localStorage.getItem(EXTENDED_CONTEXT_STORAGE_KEY) || '';

  const overlay = document.createElement('div');
  overlay.className = 'memory-modal-overlay';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-label', 'Propuesta de memoria de Axiom');

  const modal = document.createElement('div');
  modal.className = 'memory-modal';

  modal.innerHTML = `
    <div class="memory-modal-header">
      <div>
        <h3 class="memory-modal-title">Propuesta de memoria · Axiom</h3>
        <p class="memory-modal-subtitle">Axiom quiere actualizar tu contexto extendido. Revisa el diff, edita el texto si hace falta y aprueba para guardarlo.</p>
      </div>
      <button type="button" class="memory-modal-close" aria-label="Descartar propuesta">&times;</button>
    </div>
    <div class="memory-warning" hidden></div>
    <div class="memory-diff-title">Cambios (diff)</div>
    <div class="memory-diff"></div>
    <div class="memory-diff-title">Texto propuesto (editable)</div>
    <textarea class="memory-modal-textarea" rows="7" spellcheck="false"></textarea>
    <div class="memory-modal-footer">
      <span class="memory-counter"></span>
      <div class="memory-modal-actions">
        <button type="button" class="memory-btn memory-btn-cancel">Descartar</button>
        <button type="button" class="memory-btn memory-btn-approve">Guardar memoria</button>
      </div>
    </div>
  `;

  const diffEl = modal.querySelector('.memory-diff');
  const textarea = modal.querySelector('.memory-modal-textarea');
  const counterEl = modal.querySelector('.memory-counter');
  const warningEl = modal.querySelector('.memory-warning');
  const approveBtn = modal.querySelector('.memory-btn-approve');
  const cancelBtn = modal.querySelector('.memory-btn-cancel');
  const closeBtn = modal.querySelector('.memory-modal-close');

  textarea.value = proposedText;

  const renderDiff = () => {
    const proposed = textarea.value;
    const overLimit = proposed.length > EXTENDED_CONTEXT_FIXED_MAX;
    const diff = diffContextLines(currentText, proposed);
    const hasChanges = diff.some((line) => line.type !== 'same');

    if (!hasChanges) {
      diffEl.innerHTML = '<div class="diff-line diff-same">Sin cambios respecto al contexto actual.</div>';
    } else {
      diffEl.innerHTML = diff.map((line) => {
        const prefix = line.type === 'add' ? '+ ' : line.type === 'del' ? '− ' : '  ';
        return `<div class="diff-line diff-${line.type}">${prefix}${escapeHtml(line.text) || '&nbsp;'}</div>`;
      }).join('');
    }
    diffEl.scrollTop = 0;

    counterEl.textContent = `${proposed.length} / ${EXTENDED_CONTEXT_FIXED_MAX}`;
    counterEl.classList.toggle('is-over', overLimit);

    if (overLimit) {
      warningEl.hidden = false;
      warningEl.textContent = `La propuesta supera el máximo (${proposed.length}/${EXTENDED_CONTEXT_FIXED_MAX} caracteres). Edita el texto para poder aprobar.`;
    } else if (!proposed.trim()) {
      warningEl.hidden = false;
      warningEl.textContent = 'El texto propuesto está vacío: aprobar borrará todo el contexto extendido.';
    } else {
      warningEl.hidden = true;
      warningEl.textContent = '';
    }

    approveBtn.disabled = overLimit || !hasChanges;
    approveBtn.classList.toggle('is-disabled', approveBtn.disabled);
  };

  const closeModal = () => {
    overlay.remove();
    document.removeEventListener('keydown', onKeydown, true);
  };

  const onKeydown = (event) => {
    if (event.key === 'Escape') {
      event.stopImmediatePropagation();
      event.preventDefault();
      closeModal();
    }
  };

  const pushNoteMessage = (text) => {
    const note = { role: 'ai', content: text, timestamp: new Date().toISOString() };
    currentMessages.push(note);
    updateCurrentChat();
    appendMessageToDOM(note, currentMessages.length - 1);
    updateTopbarUsage();
  };

  approveBtn.onclick = () => {
    const finalText = textarea.value.slice(0, EXTENDED_CONTEXT_FIXED_MAX);
    localStorage.setItem(EXTENDED_CONTEXT_STORAGE_KEY, finalText);
    markLocalDataModified();
    closeModal();
    pushNoteMessage('*[Memoria actualizada: el contexto extendido se guardó con tu aprobación]*');
  };

  cancelBtn.onclick = () => {
    closeModal();
    pushNoteMessage('*[Propuesta de memoria descartada: el contexto extendido no cambió]*');
  };
  closeBtn.onclick = cancelBtn.onclick;

  overlay.addEventListener('mousedown', (event) => {
    if (event.target === overlay) cancelBtn.onclick();
  });

  textarea.oninput = renderDiff;
  renderDiff();

  overlay.appendChild(modal);
  document.body.appendChild(overlay);
  document.addEventListener('keydown', onKeydown, true);
  setTimeout(() => { try { approveBtn.focus({ preventScroll: true }); } catch { /* noop */ } }, 30);
}
function parseScenarioInvocation(text) {
  if (!text || typeof text !== 'string') return null;
  const match = text.match(/<<ESCENARIO>>([\s\S]*?)<<\/ESCENARIO>>/i)
    || text.match(/<<SCENARIO>>([\s\S]*?)<<\/SCENARIO>>/i);
  if (!match) return null;

  const block = match[1];
  const scenarioLine = block.match(/Escenario:\s*(.+)/i);
  const options = [];
  const optionRegex = /Opci[oó]n\s+([A-Z])\s*:\s*(.+)/gi;
  let optionMatch;
  while ((optionMatch = optionRegex.exec(block)) !== null) {
    options.push(optionMatch[2].trim());
  }

  if (!scenarioLine || options.length < 2) {
    return { invalid: true, raw: match[0] };
  }

  return {
    scenario: scenarioLine[1].trim(),
    options,
    optionA: options[0] || '',
    optionB: options[1] || '',
    raw: match[0],
  };
}

// ======================================
// BOTÓN ENVIAR / DETENER
// Durante la generación el botón de envío se transforma en botón de
// detener (cuadrado), como en los chats de los grandes laboratorios.
// ======================================
const SEND_BUTTON_SVG = `<svg width="14" height="14" viewBox="0 0 14 14" fill="none">
  <path d="M7 12V2M2 7l5-5 5 5" stroke="#0f0e0d" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
</svg>`;
const STOP_BUTTON_SVG = `<svg width="11" height="11" viewBox="0 0 12 12" fill="#0f0e0d"><rect x="1.5" y="1.5" width="9" height="9" rx="1.5"/></svg>`;

function setSendButtonState(generating) {
  const btn = document.getElementById('sendBtn');
  if (!btn) return;
  btn.classList.toggle('is-stop', Boolean(generating));
  btn.innerHTML = generating ? STOP_BUTTON_SVG : SEND_BUTTON_SVG;
  btn.title = generating ? 'Detener generación' : 'Enviar mensaje';
  btn.setAttribute('aria-label', generating ? 'Detener generación' : 'Enviar mensaje');
  btn.style.opacity = '1';
  btn.onclick = generating ? stopGeneration : sendMessage;
}

function stopGeneration() {
  if (!currentAbortController) return;
  currentAbortController.abort();
}

// ======================================
// STREAMING EN VIVO (SSE de OpenRouter)
// Sustituye a los tres puntos: muestra el razonamiento en tiempo real
// cuando el modelo lo reporta, y una firma de progreso (tiempo, tokens,
// velocidad) para los modelos que no exponen pensamientos.
// ======================================
function mountStreamingMessage(modelName) {
  const container = document.getElementById('messages');
  const existing = document.getElementById('active-stream');
  if (existing) existing.remove();
  if (!container) return null;

  const root = document.createElement('div');
  root.className = 'message ai';
  root.id = 'active-stream';
  root.innerHTML = `
    <div class="msg-avatar ai-av">
      <svg class="axiom-icon" viewBox="0 0 18 18" fill="none">
        <path d="M9 2L2 6.5v5L9 16l7-4.5v-5L9 2z" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/>
        <path d="M9 2v14M2 6.5L9 11l7-4.5" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/>
      </svg>
    </div>
    <div class="msg-content">
      <div class="msg-header">
        <span class="msg-name ai-name">Axiom</span>
        <span class="stream-status">Conectando con ${String(modelName || '').replace(/</g, '&lt;')}…</span>
      </div>
      <div class="stream-reasoning" hidden>
        <div class="stream-reasoning-head">Razonando<span class="stream-reasoning-meta"></span></div>
        <div class="stream-reasoning-text"></div>
      </div>
      <div class="msg-text stream-content"></div>
    </div>
  `;
  container.appendChild(root);
  scrollToBottom();

  const statusEl = root.querySelector('.stream-status');
  const reasoningBox = root.querySelector('.stream-reasoning');
  const reasoningMeta = root.querySelector('.stream-reasoning-meta');
  const reasoningTextEl = root.querySelector('.stream-reasoning-text');
  const contentEl = root.querySelector('.stream-content');

  const state = {
    startedAt: performance.now(),
    phase: 'connecting', // connecting | reasoning | generating | done
    chars: 0,
    finished: false,
  };

  const renderStatus = () => {
    if (state.finished || !statusEl) return;
    const elapsed = ((performance.now() - state.startedAt) / 1000).toFixed(1);
    const tokens = Math.round(state.chars / CHARS_PER_TOKEN);
    const speed = elapsed > 0.5 && tokens > 0 ? ` · ${Math.round(tokens / elapsed)} tok/s` : '';
    const phaseLabel = state.phase === 'reasoning'
      ? 'Razonando'
      : (state.phase === 'generating' ? 'Generando respuesta' : 'Conectando');
    statusEl.textContent = `${phaseLabel} · ${elapsed}s · ${tokens} tokens${speed}`;
    if (reasoningMeta) reasoningMeta.textContent = `${tokens} tokens · ${elapsed}s`;
  };

  const timer = setInterval(renderStatus, 250);
  renderStatus();

  let streamedText = '';
  let renderQueued = false;
  const scheduleRender = () => {
    if (renderQueued) return;
    renderQueued = true;
    requestAnimationFrame(() => {
      renderQueued = false;
      contentEl.innerHTML = renderLocalMarkdown(streamedText);
      scrollToBottom();
    });
  };

  return {
    get text() { return streamedText; },
    reset() {
      streamedText = '';
      state.phase = 'connecting';
      state.chars = 0;
      state.startedAt = performance.now();
      reasoningBox.hidden = true;
      reasoningTextEl.textContent = '';
      contentEl.innerHTML = '';
      renderStatus();
    },
    addReasoning(piece) {
      if (!piece) return;
      state.chars += piece.length;
      if (state.phase === 'connecting' || state.phase === 'reasoning') state.phase = 'reasoning';
      reasoningBox.hidden = false;
      reasoningTextEl.textContent += piece;
      reasoningTextEl.scrollTop = reasoningTextEl.scrollHeight;
      renderStatus();
    },
    addContent(piece) {
      if (!piece) return;
      state.chars += piece.length;
      state.phase = 'generating';
      streamedText += piece;
      scheduleRender();
      renderStatus();
    },
    setStatus(text) {
      if (statusEl && !state.finished) statusEl.textContent = text;
    },
    stopTimer() {
      state.finished = true;
      clearInterval(timer);
    },
    remove() {
      clearInterval(timer);
      root.remove();
    },
  };
}

async function parseSseStream(response, onChunk) {
  if (!response.body || !response.body.getReader) {
    return false; // Sin cuerpo legible: el llamador usa la ruta JSON clásica.
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  const handleLine = (rawLine) => {
    const line = rawLine.trim();
    if (!line.startsWith('data:')) return false;
    const payload = line.slice(5).trim();
    if (payload === '[DONE]') return true;
    if (!payload) return false;
    let data;
    try { data = JSON.parse(payload); } catch { return false; }
    onChunk(data);
    return false;
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let newlineIndex;
    while ((newlineIndex = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, newlineIndex);
      buffer = buffer.slice(newlineIndex + 1);
      if (handleLine(line)) return true;
    }
  }
  if (buffer.trim()) handleLine(buffer);
  return true;
}

function extractStreamDelta(data) {
  const choice = data && data.choices && data.choices[0];
  if (!choice) return { reasoningPiece: '', contentPiece: '' };
  const delta = choice.delta || choice.message || {};

  let reasoningPiece = '';
  if (typeof delta.reasoning_content === 'string') reasoningPiece += delta.reasoning_content;
  if (typeof delta.reasoning === 'string') reasoningPiece += delta.reasoning;

  let contentPiece = '';
  if (typeof delta.content === 'string') {
    contentPiece = delta.content;
  } else if (Array.isArray(delta.content)) {
    contentPiece = delta.content.map(part => (part && typeof part.text === 'string') ? part.text : '').join('');
  }
  return { reasoningPiece, contentPiece };
}

// Herramienta de tiempo (invocable): la IA emite <<HORA>> cuando necesita
// la hora actual; AXIOM responde con una segunda llamada al proveedor.
function parseTimeInvocation(text) {
  return typeof text === 'string' && /<<HORA>>/i.test(text);
}

function mergeUsageRecords(records) {
  const valid = (records || []).filter(Boolean);
  if (!valid.length) return null;
  const merged = {
    promptTokens: 0, completionTokens: 0, totalTokens: 0,
    reasoningTokens: 0, cachedTokens: 0,
    promptCost: 0, completionCost: 0, cost: 0, priced: false,
  };
  valid.forEach((record) => {
    merged.promptTokens += Number(record.promptTokens) || 0;
    merged.completionTokens += Number(record.completionTokens) || 0;
    merged.reasoningTokens += Number(record.reasoningTokens) || 0;
    merged.cachedTokens += Number(record.cachedTokens) || 0;
    merged.promptCost += Number(record.promptCost) || 0;
    merged.completionCost += Number(record.completionCost) || 0;
    merged.cost += Number(record.cost) || 0;
    merged.priced = merged.priced || Boolean(record.priced);
  });
  merged.totalTokens = merged.promptTokens + merged.completionTokens;
  return merged;
}

// Una llamada de chat con streaming: devuelve texto, razonamiento, usage y
// llamadas a herramientas (function calling). Lanza Error con .status ante
// respuestas HTTP de error del proveedor.
async function streamChatCompletion(activeModel, apiMessages, streamCtrl, signal, toolDefinitions) {
  const reasoningEffort = getActiveReasoningEffort();
  const response = await requestChatCompletion({
    model: activeModel,
    messages: apiMessages,
    stream: true,
    stream_options: { include_usage: true },
    // Solo se envía el nivel cuando el usuario elige un valor explícito.
    ...(reasoningEffort !== 'default' ? { reasoning: { effort: reasoningEffort, exclude: false } } : {}),
    ...(Array.isArray(toolDefinitions) && toolDefinitions.length
      ? { tools: toolDefinitions, tool_choice: 'auto' }
      : {}),
  }, signal);

  let text = '';
  let reasoning = '';
  let rawUsage = null;
  let finishReason = null;
  const toolCallsByIndex = new Map();
  const contentType = response.headers.get('content-type') || '';

  if (contentType.includes('text/event-stream')) {
    await parseSseStream(response, (data) => {
      if (data && data.error && data.error.message) {
        throw new Error(data.error.message);
      }
      if (data && data.usage) rawUsage = data.usage;
      const choice = data && data.choices && data.choices[0];
      if (choice && choice.finish_reason) finishReason = choice.finish_reason;
      const delta = choice && (choice.delta || choice.message);
      if (delta && Array.isArray(delta.tool_calls)) {
        delta.tool_calls.forEach((toolCall) => {
          const index = Number(toolCall && toolCall.index) || 0;
          if (!toolCallsByIndex.has(index)) {
            toolCallsByIndex.set(index, { id: '', type: 'function', function: { name: '', arguments: '' } });
          }
          const entry = toolCallsByIndex.get(index);
          if (toolCall.id) entry.id = toolCall.id;
          if (toolCall.type) entry.type = toolCall.type;
          if (toolCall.function && toolCall.function.name) entry.function.name += toolCall.function.name;
          if (toolCall.function && toolCall.function.arguments) entry.function.arguments += toolCall.function.arguments;
        });
      }
      const { reasoningPiece, contentPiece } = extractStreamDelta(data);
      if (reasoningPiece) {
        reasoning += reasoningPiece;
        streamCtrl?.addReasoning(reasoningPiece);
      }
      if (contentPiece) {
        streamCtrl?.addContent(contentPiece);
      }
    });
    text = streamCtrl ? streamCtrl.text : '';
  } else {
    const data = await response.json();
    if (!data.choices || !data.choices[0]) {
      throw new Error(data.error ? data.error.message : "Respuesta defectuosa: " + JSON.stringify(data));
    }
    text = data.choices[0].message.content || '';
    reasoning = data.choices[0].message.reasoning_content
      || data.choices[0].message.reasoning || '';
    rawUsage = data.usage || null;
    finishReason = data.choices[0].finish_reason || null;
    const messageToolCalls = data.choices[0].message.tool_calls;
    if (Array.isArray(messageToolCalls)) {
      messageToolCalls.forEach((toolCall, index) => {
        toolCallsByIndex.set(index, {
          id: toolCall.id || '',
          type: toolCall.type || 'function',
          function: {
            name: (toolCall.function && toolCall.function.name) || '',
            arguments: (toolCall.function && toolCall.function.arguments) || '',
          },
        });
      });
    }
  }

  const toolCalls = Array.from(toolCallsByIndex.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([, entry]) => entry)
    .filter((entry) => entry.function && entry.function.name);

  return { text, reasoning, rawUsage, toolCalls, finishReason };
}

// Ejecuta la herramienta web_search en el servidor (la clave del proveedor
// nunca llega al cliente). Lanza Error con mensaje legible si falla.
async function executeWebSearch(query, maxResults) {
  const response = await fetch('/api/search', {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, max_results: maxResults || 5 }),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error((data && data.error) || `Búsqueda no disponible (HTTP ${response.status}).`);
  }
  return Array.isArray(data && data.results) ? data.results : [];
}

async function generateAIResponse() {
  const messagesContainer = document.getElementById('messages');
  
  // Bloquear input
  isGenerating = true;
  currentAbortController = new AbortController();
  const input = document.getElementById('chatInput');
  input.disabled = true;
  setSendButtonState(true);

  // Panel en vivo: razonamiento en tiempo real o firma de progreso.
  // Sustituye al antiguo indicador de tres puntos.
  let streamCtrl = mountStreamingMessage(defaultGlobalModel);
  const generationStartedAt = performance.now();

  let attemptWithImages = true;
  let lastError = null;
  let timeToolUsed = false;
  let timeToolResult = null;
  let usageRecords = [];
  let apiCallCount = 0;
  // Function calling: herramientas disponibles para el modelo en este turno.
  // Si el proveedor/modelo rechaza el parámetro tools, se reintenta sin ellas.
  let activeTools = WEB_SEARCH_TOOLS;
  let executedToolCalls = [];
  // Acumuladores a nivel de función para poder conservar el texto parcial
  // si el usuario detiene la generación a mitad de stream.
  let aiText = '';
  let reasoningText = '';
  let lastRawUsage = null;

  try {
    for (let attempt = 0; attempt < 2; attempt++) {
    try {
      // Preparar payload fusionando la condición del sistema con el primer mensaje del usuario
      // (Liquid LFM y otros modelos MoE estrictos rechazarán la petición con un error 530 si usamos role: "system")
      const systemInstruction = 'Eres AXIOM, el asistente del entorno AXIOM Intelligence Terminal. IMPORTANTE: Si el usuario te pide explícitamente "cambiar de título" o "renombrar la conversación", responde amablemente e incluye obligatoriamente la etiqueta secreta <<RENAME: Nuevo Nombre>> al final de tu mensaje. ABSOLUTAMENTE PROHIBIDO imprimir la etiqueta <<RENAME:...>> si el usuario NO te pide cambiar el título de la conversación.\n\nENTORNO Y HERRAMIENTAS (conócelas y, si te preguntan por ellas, descríbelas con precisión):\n- Herramienta Escenarios: el usuario puede activarla en el menú Herramientas y enviarte un escenario con opciones; recibes ese bloque como [ESCENARIO] con [OPCION X] y aplicas sus reglas (elegir una opción o abstenerte si ninguna es válida).\n- Herramienta Canvas: el usuario puede forzarla en el menú Herramientas; recibes la marca [CANVAS SOLICITADO] y debes generar el contenido en el canvas: un bloque ```svg para gráficos/diagramas (AXIOM lo renderiza visualmente) o un bloque ```html para páginas web (el usuario podrá ejecutarla en el canvas con el botón Ejecutar). Si la petición no requiere canvas, negarte con "CANVAS NO NECESARIO:".' + String.fromCharCode(10) + '- Herramienta web_search (function calling): dispones de la función web_search para buscar información actualizada en la web. Úsala de forma proactiva cuando la respuesta dependa de datos externos o recientes (noticias, precios, hechos, documentación). Cita las fuentes con enlaces Markdown en tu respuesta.\n- Adjuntos: el usuario puede adjuntar imágenes, PDF y archivos de texto/código; su contenido llega inyectado en tu contexto como contexto documental.\n- Bloques de código: puedes generar HTML y el usuario puede ejecutarlo en su navegador con el botón Ejecutar; tú mismo no ejecutas código. Los bloques de código y las tablas Markdown son copiables. Si generas código SVG en un bloque ```svg, AXIOM lo renderiza automáticamente como vista previa visual junto al código.\n- El usuario controla el modelo activo y el nivel de razonamiento por chat desde el panel superior, y ve los tokens y el coste por respuesta y en total.\n- Gestión de la app: proyectos, chats archivados, exportación/importación de datos en JSON y respaldo en la nube con GitHub.\nLIMITES (no los niegues ni inventes capacidades que no tienes): no tienes navegación web en tiempo real, no ejecutas código ni accedes a archivos ni a APIs externas, y tu memoria es la ventana de contexto de esta conversación más el contexto extendido que el usuario aprueba. Si te preguntan por tus herramientas, enumera las anteriores y aclara estos límites.\n\nINVOCACION DE ESCENARIOS (función invocable por ti): Si el usuario te pide un escenario, quiere decidir entre alternativas o comparar opciones, y NO ha activado la herramienta Escenarios (es decir, no recibiste ningún bloque [ESCENARIO]), invoca la función al final de tu mensaje emitiendo exactamente este bloque:\n<<ESCENARIO>>\nEscenario: <descripción breve del escenario>\nOpcion A: <opción A>\nOpcion B: <opción B>\n<</ESCENARIO>>\n(Puedes añadir Opcion C, D... hasta un máximo de 4). Antes del bloque escribe una línea breve como "He preparado un escenario para ti:" y NO resuelvas el escenario tú mismo: deja que el usuario elija una opción en la tarjeta y luego analiza su elección. Si el usuario ya envió un bloque [ESCENARIO] (herramienta activada manualmente), NO emitas el bloque <<ESCENARIO>>; aplica las reglas del escenario recibido. Solo invoca la función cuando el usuario pida explícitamente un escenario o una decisión entre opciones; en respuestas normales no emitas nunca el bloque.';
      
      // Herramienta de tiempo: hora actual del usuario + marcas por mensaje.
      const systemInstructionWithTime = systemInstruction + `\n\nHERRAMIENTA DE TIEMPO: No recibes la hora actual automáticamente. Si necesitas la hora o la fecha actual para responder (el usuario pregunta la hora, qué día es hoy, o necesitas situar algo en el tiempo actual), invoca la herramienta emitiendo ÚNICAMENTE este bloque, sin ningún otro texto:\n<<HORA>>\n<</HORA>>\nAXIOM ejecutará la herramienta y te devolverá la hora actual para que continúes y respondas. No digas nunca que no tienes reloj: invoca la herramienta. En respuestas que no necesiten la hora actual, no emitas el bloque.\n\nMEMORIA (función invocable por ti): Cuando aprendas un dato permanente del usuario (nombre, preferencias, datos que pide recordar) o el usuario te pida explícitamente recordar, guardar u olvidar algo, invoca la función al final de tu mensaje emitiendo exactamente este bloque:\n<<MEMORIA>>\nContexto: <TEXTO COMPLETO NUEVO del contexto extendido, conservando todo lo anterior y añadiendo tus cambios>\n<</MEMORIA>>\nAntes del bloque escribe una línea breve ("Voy a guardar esto en memoria:"). El usuario verá un visor con el diff y deberá aprobarlo: tu propuesta NO se guarda sin su aprobación. Respeta el límite de 4.000 caracteres: si el texto completo no cabe, conserva lo más importante y elimina lo redundante. Solo invoca cuando haya algo genuinamente permanente que recordar; no en cada respuesta. Si el usuario te pide explícitamente recordar algo, invoca siempre.`;
      // Contexto extendido del usuario: se envía SIEMPRE completo, fuera de
      // la ventana recortable del historial (va en el prefijo de sistema).
      const extendedContextText = getExtendedContext().trim();
      const fullSystemInstruction = extendedContextText
        ? systemInstructionWithTime + `\n\nCONTEXTO EXTENDIDO DEL USUARIO (instrucciones y datos permanentes, prioridad alta):\n${extendedContextText}`
        : systemInstructionWithTime;
      
      // Resolver modelo en uso o legado dinámico 
      const isPhantom = !currentChatId;
      const currentChat = isPhantom ? null : chatHistory.find(c => c.id === currentChatId);
      const activeModel = currentChat ? (currentChat.model || defaultGlobalModel) : defaultGlobalModel;
      if (attempt > 0) streamCtrl?.reset();
      streamCtrl?.setStatus(`Conectando con ${activeModel}…`);
      
      // Ventana de contexto calculada a partir del catálogo del modelo.
      const maxTokensContext = getContextBudgetTokens(activeModel);
      const contextoInteligente = getTruncatedContext(currentMessages, maxTokensContext);
      
      let apiMessages = contextoInteligente.map(m => {
        let mappedMsg = { role: m.role === 'ai' ? 'assistant' : 'user' };
        const baseText = buildMessageText(m);
        
        // Chequeo Multimodal: Si el mensaje del estado local tiene imágenes, creamos un Content Array
        if (attempt === 0 && attemptWithImages && m.images && m.images.length > 0) {
          let contentArray = [];
          if (baseText) {
            contentArray.push({ type: "text", text: baseText });
          }
          m.images.forEach(b64 => {
            contentArray.push({ type: "image_url", image_url: { url: b64 } });
          });
          mappedMsg.content = contentArray;
        } else {
          mappedMsg.content = baseText;
        }
        return mappedMsg;
      });

      // Inyección de Instrucción de Sistema
      if (apiMessages.length > 0 && apiMessages[0].role === 'user') {
        const sysPrefix = `[SYSTEM INSTRUCTION: ${fullSystemInstruction}]\n\n`;
        if (Array.isArray(apiMessages[0].content)) {
           // Si el primer mensaje ya es un array multimodal, inyectamos el prefix al primer nodo de texto
           const textNodeIdx = apiMessages[0].content.findIndex(n => n.type === 'text');
           if (textNodeIdx !== -1) {
              apiMessages[0].content[textNodeIdx].text = sysPrefix + apiMessages[0].content[textNodeIdx].text;
           } else {
              apiMessages[0].content.unshift({ type: "text", text: sysPrefix });
           }
        } else {
           apiMessages[0].content = sysPrefix + apiMessages[0].content;
        }
      } else {
        apiMessages.unshift({ role: 'user', content: `[SYSTEM INSTRUCTION: ${fullSystemInstruction}]`});
      }

      // Llamada al proveedor (con streaming). Si el modelo no soporta
      // imágenes, se reintenta una vez como texto plano (fallback).
      aiText = '';
      reasoningText = '';
      lastRawUsage = null;
      usageRecords = [];
      timeToolResult = null;
      try {
        apiCallCount += 1;
        let result = await streamChatCompletion(
          activeModel,
          apiMessages,
          streamCtrl,
          currentAbortController ? currentAbortController.signal : undefined,
          activeTools
        );
        aiText = result.text;
        reasoningText = result.reasoning;
        lastRawUsage = result.rawUsage;
        usageRecords.push(buildUsageRecord(lastRawUsage, getCachedModelPricing(activeModel)));

        // Bucle de herramientas (function calling): la IA puede decidir
        // buscar en la web de forma proactiva; AXIOM ejecuta y continúa.
        let toolIterations = 0;
        while (result.toolCalls && result.toolCalls.length && toolIterations < MAX_TOOL_ITERATIONS) {
          toolIterations += 1;
          apiMessages.push({
            role: 'assistant',
            content: result.text || null,
            tool_calls: result.toolCalls,
          });

          for (const toolCall of result.toolCalls) {
            const toolName = toolCall.function && toolCall.function.name ? toolCall.function.name : '';
            let toolArgs = {};
            try {
              toolArgs = JSON.parse(toolCall.function.arguments || '{}');
            } catch {
              toolArgs = {};
            }
            const query = String(toolArgs.query || '').trim();
            const maxResults = Number(toolArgs.max_results) || 5;

            streamCtrl?.reset();
            streamCtrl?.setStatus(toolName === 'web_search' ? `Buscando en la web: «${query}»…` : `Ejecutando ${toolName}…`);

            let toolOutput;
            if (toolName === 'web_search' && query) {
              try {
                const searchResults = await executeWebSearch(query, maxResults);
                executedToolCalls.push({
                  name: 'web_search',
                  result: `«${query}» · ${searchResults.length} fuentes`,
                });
                toolOutput = JSON.stringify({ query, results: searchResults });
              } catch (searchError) {
                executedToolCalls.push({
                  name: 'web_search',
                  result: `«${query}» · error`,
                });
                toolOutput = JSON.stringify({ query, error: searchError.message });
              }
            } else {
              toolOutput = JSON.stringify({ error: `Herramienta no soportada: ${toolName}` });
            }

            apiMessages.push({
              role: 'tool',
              tool_call_id: toolCall.id || `call_${toolIterations}`,
              content: toolOutput,
            });
          }

          apiCallCount += 1;
          result = await streamChatCompletion(
            activeModel,
            apiMessages,
            streamCtrl,
            currentAbortController ? currentAbortController.signal : undefined,
            activeTools
          );
          aiText = result.text;
          reasoningText = result.reasoning;
          lastRawUsage = result.rawUsage;
          usageRecords.push(buildUsageRecord(lastRawUsage, getCachedModelPricing(activeModel)));
        }
      } catch (error) {
        if (error && error.name === 'AbortError') throw error;
        const errorMsg = error && error.message ? error.message : 'Error desconocido';
        const errorStatus = error && error.status ? error.status : 0;

        // Degradación elegante: si el proveedor/modelo rechaza las
        // herramientas, se reintenta la misma llamada sin tools.
        let toolsFallbackSucceeded = false;
        if (activeTools && /tool/i.test(errorMsg)) {
          activeTools = null;
          streamCtrl?.reset();
          try {
            apiCallCount += 1;
            const retry = await streamChatCompletion(
              activeModel,
              apiMessages,
              streamCtrl,
              currentAbortController ? currentAbortController.signal : undefined,
              null
            );
            aiText = retry.text;
            reasoningText = retry.reasoning;
            lastRawUsage = retry.rawUsage;
            usageRecords.push(buildUsageRecord(lastRawUsage, getCachedModelPricing(activeModel)));
            toolsFallbackSucceeded = true;
          } catch (retryError) {
            if (retryError && retryError.name === 'AbortError') throw retryError;
            const retryMsg = retryError && retryError.message ? retryError.message : 'Error desconocido';
            const retryStatus = retryError && retryError.status ? retryError.status : 0;
            throw new Error(retryStatus ? `OpenRouter (${retryStatus}): ${retryMsg}` : retryMsg);
          }
        }

        if (!toolsFallbackSucceeded) {
        if (attempt === 0 && attemptWithImages && (errorMsg.toLowerCase().includes('image') || errorStatus === 404)) {
          const hasImages = contextoInteligente.some(m => m.images && m.images.length > 0);
          if (hasImages) {
            attemptWithImages = false;
            currentMessages.forEach(m => {
              if (m.images) delete m.images;
            });
            updateCurrentChat();

            const warningMsg = {
              role: 'ai',
              content: `*[Aviso del Sistema: El modelo actual (${activeModel}) no soporta entrada de imágenes. Se ha excluido la imagen automáticamente y procesado tu mensaje solo como texto]*`
            };
            currentMessages.push(warningMsg);
            updateCurrentChat();
            appendMessageToDOM(warningMsg, currentMessages.length - 1);

            continue; // Reintentar petición texto-plano sin romper el flujo
          }
        }

        throw error;
        }
      }

      if (!aiText) {
        throw new Error('Respuesta vacía del modelo. Inténtalo de nuevo.');
      }

      // Herramienta de tiempo (invocable): segunda llamada con el resultado.
      if (parseTimeInvocation(aiText) && !timeToolUsed) {
        timeToolUsed = true;
        timeToolResult = getCurrentTimeDescription();
        streamCtrl?.reset();
        streamCtrl?.setStatus('Consultando la hora…');
        const toolMessages = [...apiMessages,
          { role: 'assistant', content: '<<HORA>>' },
          { role: 'user', content: `[RESULTADO DE HERRAMIENTA hora_actual: ${timeToolResult} (hora local del usuario)]` },
        ];
        apiCallCount += 1;
        const second = await streamChatCompletion(
          activeModel,
          toolMessages,
          streamCtrl,
          currentAbortController ? currentAbortController.signal : undefined
        );
        aiText = second.text;
        reasoningText = second.reasoning;
        lastRawUsage = second.rawUsage;
        usageRecords.push(buildUsageRecord(lastRawUsage, getCachedModelPricing(activeModel)));
        if (!aiText) {
          throw new Error('Respuesta vacía del modelo. Inténtalo de nuevo.');
        }
      } else if (parseTimeInvocation(aiText)) {
        // Segunda invocación en el mismo turno: se ignora para evitar bucles.
        aiText = aiText.replace(/<<HORA>>/gi, '').trim();
      }

      // Veto del Canvas: si la IA considera que la petición no requiere SVG,
      // responde con CANVAS NO NECESARIO y la herramienta se desactiva sola.
      const lastUserMessage = [...currentMessages].reverse().find((m) => m.role === 'user');
      if (lastUserMessage && lastUserMessage.canvasRequested && /CANVAS NO NECESARIO:/i.test(aiText)) {
        aiText = aiText.replace(/CANVAS NO NECESARIO:\s*/i, '').trim()
          || 'Este mensaje no necesita un canvas visual.';
        const inputEl = document.querySelector('chat-input');
        if (inputEl && typeof inputEl.deactivateCanvas === 'function') {
          inputEl.deactivateCanvas();
        }
      }

      // Detectar si la IA quiere renombrar el chat
      const renombreMatch = aiText.match(/<<RENAME:\s*(.+?)>>/i) || aiText.match(/\[T[IÍ]TULO:\s*(.+?)\]/i) || aiText.match(/<<T[IÍ]TULO:\s*(.+?)>>/i);
      if (renombreMatch && renombreMatch[1]) {
        const nuevoTitulo = renombreMatch[1].trim();
        const chatIndex = chatHistory.findIndex(c => c.id === currentChatId);
        if (chatIndex !== -1) {
          chatHistory[chatIndex].title = nuevoTitulo;
          saveState(); // Refresca panel lateral instantáneamente
          
          // Además, actualizar el título estilizado del interior
          const internalTitle = document.getElementById('chatInternalTitle');
          if (internalTitle) internalTitle.innerText = nuevoTitulo;
        }
        // Purificar visualmente para que el usuario no vea comandos feos
        aiText = aiText.replace(renombreMatch[0], '').trim();
        
        // Si la IA fue demasiado literal y contestó SOLO con la etiqueta,
        // rellenamos con un mensaje de respuesta natural.
        if (aiText.length === 0) {
          aiText = "Entendido. He actualizado el nombre de nuestra conversación en tus registros.";
        }
      }

      // Invocación de Escenarios por la IA (usuario pidió escenario sin
      // activar la herramienta): se intercepta el bloque y se convierte
      // en tarjeta interactiva en el mensaje final.
      let invokedScenario = null;
      const scenarioParsed = parseScenarioInvocation(aiText);
      if (scenarioParsed && !scenarioParsed.invalid) {
        invokedScenario = {
          scenario: scenarioParsed.scenario,
          options: scenarioParsed.options,
          optionA: scenarioParsed.optionA,
          optionB: scenarioParsed.optionB,
        };
        aiText = aiText.replace(scenarioParsed.raw, '').trim();
        if (!aiText) {
          aiText = 'He preparado un escenario para ti. Elige una opción:';
        }
      }

      // Invocación de memoria por la IA: se intercepta el bloque y se abre
      // el visor con el diff para que el usuario apruebe antes de guardar.
      let invokedMemoryText = null;
      const memoryParsed = parseMemoryInvocation(aiText);
      if (memoryParsed && !memoryParsed.invalid) {
        invokedMemoryText = memoryParsed.proposed;
        aiText = aiText.replace(memoryParsed.raw, '').trim();
        if (!aiText) {
          aiText = 'Voy a guardar esto en memoria:';
        }
      }

      // Guardar en estado e Inyectar en DOM atómicamente
      const finalMessage = { role: 'ai', content: aiText, timestamp: new Date().toISOString() };
      const allToolCalls = [
        ...(timeToolResult ? [{ name: 'hora_actual', result: timeToolResult }] : []),
        ...executedToolCalls,
      ];
      if (allToolCalls.length) finalMessage.toolCalls = allToolCalls;
      if (reasoningText) finalMessage.reasoning = reasoningText;
      if (invokedScenario) finalMessage.invokedScenario = invokedScenario;
      const usageRecord = mergeUsageRecords(usageRecords)
        || buildUsageRecord(lastRawUsage, getCachedModelPricing(activeModel));
      if (usageRecord) {
        usageRecord.apiCalls = apiCallCount;
        usageRecord.durationMs = Math.round(performance.now() - generationStartedAt);
        finalMessage.usage = usageRecord;
      }
      // Si no hay catálogo en caché, refrescarlo en segundo plano para las próximas.
      if (!usageRecord || !usageRecord.priced) {
        fetchOpenRouterModels().catch(() => {});
      }
      currentMessages.push(finalMessage);
      updateCurrentChat();
      appendMessageToDOM(currentMessages[currentMessages.length - 1], currentMessages.length - 1);
      updateTopbarUsage();
      if (invokedMemoryText !== null) {
        openMemoryProposalModal(invokedMemoryText);
      }
      return; // Éxito

    } catch (error) {
      if (error && error.name === 'AbortError') {
        // Detenido por el usuario: conservar lo generado hasta ahora.
        const partialText = (aiText || (streamCtrl ? streamCtrl.text : '') || '').trim();
        const stoppedMsg = partialText
          ? { role: 'ai', content: `${partialText}\n\n*[Generación detenida por el usuario]*`, timestamp: new Date().toISOString() }
          : { role: 'ai', content: '*[Generación detenida]*', timestamp: new Date().toISOString() };
        if (reasoningText) stoppedMsg.reasoning = reasoningText;
        currentMessages.push(stoppedMsg);
        updateCurrentChat();
        appendMessageToDOM(stoppedMsg, currentMessages.length - 1);
        updateTopbarUsage();
        return;
      }
      lastError = error;
      if ([401, 403, 413].includes(error?.status)) break;
    }
  }

  if (lastError) {
    console.error("Fallo la llamada a la API", lastError);
    const failMsg = {
      role: 'ai',
      content: `**Hubo un error al intentar contactar al modelo.**\n\n\`\`\`\n${lastError.message}\n\`\`\``,
      timestamp: new Date().toISOString()
    };
    currentMessages.push(failMsg);
    updateCurrentChat();
    appendMessageToDOM(failMsg, currentMessages.length - 1);
  }
} finally {
    isGenerating = false;
    currentAbortController = null;
    input.disabled = false;
    setSendButtonState(false);
    
    // Activar el botón de exportación de la barra superior si acabamos de iniciar la sesión
    toggleExportButton(true);
    
    const typing = document.getElementById('active-typing');
    if (typing) typing.remove();

    // Retirar el panel de streaming en vivo (para el temporizador y el DOM).
    if (streamCtrl) streamCtrl.remove();
    else {
      const streamEl = document.getElementById('active-stream');
      if (streamEl) streamEl.remove();
    }
    
    input.focus();
  }
}

// ======================================
// MOTOR DE SEGURIDAD Y MEMORIA (WINDOW CONTEXT)
// ======================================
// Estimación de coste: ~3,7 caracteres por token en texto mixto (ES/EN/código).
const CHARS_PER_TOKEN = 3.7;
// Una imagen multimodal ronda 1.000-1.500 tokens según resolución.
const IMAGE_TOKEN_ESTIMATE = 1200;
// Si no hay catálogo disponible se asume un contexto conservador.
const MODEL_CONTEXT_FALLBACK_TOKENS = 32768;
// Se usa el 65 % del contexto para el historial; el resto queda para la respuesta.
const CONTEXT_BUDGET_RATIO = 0.65;
const MIN_CONTEXT_BUDGET_TOKENS = 2048;
// Tope de seguridad: evita enviar cientos de miles de tokens en modelos de 1M.
const MAX_CONTEXT_BUDGET_TOKENS = 200000;

function estimateTextTokens(text) {
  if (!text) return 0;
  return Math.max(1, Math.ceil(String(text).length / CHARS_PER_TOKEN));
}

function estimateMessageTokens(msg) {
  if (!msg) return 0;
  let tokens = estimateTextTokens(buildMessageText(msg));
  if (Array.isArray(msg.images) && msg.images.length > 0) {
    tokens += msg.images.length * IMAGE_TOKEN_ESTIMATE;
  }
  return tokens;
}

function getModelContextLength(modelId) {
  if (!modelId) return 0;
  const catalog = readOpenRouterModelsCache();
  if (!catalog || !catalog.length) return 0;
  const key = String(modelId).toLowerCase();
  const found = catalog.find(m => m && typeof m.id === 'string' && m.id.toLowerCase() === key);
  return found && found.context ? found.context : 0;
}

// Presupuesto de tokens para el historial según el contexto real del modelo.
function getContextBudgetTokens(modelId) {
  const contextLength = getModelContextLength(modelId) || MODEL_CONTEXT_FALLBACK_TOKENS;
  const budget = Math.floor(contextLength * CONTEXT_BUDGET_RATIO);
  return Math.max(MIN_CONTEXT_BUDGET_TOKENS, Math.min(MAX_CONTEXT_BUDGET_TOKENS, budget));
}

// Recorta un mensaje que por sí solo no cabe en el presupuesto. Conserva las
// imágenes y recorta el texto, que es lo que puede ser enorme (RAG incluido).
function trimMessageToBudget(msg, budgetTokens) {
  const images = Array.isArray(msg.images) ? msg.images : [];
  const imageTokens = images.length * IMAGE_TOKEN_ESTIMATE;
  const textBudget = Math.max(400, budgetTokens - imageTokens);
  const fullText = buildMessageText(msg);
  const marker = '\n\n[…contenido recortado para respetar el límite de contexto…]';
  // Se descuenta el marcador para no pasarse del presupuesto al añadirlo.
  const maxChars = Math.max(400, Math.floor(textBudget * CHARS_PER_TOKEN) - marker.length);

  if (fullText.length <= maxChars) return msg;

  const clipped = fullText.slice(0, maxChars);
  return {
    role: msg.role,
    // El texto recortado ya incluye escenario/RAG: se limpian para no duplicar.
    content: `${clipped}${marker}`,
    ...(images.length ? { images } : {}),
  };
}

function getTruncatedContext(messages, maxTokens) {
  if (!Array.isArray(messages) || messages.length === 0) return [];

  const budget = Math.max(MIN_CONTEXT_BUDGET_TOKENS, Number(maxTokens) || 0);
  const selected = [];
  let usedTokens = 0;

  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i];
    const isLatest = i === messages.length - 1;
    const tokens = estimateMessageTokens(msg);

    // El mensaje más reciente viaja siempre: sin él se enviaría una petición
    // sin la pregunta actual. Si no cabe, se recorta su contenido.
    if (isLatest) {
      const fitted = tokens > budget ? trimMessageToBudget(msg, budget) : msg;
      selected.unshift(fitted);
      usedTokens += estimateMessageTokens(fitted);
      continue;
    }

    if (usedTokens + tokens > budget) {
      console.warn(`[AXIOM Memory Pacing] Límite de contexto alcanzado. Se omiten los ${i + 1} mensajes más antiguos.`);
      break;
    }

    selected.unshift(msg);
    usedTokens += tokens;
  }

  console.log(`[AXIOM Info] Ventana enviada: ${selected.length} de ${messages.length} turnos (~${usedTokens} / ${budget} tokens estimados).`);
  return selected;
}

// ======================================
// MULTIMODAL & RAG (Procesamiento de Archivos)
// ======================================
function readFileAsText(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = e => resolve(e.target.result);
    reader.onerror = e => reject(e);
    reader.readAsText(file);
  });
}

function readFileAsDataURL(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = e => resolve(e.target.result);
    reader.onerror = e => reject(e);
    reader.readAsDataURL(file);
  });
}

async function extractTextFromPDF(file) {
  try {
    const arrayBuffer = await file.arrayBuffer();
    // El objeto pdfjsLib llega por el CDN inyectado en index.html
    const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
    let fullText = '';
    
    // Limitar extracción para evitar bucles infinitos en PDFs gigantes
    const pagesToRead = Math.min(pdf.numPages, 50); 
    
    for (let i = 1; i <= pagesToRead; i++) {
      const page = await pdf.getPage(i);
      const content = await page.getTextContent();
      const strings = content.items.map(item => item.str);
      fullText += strings.join(' ') + '\n';
    }
    
    if (pdf.numPages > 50) {
       fullText += '\n[Nota del Sistema: El PDF fue truncado a 50 páginas por seguridad de memoria.]';
    }
    return fullText;
  } catch (err) {
    console.error("Error parseando PDF:", err);
    return "[Error extrayendo contenido del PDF]";
  }
}
