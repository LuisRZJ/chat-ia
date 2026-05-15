const crypto = require('crypto');

const BACKUP_KEYS = [
  'axiom_api_key',
  'axiom_model',
  'axiom_custom_model',
  'axiom_theme',
  'axiom_chats',
  'axiom_projects',
];

const BACKUP_DEFAULTS = {
  axiom_api_key: '',
  axiom_model: '',
  axiom_custom_model: '',
  axiom_theme: 'auto',
  axiom_chats: '[]',
  axiom_projects: '[]',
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

function normalizeBackupData(rawData) {
  const normalized = {};

  BACKUP_KEYS.forEach((key) => {
    const hasKey = rawData && Object.prototype.hasOwnProperty.call(rawData, key);
    const rawValue = hasKey ? rawData[key] : BACKUP_DEFAULTS[key];

    if (rawValue === null || rawValue === undefined) {
      normalized[key] = BACKUP_DEFAULTS[key];
      return;
    }

    normalized[key] = String(rawValue);
  });

  return normalized;
}

function computeChecksum(data) {
  const serialized = stableStringify(data);
  const digest = crypto.createHash('sha256').update(serialized).digest('hex');
  return `sha256-${digest}`;
}

function buildBackupPayload(rawData) {
  const data = normalizeBackupData(rawData);
  return {
    version: 1,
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

  const normalizedData = normalizeBackupData(parsed.data);
  const expectedChecksum = computeChecksum(normalizedData);
  if (parsed.checksum !== expectedChecksum) {
    throw new Error('Checksum invalido en el respaldo remoto.');
  }

  return {
    version: Number(parsed.version) || 1,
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
