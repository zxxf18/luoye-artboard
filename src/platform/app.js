import { openDialog } from '../ui/dialog-focus.js';
import { hasUICopy, localizedUICopy, sourceUICopy } from '../ui/i18n.js';
import { makeCanvas, loadImage } from '../core/engine.js';
import { projectFromFile } from '../core/storage-format.js';
import { DrawingEngine } from '../core/drawing.js';
import { mountPaperGuide } from '../ui/paper-guide.js';
import { claimFirstVisit, showFirstVisit } from '../ui/first-visit.js';
import { mountLayerPanel } from '../ui/layer-panel.js';
import { mountGallery } from '../ui/gallery-ui.js';
import { mountAssetLibrary } from '../ui/asset-library.js';
import { mountRecorder } from '../ui/recorder-ui.js';
import { mountStudio } from '../ui/studio-ui.js';
import { draftSessionId, deliverFile, preserveDraft, readDraftsForRecovery, writeDraft, discardCurrentDraft, galleryList, galleryPut, galleryGet, galleryFallback, galleryTrash, writeRecordingDraft, readRecordingDraft } from '../platform/storage.js';
import { createCloseFlow } from './close-flow.js';
import { createDraftAutosave } from './draft-autosave.js';
import { createDrawingSession } from './drawing-session.js';
import { playfulIcon } from '../ui/playful-icons.js';
import { icon } from '../ui/icons.js';
import { mountClassic } from '../ui/classic-ui.js';
import { mountText } from '../ui/text-ui.js';
import { mountCreative } from '../ui/creative-ui.js';
import { mountMusic } from '../ui/music-ui.js';
import { createAudioPreferences } from '../ui/audio-preferences.js';
import { mountToolFeedback } from '../ui/tool-feedback.js';
import { mountDisplay } from '../ui/display-ui.js';
import { mountPlayfulControls } from '../ui/playful-controls.js';
import { mountMaterials } from '../ui/materials-ui.js';
import { mountAssist } from '../ui/assist-ui.js';
import { applyStoredTheme, mountTheme } from '../ui/theme-ui.js';
import { DEFAULT_BRUSH_SIZE } from '../core/brushes.js';
import { mountAnimationEditor } from '../ui/animation-editor.js';
import { mountPixelEditor } from '../ui/pixel-art.js';
import { mountDrawingTools, drawingToolHints } from './drawing-tools.js';
import { mountDrawingInput } from './drawing-input.js';

const $ = id => document.getElementById(id);
const catalog = window.LUOYE_ASSETS || [];
const offlineWeb = document.documentElement.dataset.offlineWeb === 'true';
const firstVisit = claimFirstVisit();
let offeredDraft = false;
let closeSnapshot = null;
let engine, assist, zoom = 1, busy = false, ready = false, theme;
const DEFAULT_TITLE = '我的奇妙世界';
let displayedDefaultTitle = DEFAULT_TITLE;
let usesDefaultDrawingTitle = true;
function isDefaultDrawingTitle() {
  return usesDefaultDrawingTitle && $('title').value === displayedDefaultTitle;
}
function currentTitle() {
  return isDefaultDrawingTitle() ? DEFAULT_TITLE : $('title').value.trim() || '我的画';
}
function setDrawingTitle(title) {
  usesDefaultDrawingTitle = title === DEFAULT_TITLE;
  $('title').value = usesDefaultDrawingTitle ? displayedDefaultTitle : title;
}
document.addEventListener('uilanguagechange', () => {
  usesDefaultDrawingTitle = isDefaultDrawingTitle();
  displayedDefaultTitle = localizedUICopy(DEFAULT_TITLE);
  if (usesDefaultDrawingTitle) setDrawingTitle(DEFAULT_TITLE);
});
const defaultSettings = {
  'eraser-mode': 'hard', 'eraser-shape': 'star', 'fill-mode': 'region',
  'selection-shape': 'rect', 'selection-mode': 'replace', geometry: 'line',
  'stroke-mode': 'free', tolerance: 20, 'paper-grain': 'none',
  'paper-grain-strength': 70, 'brush-ratio': 1,
  'fill-gradient': false, 'shape-filled': false, 'shape-dashed': false,
};
function timestampName(ext){const d=new Date(),pad=n=>String(n).padStart(2,'0');return `${localizedUICopy('落叶画板')}_${d.getFullYear()}${pad(d.getMonth()+1)}${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}.${ext}`;}

