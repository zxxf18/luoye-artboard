// The gallery and magic bag have different actions, even when a sticker and a
// stamp share the same picture. Keep only the IDs for each surface on-device.
export function createRecentAssets(assets, surface, storage) {
  const key = 'luoye-asset-lists-v1-' + surface;
  const catalog = new Map(assets.map(asset => [asset.id, asset]));
  const recentLimit = 24;
  let recent = [];
  if (!storage) { try { storage = globalThis.window?.localStorage; } catch {} }

  function read() {
    if (!storage) return;
    try {
      const saved = JSON.parse(storage.getItem(key) || '{}');
      const ids = Array.isArray(saved?.recent) ? saved.recent : [];
      recent = [...new Set(ids.filter(id => catalog.has(id)))].slice(0, recentLimit);
      return saved;
    } catch {
      // Do not overwrite data we could not read. Keep this session in memory.
      storage = null;
    }
  }

  return {
    affectedBy(changedKey) {
      // localStorage.clear() sends a null key.
      return !!storage && (changedKey == null || changedKey === key);
    },
    items() {
      read();
      return recent.map(id => catalog.get(id));
    },
    remember(id) {
      if (!catalog.has(id)) return;
      const saved = read();
      if (recent[0] === id) return;
      recent = [id, ...recent.filter(other => other !== id)].slice(0, recentLimit);
      try {
        // Older versions share this key. Preserve their fields on every write.
        storage?.setItem(key, JSON.stringify({ ...saved, recent }));
      } catch {
        storage = null;
      }
    },
  };
}
