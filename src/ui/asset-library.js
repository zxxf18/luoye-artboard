import { loadImage } from '../core/engine.js';
import { createAssetLists } from './asset-lists.js';
import { playfulIcon } from './playful-icons.js';

const assetCategories = [
  ['background', '彩色背景', 'forest'], ['sticker', '小伙伴', 'friend'],
  ['coloring', '涂色本', 'pen'], ['animation', '动画', 'butterfly'],
  ['frame', '相框', 'select'], ['paper', '纸样', 'paper'],
];
const fairyModes = [
  ['single', '单张图案', 'stamp'], ['static', '组合图案', 'friend'], ['dynamic', '会动图案', 'butterfly'],
];
const collectionNames = {
  'bg-space': '太空', 'bg-countryside': '田园', 'bg-underwater': '海底', 'bg-city': '城市',
  'bg-farm': '农场', 'bg-forest': '森林', 'bg-rivers': '河湖', 'bg-ocean': '海洋',
  'bg-animals': '动物', 'bg-weather': '天气', 'bg-road': '道路', 'bg-mall': '商场',
  'bg-outdoor-play': '室外', 'bg-indoor-play': '室内', 'bg-sports-pool': '健身', 'bg-school': '学校',
  vehicles: '交通工具', 'road-signs': '交通标志', frame: '相框', paper: '纸样', texture: '纹理',
  role0: '动物', role1: '海洋动物', role2: '飞鸟', role3: '植物', role4: '人物', role5: '物品', role6: '工具',
  anim0: '陆地动物', anim1: '海洋动物', anim2: '飞鸟', anim3: '人物', anim4: '物品与天气',
};
const collectionCoverIds = { 'road-signs': 'road-sign-v178-sign-crosswalk', role3: 'role3-60' };

function libraryPageSize() {
  const width = document.querySelector('.studio')?.clientWidth || 600;
  // The star uses its own column in each tile. Allow larger pictures as the
  // touch target grows on a wide screen.
  const cardWidth = Math.max(110, Math.min(184, window.innerWidth * .09));
  return Math.max(3, Math.floor((width - 24) / cardWidth));
}

function librarySection(catalog, category, mode) {
  const all = catalog.filter(asset => category === 'coloring' ? asset.coloring :
    asset.category === category && !asset.coloring && (category !== 'fairy' || asset.fairyMode === mode));
  const collections = new Map();
  for (const asset of all) {
    if (!collections.has(asset.collection)) collections.set(asset.collection, []);
    collections.get(asset.collection).push(asset);
  }
  return { all, collections };
}

function restoredPage(location, size, selectedAssetId) {
  if (!location) return 0;
  const { items, page, pageSize } = location;
  if (pageSize === size) return page;
  // Keep the selected card (or the first visible card) in view after resizing.
  const start = page * pageSize;
  const selected = items.slice(start, start + pageSize).findIndex(asset => asset.id === selectedAssetId);
  return Math.floor((start + Math.max(0, selected)) / size);
}

function assetThumbnail(asset) {
  const img = document.createElement('img');
  img.alt = '';
  img.loading = 'lazy';
  img.decoding = 'async';
  img.src = asset.thumbnail || asset.src;
  return img;
}

function libraryButton(label, picture, onClick) {
  const button = document.createElement('button');
  button.innerHTML = playfulIcon(picture) + '<span>' + label + '</span>';
  button.onclick = onClick;
  return button;
}

function markLibraryChoice(buttons, key, value) {
  for (const button of buttons) {
    const pressed = String(button.dataset[key] === value);
    if (button.getAttribute('aria-pressed') !== pressed) button.setAttribute('aria-pressed', pressed);
  }
}