let noticeTimer;
function toast(message, { footerOnly = false } = {}) {
  const status = $('tool-hint');
  status.textContent = message;
  status.title = message;
  status.setAttribute('role', 'status');
  // Small screens hide the footer. Use the existing live region when the
  // footer is missing or the message cannot fit in a single line.
  const notice = $('toast');
  clearTimeout(noticeTimer);
  const clipped = !status.clientWidth || status.scrollWidth > status.clientWidth;
  notice.classList.toggle('visible', !footerOnly && clipped && !document.querySelector('dialog[open]'));
  if (!notice.classList.contains('visible')) return;
  notice.textContent = message;
  noticeTimer = setTimeout(() => notice.classList.remove('visible'), 5000);
}

function showSaveWarning(failed) {
  const button = $('save');
  button.toggleAttribute('data-warning', failed);
  button.title = failed ? '草稿未保存，请手动保存作品' : '保存作品';
  button.setAttribute('aria-label', button.title);
}

async function run(action) {
  if (busy) return;
  busy = true; document.body.setAttribute('aria-busy', 'true');
  try { return await action(); } catch (error) { toast(error.message && hasUICopy(error.message) ? error.message : '操作没有完成，请重试。'); if(error.name!=='AbortError')console.error(error); }
  finally { busy = false; document.body.removeAttribute('aria-busy'); }
}
function bind(id, action) { $(id).addEventListener('click', () => run(action)); }
function layoutCanvas() {
  const viewport = $('viewport'), style = getComputedStyle(viewport);
  const availableWidth = viewport.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
  const availableHeight = viewport.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
  const fit = Math.min(availableWidth / engine.width, availableHeight / engine.height);
  $('sheet').style.width = `${Math.max(10, engine.width * fit * zoom)}px`;
  $('sheet').style.height = `${Math.max(10, engine.height * fit * zoom)}px`;
  $('sheet').style.aspectRatio = `${engine.width}/${engine.height}`;
  viewport.style.justifyContent = zoom > 1 ? 'flex-start' : 'center'; viewport.style.alignItems = zoom > 1 ? 'flex-start' : 'center';
  $('zoom-value').textContent = zoom === 1 ? '已适配' : `${Math.round(zoom * 100)}%`;
}
const drawingSession = createDrawingSession({
  currentTitle,
  onEdit() {
    $('save-state').textContent = '正在保留这份想象…';
    autosave.schedule();
  },
});
let paperWidth, paperHeight, paperGuide, layerPanel, classic;
function changed() {
  if (!engine) return;
  if (paperWidth !== engine.width || paperHeight !== engine.height) {
    paperWidth = engine.width;
    paperHeight = engine.height;
    assist?.sync?.();
    layoutCanvas();
    $('canvas-size').textContent = `${paperWidth} × ${paperHeight}`;
  }
  if ($('painting').dataset.tool === 'scratch') classic?.syncScratch(engine.layers.find(layer => layer.role === 'scratch')?.scratchStyle);
  paperGuide?.edited();
  drawingSession.changed();
  $('undo').disabled = !engine.history.past.length && !paperGuide?.canRecover;
  $('redo').disabled = !engine.history.future.length;
  layerPanel?.render();
}
const autosave = createDraftAutosave({
  revision: () => drawingSession.revision,
  drawing: () => input.active,
  snapshot: () => engine.serialize(currentTitle()),
  write: writeDraft,
  onSaved() {
    showSaveWarning(false);
    $('save-state').textContent = offlineWeb ? '草稿已保存在此设备' : '草稿已临时保留 · 退出时可选择保存';
  },
  onError() {
    showSaveWarning(true);
    $('save-state').textContent = '草稿未保存，请手动保存作品';
    toast(sourceUICopy($('save-state')));
  },
});

