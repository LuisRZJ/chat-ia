// ======================================
// CONFIGURACIÓN DE API
// ======================================
// La clave se extrae de LocalStorage por temas de seguridad per-user
let OPENROUTER_API_KEY = localStorage.getItem('axiom_api_key') || "";
// Modelos soportados:
// - "mistralai/mistral-small-24b-instruct-2501"
// - "liquid/lfm-2-24b-a2b"
const DEFAULT_MODEL_FALLBACK = "mistralai/mistral-small-24b-instruct-2501";
const CUSTOM_MODEL_STORAGE_KEY = 'axiom_custom_model';
const BACKUP_STORAGE_KEYS = ['axiom_api_key', 'axiom_model', 'axiom_custom_model', 'axiom_theme', 'axiom_chats', 'axiom_projects'];
const BACKUP_STORAGE_DEFAULTS = {
  axiom_api_key: '',
  axiom_model: '',
  axiom_custom_model: '',
  axiom_theme: 'auto',
  axiom_chats: '[]',
  axiom_projects: '[]',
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
  currentTheme = pref;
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

    const blockHtml = `
    <div class="code-block">
      <div class="code-header">
        <span class="code-lang">${language}</span>
        <div class="code-actions">
          ${executeBtnHtml}
          <button class="copy-btn copy-code-action">Copiar</button>
        </div>
      </div>
      <pre><code>${code}</code></pre>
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
let collapsedProjects = {}; // Track collapsed state per project ID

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
  document.addEventListener('axiom:new-chat', createNewChat);
  document.addEventListener('axiom:regenerate-message', handleRegenerate);
  document.addEventListener('axiom:edit-message', handleEditUserMessage);
  document.addEventListener('axiom:view-archived', renderArchivedView);
  document.addEventListener('axiom:export-chat', exportFullChat);
  document.addEventListener('axiom:open-settings', openSettingsModal);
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
    axiom_api_key: mergeScalarPreferLocal(localData.axiom_api_key, incomingData.axiom_api_key, ''),
    axiom_model: mergeScalarPreferLocal(localData.axiom_model, incomingData.axiom_model, ''),
    axiom_custom_model: mergeScalarPreferLocal(localData.axiom_custom_model, incomingData.axiom_custom_model, ''),
    axiom_theme: mergeScalarPreferLocal(localData.axiom_theme, incomingData.axiom_theme, 'auto'),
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

async function cloudRequest(path, options = {}) {
  const response = await fetch(path, {
    method: options.method || 'GET',
    credentials: 'include',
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
}

async function getCloudStatus() {
  return cloudRequest('/api/cloud/status');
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
    const confirmed = window.confirm('Esta accion fusionara tus datos locales con el respaldo remoto para conservar informacion de ambos lados. ¿Deseas continuar?');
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
    alert(`Fusion completada: ${mergeCounts.chats} conversaciones y ${mergeCounts.projects} proyectos disponibles.`);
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
        alert(`No se pudo restaurar el respaldo remoto: ${error.message}`);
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

function createNewChat() {
  if (isGenerating) return;
  closeMobileMenu();
  
  // En fase Fantasma, 'Nueva Conversación' no instancía inmediatamente el objeto de la base datos
  // Simplemente renderiza la pantalla de bienvenida CTA pero ENCIENDE el input
  renderEmptyState(true);
}

function loadChat(id) {
  if (isGenerating) return;
  closeMobileMenu();
  currentProjectViewId = null; // Salir de la vista de proyecto si estamos en ella
  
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
        if (OPENROUTER_API_KEY && OPENROUTER_API_KEY !== "TU_CLAVE_AQUI") {
          generateAITitle(currentChatId, firstMsg.content);
        }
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
    const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${OPENROUTER_API_KEY}`,
        "HTTP-Referer": window.location.href,
        "X-OpenRouter-Title": "AXIOM Intelligence",
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        model: chatHistory[chatHistory.findIndex(c => c.id === chatId)]?.model || defaultGlobalModel,
        messages: [
          { role: "user", content: "INSTRUCCIÓN DE SISTEMA: Genera un título corto (máximo 4 palabras) que describa la intención o tema de este mensaje. No uses comillas, puntos finales ni explicaciones. Solo el título.\n\nMENSAJE:\n" + content }
        ]
      })
    });
    
    if (response.ok) {
      const data = await response.json();
      
      if (!data.choices || !data.choices[0]) {
        throw new Error(data.error ? data.error.message : "El servidor remoto generó una respuesta vacía o con formato incompatible.");
      }
      
      let title = data.choices[0].message.content.trim();
      title = title.replace(/^["']|["']$/g, ''); // Limpiar comillas iniciales o finales
      
      const chatIndex = chatHistory.findIndex(c => c.id === chatId);
      if (chatIndex !== -1) {
        chatHistory[chatIndex].title = title;
        saveState(); // Refresca automáticamente la UI lateral
        
        // Actualizar interfaz interior dinámicamente si estás en ESE chat activamente
        if (currentChatId === chatId) {
          const internalTitle = document.getElementById('chatInternalTitle');
          if (internalTitle) {
            internalTitle.innerText = title;
          } else {
            // Fallback render absoluto si el DOM fue interrumpido
            renderCurrentChat();
          }
        }
      }
    }
  } catch (e) {
    console.error("Fallo al generar el título: ", e);
  }
}