function createLibraryControls(turnPage, toggleShelf) {
  const pager = document.createElement('div');
  pager.id = 'library-pagination';
  const previous = libraryButton('上一页', 'undo', () => turnPage(-1));
  const next = libraryButton('下一页', 'redo', () => turnPage(1));
  previous.dataset.pageAction = 'previous';
  next.dataset.pageAction = 'next';
  previous.setAttribute('aria-label', '上一页');
  next.setAttribute('aria-label', '下一页');
  const count = document.createElement('span');
  count.setAttribute('aria-live', 'polite');
  const shelves = [['favorites', '我的收藏', 'favorite'], ['recent', '最近用过', 'recent']].map(([key, label, icon]) => {
    const button = libraryButton(label, icon, () => toggleShelf(key));
    button.dataset.shelf = key;
    button.setAttribute('aria-label', label);
    button.setAttribute('aria-controls', 'asset-grid');
    button.title = label;
    return button;
  });
  pager.append(previous, count, next, ...shelves);
  const instruction = document.createElement('div');
  instruction.id = 'library-instruction';
  document.querySelector('.classic-parameters').append(pager, instruction);

  let instructionCategory;
  return function update(page, pages, total, category, shelf) {
    previous.disabled = page === 0;
    next.disabled = page === pages - 1;
    count.textContent = `${page + 1} / ${pages} · ${total} 个`;
    markLibraryChoice(shelves, 'shelf', shelf);
    document.getElementById('asset-count').textContent = `${total} 个灵感`;
    if (instructionCategory === category) return;
    instructionCategory = category;
    const [picture, hint] = category === 'coloring' ? ['fill', '拿起油漆桶，给小故事涂上颜色'] :
      category === 'fairy' ? ['stamp', '选好图案，拖一拖就能连续画'] : ['forest', '选一个喜欢的图案，放进你的画里'];
    instruction.innerHTML = playfulIcon(picture) + '<span>' + hint + '</span>';
  };
}