function showDialog(id) { const dialog = $(id); dialog.returnValue = ''; openDialog(dialog); }

for (const element of document.querySelectorAll('[data-icon]')) element.insertAdjacentHTML('afterbegin', icon(element.dataset.icon));
engine = new DrawingEngine($('painting'), changed);
engine.paperMode = true;
engine.asyncEffects = true;
engine.notice = toast;
changed();
const tools = mountDrawingTools({
  engine, toast,
  finishInput: () => input.finish(),
  switchPenSettings: (from, to) => classic.switchPenSettings(from, to),
  onToolChange: tool => studio.toolChanged(tool),
});
const { getTool, setTool, getColor, setColor } = tools;
const studio = mountStudio({ engine, run, toast, setTool, getTool, getColor, changed, storage: { deliverFile } });
const recorder=mountRecorder({engine,run,toast,getColor,getTitle:currentTitle,storage:{deliverFile,writeRecordingDraft,readRecordingDraft}});
function setOpenedDrawingTitle(title) {
  setDrawingTitle(title);
  changed();
  drawingSession.markSaved();
}
const gallery = mountGallery({
  engine, run, toast, getTitle: currentTitle, setTitle: setOpenedDrawingTitle,
  storage: {
    galleryList, galleryPut, galleryGet, galleryFallback, galleryTrash,
    writeDraft: project => writeDraft(project, { revision: drawingSession.revision }),
  },
});
applyStoredTheme();
let animationEditor, pixelEditor;
function openAnimationEditor() {
  animationEditor ??= mountAnimationEditor({
    setTool, engine, run, toast,
    getColor,
    getSecondaryColor: () => $('background-color')?.value || '#ffffff',
  });
  animationEditor.open();
}
function openPixelEditor() {
  pixelEditor ??= mountPixelEditor({ engine, run, toast, getColor, pickColor: classic.pickCustom, setTool });
  pixelEditor.open();
}
classic = mountClassic({
  setTool,
  getColor,
  setColor,
  clearAnimations: () => run(() => engine.clearAnimated()),
  features: { animation: openAnimationEditor, pixel: openPixelEditor },
});
layerPanel = mountLayerPanel({ engine, bind, run, isBusy: () => busy });
theme = mountTheme();
assist=mountAssist({engine,toast});
document.addEventListener('toolchange', () => {
  if (getTool() === 'scratch') classic.syncScratch(engine.layers.find(layer => layer.role === 'scratch')?.scratchStyle);
});
document.addEventListener('scratch-reset', () => run(() => {
  input.finish();
  engine.resetScratchCard();
}));
document.addEventListener('scratch-remove', () => run(() => {
  input.finish();
  if (engine.removeScratchCard()) toast('刮刮画已去掉，画面恢复原样；想再玩点「重新覆盖」', { footerOnly: true });
}));
document.addEventListener('scratch-style-change', event => run(() => {
  input.finish();
  engine.setScratchStyle(event.detail);
}));
const assetLibrary = mountAssetLibrary({ catalog, engine, run, setTool, toast });
const selectionReset=document.createElement('button');selectionReset.id='selection-reset';selectionReset.hidden=true;selectionReset.innerHTML=playfulIcon('select')+'<span>已选中画面<br>点这里取消圈选</span>';selectionReset.onclick=()=>{engine.clearSelection();toast('圈选已取消，整张画纸都可以画了');};document.querySelector('.left-actions').prepend(selectionReset);
engine.onSelectionChange=()=>{selectionReset.hidden=!engine.selection;};

