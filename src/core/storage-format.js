import { PROJECT_FORMAT, PROJECT_VERSION } from './document.js';
// Drafts travel with the project document: one level, one bump.
export const DRAFT_STORAGE_VERSION = PROJECT_VERSION;

export function createDraftRecord(project, { id, revision = null, updatedAt = Date.now() } = {}) {
  return {
    storageVersion: DRAFT_STORAGE_VERSION,
    id: id || crypto.randomUUID(),
    revision: Number.isFinite(revision) ? revision : null,
    project,
    updatedAt,
  };
}

export function shouldSkipDraftWrite(current, revision) {
  return Number.isFinite(revision) && Number.isFinite(current?.revision) && current.revision === revision;
}

export function previousSessionId(record) {
  return `previous-session-${record?.id || record?.updatedAt || Date.now()}`;
}

export function galleryMetadata(item) {
  const { project, ...metadata } = item || {};
  return {
    ...metadata,
    storageVersion: DRAFT_STORAGE_VERSION,
    title: metadata.title || project?.title || '未命名作品',
  };
}

export function classifyStorageError(error) {
  if (error?.name === 'QuotaExceededError') return 'quota';
  if (error?.name === 'InvalidStateError' || error?.name === 'NotFoundError' || error?.name === 'VersionError') return 'unavailable';
  return 'unknown';
}

export function storageErrorMessage(error, operation = '保存') {
  switch (classifyStorageError(error)) {
    case 'quota': return `${operation}失败：本机存储空间不足，请清理旧作品后重试。`;
    case 'unavailable': return `${operation}失败：本机存储暂时不可用，请关闭其他画板窗口后重试。`;
    default: return `${operation}失败，请重试。`;
  }
}

// Old Android "save and exit" files contain the entire host message.
// Unwrap only that envelope at file import. The normal project validator and
// image limits still run in engine.restore, including for recovered files.
export function projectFromFile(raw) {
  if (raw && !Object.hasOwn(raw, 'format') && typeof raw.sessionId === 'string' &&
      Number.isSafeInteger(raw.revision) && raw.revision >= 0 &&
      typeof raw.png === 'string' && raw.png.startsWith('data:image/png;base64,') &&
      raw.project?.format === PROJECT_FORMAT) return raw.project;
  return raw;
}
