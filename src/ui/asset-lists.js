// The gallery and magic bag have different actions, even when a sticker and a
// stamp share the same picture. Keep only the IDs for each surface on-device.
export function createAssetLists(assets, surface, storage) {
  const key = 'luoye-asset-lists-v1-' + surface;
  const catalog = new Map(assets.map(asset => [asset.id, asset]));
  const recentLimit = 24;
  let favorites = [], recent = [];
  if (!storage) { try { storage = globalThis.window?.localStorage; } catch {} }

  function validIds(list) {
    return Array.isArray(list) ? [...new Set(list.filter(id => catalog.has(id)))] : [];
  }

  function read() {
    if (!storage) return;
    try {
      const saved = JSON.parse(storage.getItem(key) || '{}');
      favorites = validIds(saved?.favorites);
      recent = validIds(saved?.recent).slice(0, recentLimit);
    } catch { /* Corrupt or unavailable storage must not block drawing. */ }
  }

  function save() {
    try {
      storage?.setItem(key, JSON.stringify({ favorites, recent }));
    } catch {
      // Keep using this session's list if the storage quota is exhausted.
      storage = null;
    }
  }

  read();
  return {
    isFavorite: id => favorites.includes(id),
    refresh(changedKey) {
      // localStorage.clear() sends a null key. A failed writer intentionally
      // stays on its in-memory copy, including when another window changes.
      if (!storage || (changedKey != null && changedKey !== key)) return false;
      read();
      return true;
    },
    items(shelf) {
      read();
      return (shelf === 'favorites' ? favorites : recent).map(id => catalog.get(id));
    },
    setFavorite(id, active) {
      if (!catalog.has(id)) return;
      // Another window may have already performed the same action.
      read();
      const index = favorites.indexOf(id);
      if (active === (index >= 0)) return;
      if (active) favorites.unshift(id);
      else favorites.splice(index, 1);
      save();
    },
    remember(id) {
      if (!catalog.has(id)) return;
      read();
      if (recent[0] === id) return;
      recent = [id, ...recent.filter(other => other !== id)].slice(0, recentLimit);
      save();
    },
  };
}