const styledText=mountText({engine,run,toast,getColor,setTool});
const creative=mountCreative({engine,run,toast,getColor,setTool,getTool});
const audioPreferences=createAudioPreferences(window.LUOYE_MUSIC_TRACKS.length);
mountMusic({run,toast,preferences:audioPreferences});
const materials=mountMaterials({engine,run,toast,getColor});
mountDisplay();
mountPlayfulControls();
mountToolFeedback(audioPreferences);
const input = mountDrawingInput({
  engine, tools, run, toast, isBusy: () => busy, onRelease: autosave.release,
  studio, creative, materials, assist, classic, styledText, layerPanel,
});
let canvasLayoutFrame;new ResizeObserver(()=>{cancelAnimationFrame(canvasLayoutFrame);canvasLayoutFrame=requestAnimationFrame(layoutCanvas);}).observe($('viewport'));
function editDrawingTitle() {
  usesDefaultDrawingTitle = false;
  changed();
}
$('title').addEventListener('input', editDrawingTitle);
$('title').addEventListener('change', () => {
  // Native menu commands may commit a title without sending input events.
  if (usesDefaultDrawingTitle && !isDefaultDrawingTitle()) editDrawingTitle();
});
bind('undo', () => {
  if (paperGuide.canRecover && !engine.gesture && !engine.path) return paperGuide.recover();
  engine.undo();
});
bind('redo', () => engine.redo());
bind('zoom-out', () => { zoom = Math.max(.5, zoom / 1.25); layoutCanvas(); });
bind('zoom-in', () => { zoom = Math.min(4, zoom * 1.25); layoutCanvas(); });
bind('fit', () => { zoom = 1; layoutCanvas(); });
function returnToPaper() {
  zoom = 1;
  layoutCanvas();
  assetLibrary.clearSelection();
  setTool('pen');
  $('mode-board').click();
}

paperGuide = mountPaperGuide({
  painting: $('painting'),
  undo: $('undo'),
  backup: gallery.backup,
  load: galleryGet,
  reset(width, height) {
    engine.reset(width, height);
    setDrawingTitle(DEFAULT_TITLE);
    returnToPaper();
    changed();
  },
  async restore(project) {
    setDrawingTitle(await engine.restore(project));
    returnToPaper();
    changed();
    toast('作品打开了，接着画吧');
  },
});

async function newBlank(width = engine.width, height = engine.height) {
  input.finish();
  await paperGuide.newPaper(width, height);
  if (paperGuide.canRecover) toast('已新建空白画纸，旧作已保留在画夹', { footerOnly: true });
}
function resetSettings() {
  $('background-color').value = '#ffffff';
  $('pixel-pen-level').value = $('pixel-pen-level').defaultValue;
  $('pixel-pen-level').dispatchEvent(new Event('input', { bubbles: true }));
  for (const [id, value] of Object.entries(defaultSettings)) {
    const control = $(id);
    if (!control) continue;
    if (typeof value === 'boolean') control.checked = value;
    else control.value = value;
    control.dispatchEvent(new Event('change', { bubbles: true }));
    control.dispatchEvent(new Event('input', { bubbles: true }));
  }

  $('brush').value = 'pencil';
  setTool('pen');
  $('size').value = DEFAULT_BRUSH_SIZE;
  $('opacity').value = 100;
  for (const id of ['size', 'opacity']) $(id).dispatchEvent(new Event('input', { bubbles: true }));
  setColor('#000000');
  assist?.reset?.();
  theme?.reset?.();
  zoom = 1;
  layoutCanvas();
  try { localStorage.removeItem('luoye-ui-size'); } catch {}
  document.body.style.removeProperty('--u');
  document.dispatchEvent(new Event('uisizechange'));
  document.dispatchEvent(new Event('controlschange'));
  toast('设置已恢复初始状态');
}