export function mountAssetLibrary({ catalog, engine, run, setTool, toast, storage }) {
  const categories = document.getElementById('categories');
  const groups = document.getElementById('library-groups');
  const grid = document.getElementById('asset-grid');
  const sections = new Map();
  const lists = new Map();
  const fairyCache = new Map();
  let selectedAssetId = '';
  let galleryCategory = 'background';
  let stampRequest = 0;
  let current, updateControls, resizeTimer;

  function listsFor(category) {
    const fairy = category === 'fairy';
    const surface = fairy ? 'fairy' : 'gallery';
    if (!lists.has(surface)) {
      const assets = catalog.filter(asset => asset.category !== 'texture' && (asset.category === 'fairy') === fairy);
      lists.set(surface, createAssetLists(assets, surface, storage));
    }
    return lists.get(surface);
  }

  async function fairyGroups(asset) {
    if (fairyCache.has(asset.id)) return fairyCache.get(asset.id);
    const decoded = await Promise.all(asset.fairyGroups.map(async group => ({
      ...group, frames: await Promise.all(group.frames.map(loadImage)),
    })));
    fairyCache.set(asset.id, decoded);
    if (fairyCache.size > 2) fairyCache.delete(fairyCache.keys().next().value);
    return decoded;
  }

  function selectAsset(id) {
    selectedAssetId = id;
    markLibraryChoice(grid.querySelectorAll('[data-asset-id]'), 'assetId', id);
  }

  async function addAsset(asset) {
    engine.end();
    if (asset.fairyGroups) {
      const request = ++stampRequest;
      const decoded = await fairyGroups(asset);
      // Leaving a mode cancels this choice even if the child has since returned.
      if (request !== stampRequest) return;
      engine.setFairyGroups(decoded, asset.fairyMode, asset.fairyBehavior);
      engine.stampName = asset.name;
      document.body.dataset.fairyMode = asset.fairyMode;
      setTool('stamp');
      toast(asset.name + '：调好大小，在画纸上拖一拖');
    } else {
      await engine.addAsset(asset);
      const backdrop = ['background', 'paper', 'texture'].includes(asset.category);
      setTool(backdrop || asset.category === 'frame' ? 'pen' : 'move');
      toast(`${asset.name} ${backdrop ? '已换好，画里的小伙伴都还在' : '来到画里了'}`);
    }
    const saved = listsFor(asset.category);
    saved.remember(asset.id);
    selectAsset(asset.id);
    // A picture can finish loading after the child has opened Recents.
    // Leave existing cards in place while they're being tapped.
    if (current.shelf === 'recent' && saved === listsFor(current.category) && !current.items.includes(asset)) {
      showShelf('recent', 0);
    }
  }

  function syncStar(star, asset, saved) {
    const active = saved.isFavorite(asset.id);
    if (star.getAttribute('aria-pressed') === String(active)) return;
    star.setAttribute('aria-pressed', active);
    star.title = (active ? '取消收藏：' : '收藏：') + asset.name;
  }

  function syncLists(event) {
    for (const saved of lists.values()) {
      if (!saved.refresh(event.key) || saved !== listsFor(current.category)) continue;
      if (current.shelf) {
        const items = saved.items(current.shelf);
        const changed = items.length !== current.items.length || items.some((asset, index) =>
          current.shelf === 'recent' ? !current.items.includes(asset) : current.items[index] !== asset);
        if (changed) {
          render({ ...current, items });
          continue;
        }
      }
      // Update the visible stars even when the drawer is closed. Reopening
      // the same page reuses these buttons and their decoded thumbnails.
      const start = current.page * current.pageSize;
      for (let i = 0; i < grid.children.length; i++) {
        const star = grid.children[i].querySelector('.asset-favorite');
        if (star) syncStar(star, current.items[start + i], saved);
      }
    }
  }

  function favoriteButton(asset, index) {
    const saved = listsFor(asset.category);
    const star = document.createElement('button');
    star.className = 'asset-favorite';
    star.innerHTML = playfulIcon('favorite');
    star.setAttribute('aria-label', '收藏：' + asset.name);
    star.onclick = () => {
      saved.setFavorite(asset.id, star.getAttribute('aria-pressed') !== 'true');
      if (current.shelf !== 'favorites') return syncStar(star, asset, saved);
      const focus = document.activeElement === star;
      showShelf('favorites', current.page);
      if (focus) {
        const neighbor = grid.children[Math.min(index, grid.children.length - 1)];
        (neighbor.querySelector('.asset-favorite') || neighbor).focus({ preventScroll: true });
      }
    };
    syncStar(star, asset, saved);
    return star;
  }

  function assetCard(asset, index) {
    const tile = document.createElement('div');
    tile.className = 'asset-tile';
    const button = document.createElement('button');
    button.className = 'asset';
    button.title = asset.name;
    button.dataset.assetId = asset.id;
    button.setAttribute('aria-label', `加入${asset.name}`);
    button.setAttribute('aria-pressed', selectedAssetId === asset.id);
    const label = document.createElement('span');
    label.textContent = asset.name;
    button.append(assetThumbnail(asset), label);
    button.onclick = () => run(() => addAsset(asset));
    // Keep the star and the drawing action as independent keyboard targets.
    tile.append(button, favoriteButton(asset, index));
    return tile;
  }

  function fairyButton([mode, label, picture]) {
    const button = libraryButton(label, picture, () => {
      document.body.dataset.fairyMode = mode;
      setTool('stamp');
      show('fairy');
    });
    button.className = 'subtool-card';
    button.dataset.fairyMode = mode;
    return button;
  }

  function collectionButtons(category, { all, collections }) {
    if (collections.size < 2) return [];
    const keys = [...collections.keys()].sort((a, b) => Number(a === 'road-signs') - Number(b === 'road-signs'));
    return ['', ...keys].map(key => {
      const assets = key ? collections.get(key) : all;
      const sample = assets.find(asset => asset.id === collectionCoverIds[key]) || assets[0];
      const button = document.createElement('button');
      button.className = 'subtool-card';
      button.dataset.collection = key;
      const label = document.createElement('span');
      label.textContent = key ? (collectionNames[key] || key) : '全部图案';
      button.append(assetThumbnail(sample), label);
      button.onclick = () => show(category, key, 0);
      return button;
    });
  }

  function turnPage(delta) {
    if (current.shelf) return render({ ...current, page: current.page + delta });
    show(current.category, current.collection, current.page + delta);
  }

  function toggleShelf(shelf) {
    if (shelf === current.shelf) show(current.category);
    else showShelf(shelf, 0);
  }

  function showShelf(shelf, page) {
    // A snapshot keeps recent cards in place while the child taps or pages.
    const items = listsFor(current.category).items(shelf);
    render({ ...current, items, page, shelf });
  }

  function show(category, collection, page) {
    const fairy = category === 'fairy';
    const mode = fairy ? document.body.dataset.fairyMode || 'single' : '';
    const key = fairy ? 'fairy-' + mode : category;
    if (!sections.has(key)) sections.set(key, librarySection(catalog, category, mode));
    const section = sections.get(key);
    const pageSize = libraryPageSize();
    collection ??= section.location?.collection ?? '';
    page ??= restoredPage(section.location, pageSize, selectedAssetId);
    const items = collection ? section.collections.get(collection) || [] : section.all;
    if (current?.category !== category) {
      document.body.dataset.librarySurface = fairy ? 'fairy' : 'gallery';
      groups.replaceChildren(...(fairy ? fairyModes.map(fairyButton) : collectionButtons(category, section)));
    }
    const heading = document.querySelector('.classic-left>h2');
    if (heading && document.body.classList.contains('library-open')) heading.textContent = fairy ? '我的魔法袋' : '找一找图案';
    render({ category, mode, collection, page, pageSize, items });
    section.location = current;
    if (!fairy) galleryCategory = category;
  }

  function render({ category, mode, collection, page, pageSize, items, shelf }) {
    const fairy = category === 'fairy';
    const pages = Math.max(1, Math.ceil(items.length / pageSize));
    page = Math.max(0, Math.min(page, pages - 1));
    markLibraryChoice(categories.children, 'category', shelf ? null : category);
    markLibraryChoice(groups.children, fairy ? 'fairyMode' : 'collection', shelf ? null : fairy ? mode : collection);
    if (current?.items === items && current.page === page && current.pageSize === pageSize) return;
    if (current?.mode !== mode || current?.shelf !== shelf) stampRequest++;
    current = { category, mode, collection, page, pageSize, items, shelf };

    // The mobile shelf moves these nodes as soon as the opening event returns.
    updateControls ??= createLibraryControls(turnPage, toggleShelf);
    updateControls(page, pages, items.length, shelf && !fairy ? 'gallery' : category, shelf);
    grid.style.setProperty('--shelf-columns', pageSize);
    if (shelf && !items.length) {
      const hint = shelf === 'favorites' ? '点亮图案上的星星就能收藏，去挑一挑' : '用过的图案会出现在这里，去挑一挑';
      const back = libraryButton(hint, shelf === 'favorites' ? 'favorite' : 'recent', () => show(category));
      back.className = 'asset-empty';
      grid.replaceChildren(back);
      return;
    }
    const start = page * pageSize;
    grid.replaceChildren(...items.slice(start, start + pageSize).map(assetCard));
  }

  function queueResize() {
    if (!current || !document.body.classList.contains('library-open')) return;
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      if (!document.body.classList.contains('library-open')) return;
      if (!current.shelf) return show(current.category);
      const pageSize = libraryPageSize();
      render({ ...current, pageSize, page: restoredPage(current, pageSize, selectedAssetId) });
    }, 100);
  }

  for (const [category, label, picture] of assetCategories) {
    const button = libraryButton(label, picture, () => show(category));
    button.dataset.category = category;
    categories.append(button);
  }
  window.addEventListener('resize', queueResize);
  window.addEventListener('storage', syncLists);
  document.addEventListener('uisizechange', queueResize);
  document.addEventListener('toolchange', () => {
    if (document.getElementById('painting').dataset.tool !== 'stamp') stampRequest++;
  });
  document.addEventListener('fairymodechange', () => show('fairy'));
  document.addEventListener('openfairy', () => show('fairy'));
  document.addEventListener('opengallery', () => show(galleryCategory));
  return { clearSelection: () => selectAsset('') };
}