function deleteChat(id) {
  if (currentChatId === id && isGenerating) return;

  chatHistory = chatHistory.filter(c => c.id !== id);
  saveState();
  
  if (currentChatId === id) {
    const unarchived = chatHistory.filter(c => !c.isArchived);
    if (unarchived.length > 0) {
      loadChat(unarchived[0].id);
    } else {
      renderEmptyState(false);
    }
  }
}

function archiveChat(id) {
  const chat = chatHistory.find(c => c.id === id);
  if (chat) {
    chat.isArchived = true;
    saveState();
    
    // Si te archivaste a ti mismo sin darte cuenta
    if (currentChatId === id) {
      const activeChats = chatHistory.filter(c => !c.isArchived);
      if (activeChats.length > 0) {
        loadChat(activeChats[0].id);
      } else {
        renderEmptyState(false);
      }
    }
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
  const payload = {
    version: 1,
    exported_at: new Date().toISOString(),
    data: {
      axiom_api_key:  localStorage.getItem('axiom_api_key')  ?? '',
      axiom_model:    localStorage.getItem('axiom_model')    ?? '',
      axiom_custom_model: localStorage.getItem(CUSTOM_MODEL_STORAGE_KEY) ?? '',
      axiom_theme:    localStorage.getItem('axiom_theme')    ?? 'auto',
      axiom_chats:    localStorage.getItem('axiom_chats')    ?? '[]',
      axiom_projects: localStorage.getItem('axiom_projects') ?? '[]',
    }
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
  reader.onload = (e) => {
    let parsed;
    try {
      parsed = JSON.parse(e.target.result);
    } catch {
      alert('El archivo seleccionado no es un JSON válido.');
      event.target.value = '';
      return;
    }

    if (!parsed || typeof parsed.data !== 'object' || Array.isArray(parsed.data)) {
      alert('El archivo no tiene el formato esperado de un respaldo de AXIOM.');
      event.target.value = '';
      return;
    }

    const { data } = parsed;
    const mergedSnapshot = mergeBackupDataSnapshots(getBackupSnapshotFromLocalStorage(), data);
    const mergeCounts = countBackupCollections(mergedSnapshot);

    applyBackupSnapshotToLocalStorage(mergedSnapshot, parsed.modifiedAt || null);
    // Importar + fusionar genera un estado local nuevo que puede no existir aun en nube.
    markLocalDataModified();

    alert(`Importación fusionada: ${mergeCounts.chats} conversaciones y ${mergeCounts.projects} proyectos disponibles.`);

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
    <div id="settingsModal" style="display: none; position: fixed; inset: 0; background: rgba(15, 14, 13, 0.85); z-index: 10000; align-items: center; justify-content: center; backdrop-filter: blur(2px);">
      <div style="background: var(--surface); padding: 28px; border-radius: 8px; border: 1px solid var(--border); width: 450px; max-width: 90%; max-height: 85vh; overflow-y: auto; animation: slideIn 0.3s ease;" id="settingsModalContent">
        <h3 style="margin-bottom: 8px; font-weight: 500; font-size: 18px; color: var(--text); letter-spacing: 0.02em;">Ajustes del Sistema</h3>
        <p style="color: var(--text-muted); font-size: 12px; margin-bottom: 24px; line-height: 1.5;">Selecciona el motor de procesamiento para las nuevas sesiones. Las sesiones históricas mantendrán inmutablemente su motor de creación.</p>
        
        <h4 style="margin-bottom: 8px; font-weight: 500; font-size: 14px; color: var(--text);">Clave de Acceso (API Key)</h4>
        <input type="password" id="settingsApiKeyInput" placeholder="sk-or-v1-..." style="width: 100%; padding: 12px 14px; background: var(--bg); border: 1px solid var(--border); color: var(--text); border-radius: var(--radius); font-family: inherit; font-size: 14px; margin-bottom: 24px; outline: none; transition: border-color 0.2s;" onfocus="this.style.borderColor='var(--amber-dim)'" onblur="this.style.borderColor='var(--border)'" />
        
        <h4 style="margin-bottom: 10px; font-weight: 500; font-size: 14px; color: var(--text);">Apariencia</h4>
        <div style="display: flex; gap: 8px; margin-bottom: 24px;" id="settingsThemeOptions">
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
        
        <h4 style="margin-bottom: 12px; font-weight: 500; font-size: 14px; color: var(--text);">Motor de Inferencia Prioritario</h4>
        
        <div style="display: flex; flex-direction: column; gap: 10px; margin-bottom: 24px;" id="settingsModelOptions">
          
          <div class="settings-option" data-model="mistralai/mistral-small-24b-instruct-2501">
            <div class="option-radio"></div>
            <div class="option-details">
              <div class="option-name">Mistral Small 24B</div>
              <div class="option-desc">16K Palabras como contexto máximo.</div>
            </div>
          </div>
          
          <div class="settings-option" data-model="mistralai/mistral-small-2603">
            <div class="option-radio"></div>
            <div class="option-details">
              <div class="option-name">Mistral Small 2603</div>
              <div class="option-desc">120K Palabras como contexto máximo.</div>
            </div>
          </div>
          
          <div class="settings-option" data-model="google/gemini-2.5-flash">
            <div class="option-radio"></div>
            <div class="option-details">
              <div class="option-name">Gemini 2.5 Flash 👁️</div>
              <div class="option-desc">Multimodal nativo. Permite enviar imágenes puras.</div>
            </div>
          </div>
          
          <div class="settings-option" data-model="liquid/lfm-2-24b-a2b">
            <div class="option-radio"></div>
            <div class="option-details">
              <div class="option-name">Liquid LFM-2 24B</div>
              <div class="option-desc">16K Palabras como contexto máximo.</div>
            </div>
          </div>
          
        </div>

        <h4 style="margin-bottom: 8px; font-weight: 500; font-size: 14px; color: var(--text);">Modelo OpenRouter Personalizado (ID)</h4>
        <p style="color: var(--text-muted); font-size: 12px; margin-bottom: 10px; line-height: 1.5;">Introduce la ID exacta del modelo (formato proveedor/modelo). Al guardarla, se aplica como modelo por defecto para nuevas conversaciones.</p>
        <input type="text" id="settingsCustomModelInput" placeholder="ej: openai/gpt-4.1-mini" style="width: 100%; padding: 12px 14px; background: var(--bg); border: 1px solid var(--border); color: var(--text); border-radius: var(--radius); font-family: inherit; font-size: 14px; margin-bottom: 10px; outline: none; transition: border-color 0.2s;" onfocus="this.style.borderColor='var(--amber-dim)'" onblur="this.style.borderColor='var(--border)'" />
        <div style="display: flex; gap: 10px; margin-bottom: 24px;">
          <button id="settingsCustomModelValidateBtn" class="data-action-btn">Validar ID</button>
          <button id="settingsCustomModelSaveBtn" class="data-action-btn">Guardar ID</button>
          <button id="settingsCustomModelClearBtn" class="data-action-btn" style="color: #d15555; border-color: rgba(209, 85, 85, 0.35);">Borrar ID</button>
        </div>

        <h4 style="margin-bottom: 8px; font-weight: 500; font-size: 14px; color: var(--text);">Respaldo en Nube (GitHub)</h4>
        <p style="color: var(--text-muted); font-size: 12px; margin-bottom: 10px; line-height: 1.5;">Desbloquea el modo cloud con tu contraseña privada, luego podrás respaldar o restaurar el estado global desde GitHub.</p>
        <input type="password" id="settingsCloudPasswordInput" placeholder="Contraseña cloud" style="width: 100%; padding: 12px 14px; background: var(--bg); border: 1px solid var(--border); color: var(--text); border-radius: var(--radius); font-family: inherit; font-size: 14px; margin-bottom: 10px; outline: none; transition: border-color 0.2s;" onfocus="this.style.borderColor='var(--amber-dim)'" onblur="this.style.borderColor='var(--border)'" />
        <div style="display: flex; gap: 10px; margin-bottom: 10px;">
          <button id="settingsCloudUnlockBtn" class="data-action-btn">Desbloquear Nube</button>
          <button id="settingsCloudBackupBtn" class="data-action-btn" disabled style="opacity: 0.45; cursor: not-allowed;">Respaldar en Nube</button>
          <button id="settingsCloudRestoreBtn" class="data-action-btn" disabled style="opacity: 0.45; cursor: not-allowed;">Restaurar desde Nube</button>
        </div>
        <p id="settingsCloudStatusText" style="color: var(--text-muted); font-size: 12px; margin-bottom: 24px; line-height: 1.5;">Nube bloqueada. Desbloquea con tu contraseña para habilitar operaciones remotas.</p>
        
        <div style="border-top: 1px solid var(--border); margin-bottom: 20px;"></div>

        <h4 style="margin-bottom: 6px; font-weight: 500; font-size: 14px; color: var(--text);">Gestión de Datos</h4>
        <p style="color: var(--text-muted); font-size: 12px; margin-bottom: 14px; line-height: 1.5;">Exporta toda la información de la plataforma (conversaciones, proyectos, configuración) a un archivo JSON. Al importar un archivo, AXIOM fusiona datos locales y externos para minimizar pérdidas.</p>
        
        <div style="display: flex; gap: 10px; margin-bottom: 24px;">
          <button id="settingsExportBtn" class="data-action-btn">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
            Exportar Datos
          </button>
          <button id="settingsImportBtn" class="data-action-btn">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10" transform="rotate(180 12 12)"/><line x1="12" y1="9" x2="12" y2="21"/></svg>
            Importar Datos
          </button>
          <input type="file" id="settingsImportFileInput" accept=".json" style="position: absolute; opacity: 0; pointer-events: none; width: 0; height: 0;" />
        </div>

        <div style="display: flex; justify-content: flex-end; gap: 10px;">
          <button id="setModalCancel" style="padding: 8px 16px; background: transparent; border: 1px solid var(--border); color: var(--text-muted); font-size: 13px; border-radius: var(--radius); cursor: pointer; transition: all 0.2s;" onmouseover="this.style.color='var(--text)'; this.style.borderColor='var(--amber-dim)';" onmouseout="this.style.color='var(--text-muted)'; this.style.borderColor='var(--border)';">Descartar</button>
          <button id="setModalSave" style="padding: 8px 16px; background: var(--amber); border: none; color: #0f0e0d; font-size: 13px; font-weight: 500; border-radius: var(--radius); cursor: pointer; transition: all 0.2s;" onmouseover="this.style.transform='scale(1.05)'" onmouseout="this.style.transform='scale(1)'">Aplicar Cambios</button>
        </div>
      </div>
    </div>
  `;
  document.body.insertAdjacentHTML('beforeend', modalHTML);
}

function openSettingsModal() {
  const modal = document.getElementById('settingsModal');
  const cancelBtn = document.getElementById('setModalCancel');
  const saveBtn = document.getElementById('setModalSave');
  const options = modal.querySelectorAll('.settings-option');
  const apiKeyInput = document.getElementById('settingsApiKeyInput');
  const themeOptions = modal.querySelectorAll('.theme-option');
  const customModelInput = document.getElementById('settingsCustomModelInput');
  const customModelValidateBtn = document.getElementById('settingsCustomModelValidateBtn');
  const customModelSaveBtn = document.getElementById('settingsCustomModelSaveBtn');
  const customModelClearBtn = document.getElementById('settingsCustomModelClearBtn');
  const cloudPasswordInput = document.getElementById('settingsCloudPasswordInput');
  const cloudUnlockBtn = document.getElementById('settingsCloudUnlockBtn');
  const cloudBackupBtn = document.getElementById('settingsCloudBackupBtn');
  const cloudRestoreBtn = document.getElementById('settingsCloudRestoreBtn');
  const cloudStatusText = document.getElementById('settingsCloudStatusText');

  if (apiKeyInput) apiKeyInput.value = OPENROUTER_API_KEY;
  if (customModelInput) customModelInput.value = localStorage.getItem(CUSTOM_MODEL_STORAGE_KEY) || '';

  let themeDraft = currentTheme;

  // Set UI selection based on state
  let selectedDraft = defaultGlobalModel;

  const hasPresetSelection = () => Array.from(options).some(opt => opt.classList.contains('selected'));

  const getCustomModelDraft = () => customModelInput ? customModelInput.value.trim() : '';

  const validateCustomModelFormat = (customModelId) => {
    if (!customModelId) {
      return { valid: false, message: 'Debes escribir una ID de modelo para guardarla.' };
    }
    if (!customModelId.includes('/')) {
      return { valid: false, message: 'La ID parece invalida. Usa el formato proveedor/modelo (ejemplo: openai/gpt-4.1-mini).' };
    }
    return { valid: true };
  };

  const applyCustomModelAsDefault = (customModelId) => {
    localStorage.setItem(CUSTOM_MODEL_STORAGE_KEY, customModelId);
    selectedDraft = customModelId;
    defaultGlobalModel = customModelId;
    localStorage.setItem('axiom_model', defaultGlobalModel);
    options.forEach(o => o.classList.remove('selected'));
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
        setCloudStatusText('Nube bloqueada. Desbloquea con tu contraseña para habilitar operaciones remotas.', 'muted');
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
        alert(`No se pudo consultar el estado cloud: ${error.message}`);
      }
      return null;
    }
  };

  if (customModelInput) {
    customModelInput.oninput = () => {
      const typedModelId = customModelInput.value.trim();

      if (typedModelId) {
        options.forEach(o => o.classList.remove('selected'));
        selectedDraft = typedModelId;
        return;
      }

      if (!hasPresetSelection()) {
        selectedDraft = DEFAULT_MODEL_FALLBACK;
        options.forEach(opt => {
          opt.classList.toggle('selected', opt.getAttribute('data-model') === selectedDraft);
        });
      }
    };
  }
  
  options.forEach(opt => {
    opt.classList.remove('selected');
    if (opt.getAttribute('data-model') === selectedDraft) {
      opt.classList.add('selected');
    }
    
    // UI toggle handling
    opt.onclick = () => {
      options.forEach(o => o.classList.remove('selected'));
      opt.classList.add('selected');
      selectedDraft = opt.getAttribute('data-model');
    };
  });
  
  themeOptions.forEach(opt => {
    opt.classList.remove('selected');
    if (opt.getAttribute('data-theme-val') === themeDraft) opt.classList.add('selected');
    opt.onclick = () => {
      themeOptions.forEach(o => o.classList.remove('selected'));
      opt.classList.add('selected');
      themeDraft = opt.getAttribute('data-theme-val');
    };
  });

  modal.style.display = 'flex';

  const exportBtn = document.getElementById('settingsExportBtn');
  const importBtn = document.getElementById('settingsImportBtn');
  const importFileInput = document.getElementById('settingsImportFileInput');

  if (exportBtn) exportBtn.onclick = exportAllData;
  if (importBtn) importBtn.onclick = () => importFileInput.click();
  if (importFileInput) importFileInput.onchange = importAllData;

  if (cloudPasswordInput) {
    cloudPasswordInput.onkeydown = (event) => {
      if (event.key === 'Enter' && cloudUnlockBtn) {
        event.preventDefault();
        cloudUnlockBtn.click();
      }
    };
  }

  if (cloudUnlockBtn) {
    cloudUnlockBtn.onclick = async () => {
      const password = cloudPasswordInput ? cloudPasswordInput.value.trim() : '';
      if (!password) {
        alert('Ingresa la contraseña cloud para desbloquear el acceso remoto.');
        return;
      }

      const originalLabel = cloudUnlockBtn.innerText;
      setCloudButtonEnabled(cloudUnlockBtn, false);
      cloudUnlockBtn.innerText = 'Desbloqueando...';

      try {
        await unlockCloudSession(password);
        if (cloudPasswordInput) cloudPasswordInput.value = '';
        await refreshCloudStatus(true);
        alert('Acceso cloud habilitado por 7 días en este navegador.');
      } catch (error) {
        alert(`No se pudo desbloquear el acceso cloud: ${error.message}`);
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
        alert(`Respaldo cloud completado. Marca remota: ${formatCloudTimestamp(result.modifiedAt)}.`);
      } catch (error) {
        alert(`No se pudo completar el respaldo cloud: ${error.message}`);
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
        alert(`No se pudo restaurar el respaldo cloud: ${error.message}`);
      }
    };
  }

  refreshCloudStatus(true);

  if (customModelValidateBtn) {
    customModelValidateBtn.onclick = async () => {
      const customModelId = getCustomModelDraft();
      const formatCheck = validateCustomModelFormat(customModelId);
      if (!formatCheck.valid) {
        alert(formatCheck.message);
        return;
      }

      const originalLabel = customModelValidateBtn.innerText;
      customModelValidateBtn.disabled = true;
      customModelValidateBtn.style.opacity = '0.65';
      customModelValidateBtn.innerText = 'Validando...';

      try {
        const apiKeyRaw = apiKeyInput ? apiKeyInput.value.trim() : OPENROUTER_API_KEY;
        const normalizedApiKey = apiKeyRaw.replace(/^Bearer\s+/i, '').replace(/^['\"]|['\"]$/g, '').trim();
        const headers = { 'Content-Type': 'application/json' };
        if (normalizedApiKey && normalizedApiKey.length >= 10) {
          headers['Authorization'] = `Bearer ${normalizedApiKey}`;
        }

        const response = await fetch('https://openrouter.ai/api/v1/models', {
          method: 'GET',
          headers
        });

        if (!response.ok) {
          throw new Error(`Error API: ${response.status}`);
        }

        const payload = await response.json();
        const models = Array.isArray(payload && payload.data) ? payload.data : [];
        const exists = models.some(model => model && typeof model.id === 'string' && model.id.toLowerCase() === customModelId.toLowerCase());

        if (exists) {
          alert(`ID validada correctamente en OpenRouter:\n${customModelId}`);
        } else {
          alert(`No se encontró la ID \"${customModelId}\" en el catálogo de OpenRouter.`);
        }
      } catch (error) {
        console.error('No se pudo validar la ID de modelo en OpenRouter:', error);
        alert(`No se pudo validar la ID con OpenRouter.\n\n${error.message}`);
      } finally {
        customModelValidateBtn.disabled = false;
        customModelValidateBtn.style.opacity = '1';
        customModelValidateBtn.innerText = originalLabel;
      }
    };
  }
  
  if (customModelSaveBtn) {
    customModelSaveBtn.onclick = () => {
      const customModelId = getCustomModelDraft();
      const formatCheck = validateCustomModelFormat(customModelId);
      if (!formatCheck.valid) {
        alert(formatCheck.message);
        return;
      }

      applyCustomModelAsDefault(customModelId);
      markLocalDataModified();
      if (!currentChatId) {
        updateTopbarModel(defaultGlobalModel);
      }

      alert('Modelo personalizado guardado y aplicado por defecto.');
    };
  }

  if (customModelClearBtn) {
    customModelClearBtn.onclick = () => {
      const customStoredId = localStorage.getItem(CUSTOM_MODEL_STORAGE_KEY) || '';
      localStorage.removeItem(CUSTOM_MODEL_STORAGE_KEY);
      if (customStoredId) {
        markLocalDataModified();
      }
      if (customModelInput) customModelInput.value = '';

      if (selectedDraft === customStoredId) {
        selectedDraft = DEFAULT_MODEL_FALLBACK;
      }

      options.forEach(opt => {
        opt.classList.toggle('selected', opt.getAttribute('data-model') === selectedDraft);
      });

      if (defaultGlobalModel === customStoredId) {
        defaultGlobalModel = selectedDraft || DEFAULT_MODEL_FALLBACK;
        localStorage.setItem('axiom_model', defaultGlobalModel);
        markLocalDataModified();
        if (!currentChatId) {
          updateTopbarModel(defaultGlobalModel);
        }
      }

      alert('Modelo personalizado eliminado.');
    };
  }
  
  const closeModal = () => {
    modal.style.display = 'none';
    options.forEach(opt => opt.onclick = null);
    themeOptions.forEach(opt => opt.onclick = null);
    if (customModelInput) customModelInput.oninput = null;
    if (cloudPasswordInput) cloudPasswordInput.onkeydown = null;
    if (importFileInput) importFileInput.onchange = null;
    if (cloudUnlockBtn) cloudUnlockBtn.onclick = null;
    if (cloudBackupBtn) cloudBackupBtn.onclick = null;
    if (cloudRestoreBtn) cloudRestoreBtn.onclick = null;
    if (customModelValidateBtn) customModelValidateBtn.onclick = null;
    if (customModelSaveBtn) customModelSaveBtn.onclick = null;
    if (customModelClearBtn) customModelClearBtn.onclick = null;
  };
  
  cancelBtn.onclick = closeModal;
  
  saveBtn.onclick = () => {
    const previousApiKey = OPENROUTER_API_KEY;
    const previousModel = defaultGlobalModel;
    const previousTheme = currentTheme;

    if (apiKeyInput) {
      OPENROUTER_API_KEY = apiKeyInput.value.trim();
      localStorage.setItem('axiom_api_key', OPENROUTER_API_KEY);
    }

    const customModelDraft = getCustomModelDraft();
    const shouldApplyCustom = customModelDraft && !hasPresetSelection();
    if (shouldApplyCustom) {
      const formatCheck = validateCustomModelFormat(customModelDraft);
      if (!formatCheck.valid) {
        alert(formatCheck.message);
        return;
      }
      applyCustomModelAsDefault(customModelDraft);
    } else {
      defaultGlobalModel = selectedDraft;
      localStorage.setItem('axiom_model', defaultGlobalModel);
    }

    currentTheme = themeDraft;
    localStorage.setItem('axiom_theme', currentTheme);
    applyTheme(currentTheme);

    const hasLocalChanges = previousApiKey !== OPENROUTER_API_KEY
      || previousModel !== defaultGlobalModel
      || previousTheme !== currentTheme;
    if (hasLocalChanges) {
      markLocalDataModified();
    }
    
    // Si estamos en la pantalla vacía de bienvenida (Fantasma), 
    // actualizar el badge inmediatamente para el inminente chat.
    if (!currentChatId) {
      updateTopbarModel(defaultGlobalModel);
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
      const isActive = currentProjectViewId === project.id;
      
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
      // Crear nuevo chat y asignarlo al proyecto
      createNewChat();
      // Tras crear el primer mensaje, assignChatToProject se llamará en sendMessage
      // Guardamos el projectId pendiente para asignarlo al primer chat creado
      window._pendingProjectId = projectId;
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
    el.innerHTML = renderLocalMarkdown(msg.content);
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
  
  // Si existe el typing, insertarlo antes de él. Si no, al final.
  const typing = document.getElementById('active-typing');
  if (typing) {
    messagesContainer.insertBefore(el, typing);
  } else {
    messagesContainer.appendChild(el);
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

    return `${actor}\n${body}`;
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
  let text = input.value.trim();
  const files = inputEl ? inputEl.getFiles() : [];
  const toolData = inputEl ? inputEl.getToolData() : null;

  // Validar herramienta Escenarios
  if (toolData && toolData.tool === 'escenarios' && !toolData.valid) {
    alert(toolData.reason || 'Debes completar escenario y todas las opciones.');
    return;
  }

  if (!text && files.length === 0 && !toolData) return;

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
    input.disabled = true;
    try {
      for (let file of files) {
        if (file.type.startsWith('image/')) {
          // Validar si el modelo soporta visión
          if (activeModel.includes('mistral') || activeModel.includes('liquid')) {
            alert(`El modelo actual (${activeModel}) es un modelo text-only puro y no está programado para Visión Artificial.\n\nPor favor usa un modelo multimodal en los Ajustes del Sistema para enviar imágenes.`);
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
      alert("Ocurrió un error al procesar los archivos:\n" + e.message);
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

  if (!OPENROUTER_API_KEY || OPENROUTER_API_KEY.length < 10) {
    alert("¡Autorización Requerida!\n\nPor favor, configura tu API Key de OpenRouter en los Ajustes del Sistema antes de iniciar transmisiones.");
    openSettingsModal();
    return;
  }

  input.disabled = false;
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
  
    chatHistory.unshift({
      id: currentChatId,
      title: "Nueva conversación",
      date: new Date().toISOString(),
      model: defaultGlobalModel,
      messages: []
    });
    
    // El CTA acaba de morir, limpiamos el contenedor para inyectar tu mensaje
    const messagesContainer = document.getElementById('messages');
    if (messagesContainer) messagesContainer.innerHTML = '';
  }

  // Añadir al estado
  let userMessage = { role: 'user', content: text };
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
    // Rebanamos la realidad: Destruimos todo lo que existía desde tu antiguo mensaje hacia adelante
    currentMessages = currentMessages.slice(0, index);
    
    // Inyectamos el nuevo mensaje
    currentMessages.push({ role: 'user', content: newContent });
    
    updateCurrentChat();
    renderCurrentChat(); // Al igual que regenerar, renderizamos un lienzo borrado a partir de aquí
    
    await generateAIResponse();
  }
}

async function generateAIResponse() {
  const messagesContainer = document.getElementById('messages');
  
  // Bloquear input
  isGenerating = true;
  const input = document.getElementById('chatInput');
  input.disabled = true;
  document.getElementById('sendBtn').style.opacity = '0.5';

  // Mostrar typing indicator
  const typingEl = document.createElement('chat-typing');
  typingEl.id = 'active-typing';
  messagesContainer.appendChild(typingEl);
  document.getElementById('active-typing').style.display = 'flex';
  scrollToBottom();

  try {
    // Preparar payload fusionando la condición del sistema con el primer mensaje del usuario
    // (Liquid LFM y otros modelos MoE estrictos rechazarán la petición con un error 530 si usamos role: "system")
    const systemInstruction = 'Eres AXIOM. IMPORTANTE: Si el usuario te pide explícitamente "cambiar de título" o "renombrar la conversación", responde amablemente e incluye obligatoriamente la etiqueta secreta <<RENAME: Nuevo Nombre>> al final de tu mensaje. ABSOLUTAMENTE PROHIBIDO imprimir la etiqueta <<RENAME:...>> si el usuario NO te pide cambiar el título de la conversación.';
    
    // Resolver modelo en uso o legado dinámico 
    const isPhantom = !currentChatId;
    const currentChat = isPhantom ? null : chatHistory.find(c => c.id === currentChatId);
    const activeModel = currentChat ? (currentChat.model || defaultGlobalModel) : defaultGlobalModel;
    
    // Algoritmo analítico de restricción
    let maxWordsContext = activeModel === "mistralai/mistral-small-2603" ? 120000 : 16000;
    const contextoInteligente = getTruncatedContext(currentMessages, maxWordsContext);
    
    let apiMessages = contextoInteligente.map(m => {
      let mappedMsg = { role: m.role === 'ai' ? 'assistant' : 'user' };

      const getScenarioOptionLabel = (idx) => {
        let value = idx;
        let label = '';
        do {
          label = String.fromCharCode(65 + (value % 26)) + label;
          value = Math.floor(value / 26) - 1;
        } while (value >= 0);
        return label;
      };
      
      let baseText = m.content;
      if (m.scenarioTool) {
         const st = m.scenarioTool;
         const options = Array.isArray(st.options) && st.options.length > 0
           ? st.options
           : [st.optionA, st.optionB].filter(Boolean);
         const optionsBlock = options
           .map((opt, idx) => `[OPCION ${getScenarioOptionLabel(idx)}]: ${opt}`)
           .join('\n');
         baseText = `[ESCENARIO]: ${st.scenario || m.content}\n${optionsBlock}\n\nElige obligatoriamente UNA opcion. Prohibido ser neutral, ambiguo o decir "depende". Indica primero tu eleccion usando el formato "Opcion X" (X = letra elegida), luego justifica tu decision con argumentos concretos y explica por que las otras opciones son inferiores en este contexto.`;
      }
      if (m.ragContext) {
         // Concatena transparentemente el documento al texto primario solo para los ojos del LLM
         baseText += m.ragContext; 
      }
      
      // Chequeo Multimodal: Si el mensaje del estado local tiene imágenes, creamos un Content Array
      if (m.images && m.images.length > 0) {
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
      const sysPrefix = `[SYSTEM INSTRUCTION: ${systemInstruction}]\n\n`;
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
      apiMessages.unshift({ role: 'user', content: `[SYSTEM INSTRUCTION: ${systemInstruction}]`});
    }

    const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${OPENROUTER_API_KEY}`,
        "HTTP-Referer": window.location.href,
        "X-OpenRouter-Title": "AXIOM Intelligence",
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        model: activeModel,
        messages: apiMessages
      })
    });

    if (!response.ok) {
      throw new Error(`Error API: ${response.status}`);
    }

    const data = await response.json();
    
    if (!data.choices || !data.choices[0]) {
       throw new Error(data.error ? data.error.message : "Respuesta defectuosa: " + JSON.stringify(data));
    }
    
    let aiText = data.choices[0].message.content;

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

    // Guardar en estado e Inyectar en DOM atómicamente
    currentMessages.push({ role: 'ai', content: aiText });
    updateCurrentChat();
    appendMessageToDOM(currentMessages[currentMessages.length - 1], currentMessages.length - 1);
    
  } catch (error) {
    console.error("Fallo la llamada a la API", error);
    currentMessages.push({ 
      role: 'ai', 
      content: `**Hubo un error al intentar contactar al modelo.**\n\n\`\`\`\n${error.message}\n\`\`\`\nVerifica que colocaste tu API Key.`
    });
    updateCurrentChat();
    appendMessageToDOM(currentMessages[currentMessages.length - 1], currentMessages.length - 1);
  } finally {
    isGenerating = false;
    input.disabled = false;
    document.getElementById('sendBtn').style.opacity = '1';
    
    // Activar el botón de exportación de la barra superior si acabamos de iniciar la sesión
    toggleExportButton(true);
    
    const typing = document.getElementById('active-typing');
    if (typing) typing.remove();
    
    input.focus();
  }
}

// ======================================
// MOTOR DE SEGURIDAD Y MEMORIA (WINDOW CONTEXT)
// ======================================
function getTruncatedContext(messages, maxWords) {
  let wordCount = 0;
  const truncatedMessages = [];
  
  // Recorriendo desde el presente hacia el pasado más profundo
  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i];
    // Estimación rápida de palabras (separadas por grupos de espacios)
    const count = (msg.content.match(/\\S+/g) || []).length;
    
    // Si metiendo al siguiente sobrepasamos el borde, cortamos
    if (wordCount + count > maxWords) {
      console.warn(`[AXIOM Memory Pacing] Límite interactivo superado. Ocultando mensajes pasados (Índices < ${i}) para evitar colapso de Tokens.`);
      break; 
    }
    
    wordCount += count;
    // Metemos "al inicio" de nuestro paquete temporal para que sigan el flujo real cronológico
    truncatedMessages.unshift(msg);
  }
  
  console.log(`[AXIOM Info] Ventana enviada: ${truncatedMessages.length} turnos (~${wordCount} / ${maxWords} palabras útiles).`);
  return truncatedMessages;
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