bind('new', () => newBlank());
bind('new-quick', () => newBlank());
bind('paper-size-open', () => {
  input.finish();
  const preset = $('preset');
  preset.value = `${engine.width},${engine.height}`;
  if (!preset.value) preset.selectedIndex = 0;
  document.dispatchEvent(new Event('controlschange'));
  showDialog('new-dialog');
});
if ($('reset-settings')) bind('reset-settings', resetSettings);
$('new-dialog').addEventListener('close', event => {
  if (event.target !== $('new-dialog') || event.target.returnValue !== 'create') return;
  const [width, height] = $('preset').value.split(',').map(Number);
  run(() => newBlank(width, height));
});
bind('save', async () => {
  input.finish();
  const title = currentTitle(), savingRevision = drawingSession.revision;
  const project = await engine.serialize(title);
  const name = title === DEFAULT_TITLE || !title ? timestampName('luoyex') : `${title}.luoyex`;
  const result = await deliverFile(name, 'application/json', JSON.stringify(project));
  if (result === '文件已保存') drawingSession.markSaved(savingRevision, title);
  if (result !== '已取消保存' && savingRevision === drawingSession.revision) showSaveWarning(false);
  toast(result);
});
bind('export', () => showDialog('export-dialog'));
$('export-dialog').addEventListener('close', () => run(async () => {
  if ($('export-dialog').returnValue !== 'export') return;
  input.finish();
  const format = $('export-format').value;
  const canvas = makeCanvas(engine.width, engine.height);
  engine.paint(canvas.getContext('2d'));
  const extension = format === 'png' ? 'png' : 'jpg';
  const title = $('title').value.trim();
  const name = title && title !== DEFAULT_TITLE ? `${title}_.${extension}` : timestampName(extension);
  const mime = 'image/' + format;
  toast(await deliverFile(name, mime, canvas.toDataURL(mime, .92)));
}));
bind('open', () => $('file-input').click());
bind('import-image', () => $('image-input').click());
$('file-input').onchange = event => run(async () => {
  const file = event.target.files[0]; event.target.value = ''; if (!file) return;
  if (file.size > 128 * 1024 * 1024) throw new Error('工程超过当前支持的 128 MiB 上限。');
  const data = projectFromFile(JSON.parse(await file.text()));
  await gallery.backup();
  input.finish();
  setOpenedDrawingTitle(await engine.restore(data));
  toast('作品打开了，接着画吧');
});
$('image-input').onchange = event => run(async () => {
  const file = event.target.files[0]; event.target.value = ''; if (!file) return;
  if (file.size > 30 * 1024 * 1024 || !['image/png','image/jpeg','image/webp','image/bmp','image/x-ms-bmp'].includes(file.type)) throw new Error('请选择 30 MiB 以内的 PNG、JPG、WebP 或 BMP 图片。');
  const previousTool = getTool();
  const url = URL.createObjectURL(file);
  try { const image = await loadImage(url); if (image.width > 4096 || image.height > 4096 || image.width * image.height > 8_388_608) throw new Error('图片过大，请先缩小到 4096 边长／8 百万像素以内。'); await engine.addAsset({ name: file.name.slice(0, 100), src: url, category: 'sticker' }); setTool(previousTool); }
  finally { URL.revokeObjectURL(url); }
});
// Keep drawing gestures, but suppress the embedded browser's reload menu.
document.addEventListener('contextmenu', event => event.preventDefault());
if (offlineWeb) document.addEventListener('visibilitychange', () => {
  if (!ready || document.visibilityState !== 'hidden') return;
  input.finish();
  autosave.flush();
  recorder.flush().catch(error => toast(error.message));
});
document.addEventListener('keydown', event => {
  if (busy || event.target.matches('input,select,textarea') || document.querySelector('dialog[open]')) return;
  if(event.key==='Enter'&&engine.path){event.preventDefault();run(()=>engine.finishPath());return;}
  if (event.key === 'Escape') { input.cancel(); return; }
  if (event.metaKey || event.ctrlKey) {
    if (event.key.toLowerCase() === 'z') { event.preventDefault(); event.shiftKey ? engine.redo() : $('undo').click(); }
    if (event.key.toLowerCase() === 'y') { event.preventDefault(); engine.redo(); }
    if (event.key.toLowerCase() === 's') { event.preventDefault(); $('save').click(); }
    if (event.key.toLowerCase() === 'o') { event.preventDefault(); $('open').click(); }
  }
});
async function flushDrawing(includeRecording) {
  if (busy) throw new Error('请先完成当前操作');
  busy = true;
  try {
    input.finish();
    engine.finishPath(true);
    await autosave.cancel();
    const revision = drawingSession.revision;
    if (closeSnapshot?.revision !== revision) {
      const png = engine.exportPNG();
      const project = await engine.serialize(currentTitle());
      closeSnapshot = { sessionId: draftSessionId, revision, project, png };
    }
    await writeDraft(closeSnapshot.project, { revision });
    if (includeRecording) await recorder.flush();
    return closeSnapshot;
  } finally {
    busy = false;
  }
}
window.LUOYEFlushBeforeClose = () => flushDrawing(true);

