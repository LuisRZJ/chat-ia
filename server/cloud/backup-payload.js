const crypto = require('crypto');

const BACKUP_VERSION = 2;
const BACKUP_KEYS = [
  'axiom_model',
  'axiom_custom_model',
  'axiom_theme',
  'axiom_chats',
  'axiom_projects',
  'axiom_user_models',
  'axiom_extended_context',
  'axiom_extended_context_max',
];

const BACKUP_DEFAULTS = {
  axiom_model: '',
  axiom_custom_model: '',
  axiom_theme: 'auto',
  axiom_chats: '[]',
  axiom_projects: '[]',
  axiom_user_models: '[]',
  axiom_extended_context: '',
  axiom_extended_context_max: '4000',
};

function stableStringify(value) {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }

  if (Array.isArray(value)) {
    return `[${value.map((entry) => stableStringify(entry)).join(',')}]`;
  }

  const keys = Object.keys(value).sort();
  const mapped = keys.map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`);
  return `{${mapped.join(',')}}`;
}

function normalizeBackupData(rawData, keys = BACKUP_KEYS) {
  const normalized = {};

  keys.forEach((key) => {
    const hasKey = rawData && Object.prototype.hasOwnProperty.call(rawData, key);
    const rawValue = hasKey ? rawData[key] : undefined;
    normalized[key] = String(rawValue ?? BACKUP_DEFAULTS[key] ?? '');
  });

  return normalized;
}

// La clave antigua solo se lee para verificar los checksums del formato 1.
const legacyKeys = ['axiom_api_key', ...BACKUP_KEYS];
const legacyKeysWithoutContext = legacyKeys.filter(
  (key) => key !== 'axiom_extended_context' && key !== 'axiom_extended_context_max'
);
const LEGACY_BACKUP_KEY_SETS = [
  legacyKeys,
  legacyKeysWithoutContext,
  legacyKeysWithoutContext.filter((key) => key !== 'axiom_user_models'),
];

function computeChecksum(data) {
  const serialized = stableStringify(data);
  const digest = crypto.createHash('sha256').update(serialized).digest('hex');
  return `sha256-${digest}`;
}

function buildBackupPayload(rawData) {
  const data = normalizeBackupData(rawData);
  return {
    version: BACKUP_VERSION,
    source: 'axiom-web',
    modifiedAt: new Date().toISOString(),
    checksum: computeChecksum(data),
    data,
  };
}

function parseBackupPayload(content) {
  const parsed = typeof content === 'string' ? JSON.parse(content) : content;

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('El respaldo remoto no tiene un formato valido.');
  }

  if (!parsed.data || typeof parsed.data !== 'object' || Array.isArray(parsed.data)) {
    throw new Error('El respaldo remoto no contiene el bloque de datos esperado.');
  }

  const version = Number(parsed.version) || 1;
  const checksumKeySets = version === 1 ? LEGACY_BACKUP_KEY_SETS : [BACKUP_KEYS];
  const checksumValid = checksumKeySets.some(
    (keys) => computeChecksum(normalizeBackupData(parsed.data, keys)) === parsed.checksum
  );
  if (!checksumValid) {
    throw new Error('Checksum invalido en el respaldo remoto.');
  }

  // La restauración solo recibe los campos actuales.
  const normalizedData = normalizeBackupData(parsed.data);

  return {
    version,
    source: parsed.source || 'axiom-web',
    modifiedAt: parsed.modifiedAt || null,
    checksum: parsed.checksum,
    data: normalizedData,
  };
}

module.exports = {
  BACKUP_DEFAULTS,
  BACKUP_KEYS,
  buildBackupPayload,
  parseBackupPayload,
};