const closeDialog = document.createElement('dialog');
closeDialog.id = 'close-dialog';
window.LUOYEPerformance=()=>({...engine.metrics,layers:engine.layers.length,sprites:engine.layers.reduce((n,l)=>n+(l.sprites?.length||0),0),decodedPixels:engine.scenePixels()});
closeDialog.innerHTML='<form method="dialog"><h2>把这幅画留下来吗？</h2><p>这幅画还有没保存的修改。保存后会放在「图片／落叶画板作品」。</p><div class="dialog-actions"><button value="save">'+playfulIcon('save')+'保存并退出</button><button value="discard">'+playfulIcon('eraser')+'不保存退出</button><button value="cancel">'+playfulIcon('pencil')+'继续画画</button></div></form>';
document.body.append(closeDialog);
window.LUOYERequestClose = createCloseFlow({
  hasChanges: drawingSession.hasChanges,
  ensureRecordingSaved() {
    input.finish();
    return recorder.ensureSavedForClose();
  },
  ask: () => new Promise(resolve => {
    closeDialog.returnValue = 'cancel';
    closeDialog.addEventListener('close', () => resolve(closeDialog.returnValue), { once: true });
    openDialog(closeDialog);
  }),
  save: () => flushDrawing(false),
  async discard() {
    if (busy) throw new Error('请先完成当前操作');
    busy = true;
    try {
      input.finish();
      await autosave.cancel();
      await recorder.cancelPendingSave();
      await discardCurrentDraft();
      drawingSession.markSaved();
    } finally {
      busy = false;
    }
  },
});
// The base HTML is intentionally hidden until the classic UI has replaced it.
// This prevents the old shell from flashing during module startup while keeping
// its dimensions available for the first layout pass.
document.body.classList.remove('app-loading');
async function recoverOfflineDraft() {
  const drafts = await readDraftsForRecovery();
  if (!drafts.length) return;
  offeredDraft = true;
  const dialog = $('recover-dialog');
  const choice = await new Promise(resolve => {
    dialog.addEventListener('close', () => resolve(dialog.returnValue), { once: true });
    showDialog('recover-dialog');
  });
  if (choice !== 'recover') {
    await preserveDraft();
    toast('旧草稿已保留在「我的画夹」');
    return;
  }
  for (const [index, project] of drafts.entries()) {
    try {
      setDrawingTitle(await engine.restore(project));
      $('save-state').textContent = index === 0 ? '已恢复上次草稿' : '已恢复上一份可用草稿';
      toast(sourceUICopy($('save-state')));
      return;
    } catch {
      // A damaged newer copy can still leave a usable older snapshot.
    }
  }
  $('save-state').textContent = '无法恢复草稿，原稿已保留';
  toast(sourceUICopy($('save-state')));
}
async function initialize() {
  if (offlineWeb) {
    busy = true;
    document.body.setAttribute('aria-busy', 'true');
  }
  try {
    const opening = drawingSession.initialize({ offlineWeb, preserveDraft, recoverOfflineDraft });
    // Desktop windows already accept strokes while old drafts move to the
    // gallery. Enable the native close guard as soon as the baseline exists.
    if (!offlineWeb) markEditorReady();
    await opening;
  } catch {
    $('save-state').textContent = offlineWeb ? '草稿读取失败，可手动保存作品' : '可手动保存作品';
    if (offlineWeb) toast(sourceUICopy($('save-state')));
  } finally {
    if (offlineWeb) {
      busy = false;
      document.body.removeAttribute('aria-busy');
      markEditorReady();
    }
  }
}

function markEditorReady() {
  ready = true;
  document.body.dataset.appReady = 'true';
  window.webkit?.messageHandlers?.ready?.postMessage({
    width: engine.width, height: engine.height, assets: catalog.length,
    brushes: $('brush').options.length, effects: studio.effectCount, tools: Object.keys(drawingToolHints),
    version: window.LUOYE_VERSION || '开发版', classicUnits: 14, toolPages: 3, textStyles: 10,
    musicTracks: 20, darkroomGroups: 7, proceduralFractals: 3, nortonThumbnailPresets: 20,
    fairyFrames: catalog.reduce((count, asset) => count + (asset.fairyGroups?.reduce(
      (frames, group) => frames + group.frames.length, 0) || 0), 0),
  });
  if (firstVisit && !offeredDraft) showFirstVisit();
}

const macMenu = window.webkit?.messageHandlers?.menuState;
if (macMenu) {
  const commands = new Set([
    'about-open', 'more-open', 'ui-language-choose', 'new-quick', 'open', 'save', 'gallery', 'export',
    'undo', 'redo', 'cut', 'copy', 'paste', 'select-all', 'zoom-in', 'zoom-out', 'fit',
  ]);
  const textCommands = new Set(['undo', 'redo', 'cut', 'copy', 'paste', 'select-all']);
  const textInput = 'textarea, input:not([type]), input:is([type="text"], [type="number"], [type="search"], [type="email"], [type="url"], [type="tel"], [type="password"])';
  const editingText = () => Boolean(document.activeElement?.matches(textInput) || document.activeElement?.isContentEditable);
  const blocked = () => busy || Boolean(document.querySelector('dialog[open]'));

  window.LUOYEPerformMenuCommand = command => {
    // Return true to let AppKit edit text using its normal responder chain.
    if (textCommands.has(command) && editingText()) return true;
    if (ready && !blocked() && commands.has(command)) $(command)?.click();
    return false;
  };

  let previous;
  function publishMenuState() {
    const state = { blocked: blocked(), editingText: editingText(), canUndo: !$('undo').disabled, canRedo: !$('redo').disabled };
    if (previous && Object.keys(state).every(key => state[key] === previous[key])) return;
    previous = state;
    macMenu.postMessage(state);
  }
  for (const type of ['focusin', 'focusout']) document.addEventListener(type, () => queueMicrotask(publishMenuState));
  new MutationObserver(publishMenuState).observe(document.body, {
    subtree: true,
    attributes: true,
    attributeFilter: ['open', 'disabled', 'aria-busy'],
  });
  publishMenuState();
}
initialize();

const effectProgress=document.createElement('div');effectProgress.id='effect-progress';effectProgress.hidden=true;effectProgress.innerHTML='<span role="status">正在给画面变魔法…</span><button id="cancel-effect">取消这次效果</button>';document.querySelector('.canvas-topbar').append(effectProgress);
engine.onEffectProgress=active=>{effectProgress.hidden=!active;document.body.classList.toggle('processing-effect',active);};
$('cancel-effect').onclick=()=>{engine.effectCancelled=true;};
document.addEventListener('keydown',event=>{if(event.key==='Escape'&&engine.effectRunning){event.preventDefault();event.stopImmediatePropagation();engine.effectCancelled=true;}},true);

const objectControls=document.createElement('div');
objectControls.id='object-controls';
objectControls.hidden=true;
objectControls.innerHTML=`
  <div><strong id="object-caption"></strong><span>拖动它换位置</span></div>
  <button id="object-smaller" type="button" aria-label="缩小画里的小伙伴">${playfulIcon('shrink')}<span>变小</span></button>
  <button id="object-bigger" type="button" aria-label="放大画里的小伙伴">${playfulIcon('grow')}<span>变大</span></button>
  <button id="object-rotate" type="button" title="旋转 15 度" aria-label="旋转 15 度">${playfulIcon('rotate')}<span>旋转</span></button>`;
document.querySelector('.classic-parameters').append(objectControls);
for(const id of ['smaller','bigger','rotate']) $(`object-${id}`).onclick=()=>$(id).click();
function objectState(){
  const layer=engine.active;
  objectControls.hidden=getTool()!=='move'||!layer||$('smaller').disabled;
  if(layer) $('object-caption').textContent=layer.sprites?'调整这串动态图案':layer.name;
}
document.addEventListener('toolchange',objectState);document.addEventListener('objectchange',objectState);objectState();
