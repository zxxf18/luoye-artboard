import { openDialog } from '../ui/dialog-focus.js';
import { hasUICopy, localizedUICopy, sourceUICopy } from '../ui/i18n.js';
import { makeCanvas, loadImage } from '../core/engine.js';
import { projectFromFile } from '../core/storage-format.js';
import { DrawingEngine } from '../core/drawing.js';
import { mountPaperGuide } from '../ui/paper-guide.js';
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
import { DEFAULT_BRUSH_SIZE, usesPixelPen } from '../core/brushes.js';
import { mountAnimationEditor } from '../ui/animation-editor.js';
import { mountPixelEditor } from '../ui/pixel-art.js';
import { collectPointerSamples, createLatestFrameQueue, isHighFrequencyEraser } from '../core/input-sampling.js';
import { toUnifiedPointer } from '../core/pointer.js';
import { placeFractal } from '../ui/fractal-studio.js';

const $ = id => document.getElementById(id);
const catalog = window.LUOYE_ASSETS || [];
const offlineWeb = document.documentElement.dataset.offlineWeb === 'true';
const toolNames = { pen: '画笔', eraser: '橡皮', fill: '油漆桶', move: '移动', line: '直线', rect: '矩形', ellipse: '椭圆', text: '文字', picker: '取色', select:'选区', magic:'魔力棒', stamp:'印章', clone:'仿制',warp:'变形','board-filter':'滤镜',fractal:'分形',scratch:'刮刮画' };
const hints = { pen: '拿起画笔，把想象画下来', eraser: '轻轻擦掉画纸上已有的笔迹', fill: '点击画纸里想填色的区域', move: '拖动当前图层，让小伙伴找到好位置', line: '按住拖动，画一条直线', rect: '按住拖动，画一个矩形', ellipse: '按住拖动，画一个椭圆', text: '点击画面，放上想说的话', picker: '点击画面，取一个喜欢的颜色', scratch:'在覆盖层上刮开一条路，看看下面的颜色' };
// 后续版本补充的工具提示并入同一张表，避免在 setTool 里层层覆盖。
const toolHints = { ...hints,
  select: '拖动圈选，可直接复制、剪切；切换工具会取消圈选',
  magic: '设置公差，点击选择颜色相连的区域',
  stamp: '选好图案和大小，在画纸上拖一拖',
  clone: 'Ctrl 点选仿制源，再拖动复制；也可用工具选项设置源点',
  polygon: '点击添加顶点／控制点，Enter 或双击完成，Esc 取消',
  bezier: '点击添加顶点／控制点，Enter 或双击完成，Esc 取消',
  warp: '推拉：拖动变形；缩放：点击或拖动。负速度用于反向变形',
  'board-filter': '在画纸上点击或拖动选定滤镜位置，松手应用',
  fractal: '点击画纸或底部按钮，选择分形样式与尺寸' };
let closeSnapshot=null;
let engine, tool = 'pen', color = '#000000', zoom = 1, busy = false, ready = false, theme;
const shapeTools=new Set(['line','triangle','rect','pentagon','hexagon','roundrect','ellipse','star','polygon','bezier']);
let shapeStyle={size:8,opacity:100};
let pointerId, studio, assist, stampTimer, stampSize = 160, hoverPoint;
let filterGesture;
const filterTarget=document.createElement('div');
filterTarget.className='filter-target';
filterTarget.hidden=true;
filterTarget.setAttribute('aria-hidden','true');
$('sheet').append(filterTarget);

function positionFilterTarget(point,rect){
  const x=Math.max(0,Math.min(engine.width,point.x)),y=Math.max(0,Math.min(engine.height,point.y));
  filterTarget.style.transform=`translate(${x/engine.width*rect.width}px,${y/engine.height*rect.height}px) translate(-50%,-50%)`;
  return {x,y};
}
function clearFilterTarget(){filterGesture=undefined;filterTarget.hidden=true;}

const warpFrameQueue=createLatestFrameQueue(point=>{if(pointerId!==undefined&&['warp','paper-warp'].includes(engine?.gesture?.kind))engine.update(point);});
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
function setCanvasCursor(){const canvas=$('painting');canvas.dataset.tool=tool;canvas.dataset.brush=$('brush')?.value||'pencil';}

let noticeTimer;
function toast(message) {
  const status = $('tool-hint');
  status.textContent = message;
  status.title = message;
  status.setAttribute('role', 'status');
  // Small screens hide the footer. Use the existing live region when the
  // footer is missing or the message cannot fit in a single line.
  const notice = $('toast');
  clearTimeout(noticeTimer);
  const clipped = !status.clientWidth || status.scrollWidth > status.clientWidth;
  notice.classList.toggle('visible', clipped && !document.querySelector('dialog[open]'));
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
function setTool(next) {
  clearInterval(stampTimer);
  warpFrameQueue.cancel();
  clearFilterTarget();
  releasePaintingPointer();
  engine?.end();
  if (engine) {
    engine.stampPreview = null;
    engine.render();
  }

  let createdCard = false;
  if (next === 'scratch' && tool !== 'scratch' && engine) {
    const hadCard = engine.layers.some(layer => layer.role === 'scratch');
    try { engine.prepareScratchCard(); }
    catch (error) { toast(error.message); return; }
    createdCard = !hadCard;
  }

  if (tool !== next) {
    if (engine?.path) engine.finishPath(true);
    engine?.clearSelection();
    if (shapeTools.has(tool) && !shapeTools.has(next)) {
      shapeStyle = { size: Number($('size').value), opacity: Number($('opacity').value) };
    }
    if (tool === 'stamp') {
      stampSize = Number($('size').value);
      engine.resetStampProgress();
    }
    classic.switchPenSettings(tool, next);
    if (next === 'stamp') {
      $('size').value = stampSize;
      $('size-value').textContent = stampSize;
    } else if (!shapeTools.has(tool) && shapeTools.has(next)) {
      $('size').value = shapeStyle.size;
      $('size-value').textContent = $('size').value;
      $('opacity').value = shapeStyle.opacity;
      $('opacity-value').textContent = $('opacity').value + '%';
    }
  }

  tool = next;
  setCanvasCursor();
  const hint = toolHints[tool] || '按住拖动，绘制选定的几何形状';
  $('tool-hint').textContent = hint;
  $('tool-hint').title = hint;
  for (const button of document.querySelectorAll('button[data-tool]')) {
    button.setAttribute('aria-pressed', button.dataset.tool === tool);
  }
  studio?.toolChanged(tool);
  document.dispatchEvent(new Event('toolchange'));
  if (createdCard) toast('盖上一层刮刮画：刮开能看到原来的画和背景；随时点「去掉刮刮画」完整恢复');
}
function setColor(next) { engine?.end(); color = next; $('color').value = next; for (const button of document.querySelectorAll('.swatch')) button.setAttribute('aria-pressed', button.dataset.color === next); document.dispatchEvent(new Event('palettechange')); }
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
function renderLayerList() {
  if (!$('layer-dialog')?.open) return;
  $('current-layer-name').textContent = '正在调整：' + engine.active.name;
  $('layer-opacity').value = engine.active.opacity * 100;
  const rows = document.createDocumentFragment();
  for (const layer of [...engine.layers].reverse()) {
    const row = document.createElement('div'); row.className = `layer-row ${layer.id === engine.activeId ? 'active' : ''}`;
    const thumb = makeCanvas(64, 42, false); thumb.className = 'layer-thumb';
    const fit = Math.min(64 / layer.width, 42 / layer.height), context = thumb.getContext('2d');
    context.drawImage(layer.canvas, (64 - layer.width * fit) / 2, (42 - layer.height * fit) / 2, layer.width * fit, layer.height * fit);
    for(const mask of [layer.eraseMask,layer.spriteClip])if(mask){context.globalCompositeOperation='destination-in';context.drawImage(mask,(64-layer.width*fit)/2,(42-layer.height*fit)/2,layer.width*fit,layer.height*fit);}
    const name = document.createElement('button'); name.className = 'layer-name'; name.innerHTML = ''; const caption = document.createElement('span'); caption.textContent = (layer.role === 'background' ? '画纸背景 · ' : '') + layer.name; name.append(thumb,caption); name.setAttribute('aria-pressed', layer.id === engine.activeId);
    name.disabled = ['scratch-base'].includes(layer.role);
    name.onclick = () => { if (busy || name.disabled) return; engine.activeId = layer.id; renderLayers(); document.dispatchEvent(new Event('controlschange')); };
    const eye = document.createElement('button'); eye.className = 'eye-button'; eye.innerHTML = icon(layer.visible ? 'eye' : 'hidden'); eye.setAttribute('aria-label', `${layer.visible ? '藏起来：' : '显示：'}${layer.name}`);
    eye.disabled = ['scratch','scratch-base'].includes(layer.role);
    eye.onclick = () => run(() => engine.setProperty(layer, 'visible', !layer.visible));
    eye.append(document.createTextNode(layer.visible ? '藏起来' : '显示')); row.append(name, eye); rows.append(row);
  }
  $('layer-list').replaceChildren(rows);
}
function renderLayers() {
  const count = $('layer-count');
  if (count.textContent !== String(engine.layers.length)) count.textContent = engine.layers.length;
  renderLayerList();
  const protectedLayer=['background','scratch','scratch-base'].includes(engine.active.role);
  $('smaller').disabled=$('bigger').disabled=protectedLayer;
  for(const id of ['rotate','mirror-x','mirror-y']) if($(id)) $(id).disabled=protectedLayer;
  $('undo').disabled = !engine.history.past.length && !paperGuide?.canRecover;
  $('redo').disabled = !engine.history.future.length;
  $('delete-layer').disabled = engine.layers.length < 2 || protectedLayer;
  $('layer-up').disabled = engine.active === engine.layers.at(-1) || protectedLayer;
  $('layer-down').disabled = engine.layers.indexOf(engine.active) === 0 || protectedLayer || ['background','scratch-base'].includes(engine.layers[engine.layers.indexOf(engine.active)-1]?.role);
  if($('move-selected-layer')) $('move-selected-layer').disabled = protectedLayer;
  document.dispatchEvent(new Event('objectchange'));
}
const drawingSession = createDrawingSession({
  currentTitle,
  onEdit() {
    $('save-state').textContent = '正在保留这份想象…';
    autosave.schedule();
  },
});
let paperWidth, paperHeight, paperGuide;
function changed() {
  if (!engine) return;
  if (paperWidth !== engine.width || paperHeight !== engine.height) {
    paperWidth = engine.width;
    paperHeight = engine.height;
    assist?.sync?.();
    layoutCanvas();
    $('canvas-size').textContent = `${paperWidth} × ${paperHeight}`;
  }
  paperGuide?.edited();
  drawingSession.changed();
  renderLayers();
}
const autosave = createDraftAutosave({
  revision: () => drawingSession.revision,
  drawing: () => pointerId !== undefined,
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

function releasePaintingPointer() {
  pointerId = undefined;
  autosave.release();
}
function showDialog(id) { const dialog = $(id); dialog.returnValue = ''; openDialog(dialog); }

for (const element of document.querySelectorAll('[data-icon]')) element.insertAdjacentHTML('afterbegin', icon(element.dataset.icon));
for (const [name, label] of Object.entries(toolNames)) {
  const button = document.createElement('button'); button.className = 'tool-button'; button.dataset.tool = name;
  button.setAttribute('aria-label', label); button.title = label; button.innerHTML = `${icon(name)}<span>${label}</span>`;
  button.onclick = () => { if (!busy) { engine.end(); setTool(name); } }; $('tools').append(button);
}
const palette = ['#000000','#285b49','#759667','#aeca96','#e0b24a','#ed9448','#d9715f','#cf6f83','#b398b7','#7694b9','#68a9ae','#ffffff'];
for (const swatch of palette) {
  const button = document.createElement('button'); button.className = 'swatch'; button.dataset.color = swatch;
  button.style.background = swatch; button.style.setProperty('--swatch', swatch); button.setAttribute('aria-label', `颜色 ${swatch}`);
  button.onclick = () => setColor(swatch); $('swatches').append(button);
}
engine = new DrawingEngine($('painting'), changed); engine.paperMode = true;engine.asyncEffects=true;engine.notice=toast; changed(); setTool('pen'); setColor(color);
studio = mountStudio({ engine, run, toast, setTool, getTool:()=>tool, getColor:()=>color, changed, storage:{deliverFile} });
const recorder=mountRecorder({engine,run,toast,getColor:()=>color,getTitle:currentTitle,storage:{deliverFile,writeRecordingDraft,readRecordingDraft}});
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
    getColor: () => color,
    getSecondaryColor: () => $('background-color')?.value || '#ffffff',
  });
  animationEditor.open();
}
function openPixelEditor() {
  pixelEditor ??= mountPixelEditor({ engine, run, toast, getColor: () => color, pickColor: classic.pickCustom, setTool });
  pixelEditor.open();
}
const classic = mountClassic({
  setTool,
  getColor: () => color,
  setColor,
  clearAnimations: () => run(() => engine.clearAnimated()),
  features: { animation: openAnimationEditor, pixel: openPixelEditor },
});
const layerDialog = $('layer-dialog');
new MutationObserver(() => {
  if (layerDialog.open) renderLayerList();
  else $('layer-list').replaceChildren();
}).observe(layerDialog, { attributes: true, attributeFilter: ['open'] });
theme = mountTheme();
assist=mountAssist({engine,toast});
document.addEventListener('scratch-reset', () => run(() => engine.resetScratchCard()));
document.addEventListener('scratch-remove', () => run(async () => {
  const removed = engine.removeScratchCard();
  if (removed) toast('刮刮画已去掉，画面恢复原样；想再玩点「重新覆盖」');
}));
document.addEventListener('scratch-style-change', event => run(() => {
  const cover = engine.setScratchStyle(event.detail || {});
  document.dispatchEvent(new CustomEvent('scratch-style-updated', { detail: cover?.scratchStyle || event.detail || {} }));
}));
const assetLibrary = mountAssetLibrary({ catalog, engine, run, setTool, toast });
const selectionReset=document.createElement('button');selectionReset.id='selection-reset';selectionReset.hidden=true;selectionReset.innerHTML=playfulIcon('select')+'<span>已选中画面<br>点这里取消圈选</span>';selectionReset.onclick=()=>{engine.clearSelection();toast('圈选已取消，整张画纸都可以画了');};document.querySelector('.left-actions').prepend(selectionReset);
engine.onSelectionChange=()=>{selectionReset.hidden=!engine.selection;};

const styledText=mountText({engine,run,toast,getColor:()=>color,setTool});
const creative=mountCreative({engine,run,toast,getColor:()=>color,setTool,getTool:()=>tool});
const audioPreferences=createAudioPreferences(window.LUOYE_MUSIC_TRACKS.length);
mountMusic({run,toast,preferences:audioPreferences});
const materials=mountMaterials({engine,run,toast,getColor:()=>color});
mountDisplay();
mountPlayfulControls();
mountToolFeedback(audioPreferences);
setCanvasCursor();
let canvasLayoutFrame;new ResizeObserver(()=>{cancelAnimationFrame(canvasLayoutFrame);canvasLayoutFrame=requestAnimationFrame(layoutCanvas);}).observe($('viewport'));
$('color').oninput = event => setColor(event.target.value);
$('size').oninput = () => { $('size-value').textContent = $('size').value; };
$('opacity').oninput = () => { $('opacity-value').textContent = `${$('opacity').value}%`; };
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
bind('add-layer', () => engine.addLayer(`画笔图层 ${engine.layers.length + 1}`));
bind('delete-layer', () => engine.removeActive()); bind('layer-up', () => engine.reorder(1)); bind('layer-down', () => engine.reorder(-1));
bind('rotate', () => engine.setProperty(engine.active, 'rotation', (engine.active.rotation + 15) % 360));
bind('mirror-x', () => engine.setProperty(engine.active, 'flipX', !engine.active.flipX));
bind('mirror-y', () => engine.setProperty(engine.active, 'flipY', !engine.active.flipY));
bind('smaller', () => engine.resizeActiveObject(1/1.15));
bind('bigger', () => engine.resizeActiveObject(1.15));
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
  finishDrawingInput();
  await paperGuide.newPaper(width, height);
  if (paperGuide.canRecover) toast('已新建空白画纸，旧作已保留在画夹');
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
  engine.end();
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
  engine.end();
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
  engine.end();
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
  engine.end();
  setOpenedDrawingTitle(await engine.restore(data));
  toast('作品打开了，接着画吧');
});
$('image-input').onchange = event => run(async () => {
  const file = event.target.files[0]; event.target.value = ''; if (!file) return;
  if (file.size > 30 * 1024 * 1024 || !['image/png','image/jpeg','image/webp','image/bmp','image/x-ms-bmp'].includes(file.type)) throw new Error('请选择 30 MiB 以内的 PNG、JPG、WebP 或 BMP 图片。');
  const previousTool=tool;
  const url = URL.createObjectURL(file);
  try { const image = await loadImage(url); if (image.width > 4096 || image.height > 4096 || image.width * image.height > 8_388_608) throw new Error('图片过大，请先缩小到 4096 边长／8 百万像素以内。'); await engine.addAsset({ name: file.name.slice(0, 100), src: url, category: 'sticker' }); setTool(previousTool); }
  finally { URL.revokeObjectURL(url); }
});
$('painting').addEventListener('pointerdown', event => {
  if (busy || pointerId !== undefined || event.button !== 0) return;
  $('toast').classList.remove('visible');
  event.preventDefault();
  $('painting').focus({ preventScroll: true });
  // Mouse, touch, Apple Pencil and Android stylus all enter as one unified
  // pointer record; the engine sees clean canvas coordinates, and pressure /
  // pointer type ride in the gesture options (recordings stay compact).
  const pointer = toUnifiedPointer(event, source => engine.point(source), 'down');
  const point = { x: pointer.x, y: pointer.y };
  if(tool==='clone'&&(event.ctrlKey||studio.pickingClone())){engine.setCloneSource(point);studio.clonePicked();toast('仿制源点已设定');return;}
  if(['polygon','bezier'].includes(tool)||(tool==='select'&&studio.options().selectionShape==='bezier')){try{if(tool!=='select'&&!engine.path)engine.ensureDrawingLayer();engine.addVertex(point,{tool:tool==='select'?'select-bezier':tool,color,size:Number($('size').value),opacity:Number($('opacity').value)/100,...studio.options(),...materials.options(),...assist.options()});}catch(e){toast(e.message);}return;}
  if (tool === 'picker') {
    const x = Math.max(0, Math.min(engine.width - 1, Math.floor(point.x))), y = Math.max(0, Math.min(engine.height - 1, Math.floor(point.y)));
    const composite=makeCanvas(engine.width,engine.height);engine.paint(composite.getContext('2d'));const pixel = composite.getContext('2d').getImageData(x, y, 1, 1).data;
    const picked='#'+[...pixel.slice(0,3)].map(n=>n.toString(16).padStart(2,'0')).join('');if(event.ctrlKey){$('background-color').value=picked;$('background-color').dispatchEvent(new Event('input'));}else setColor(picked);setTool('pen');return;
  }
  if (tool === 'text') { styledText.open(point); return; }
  if(tool==='fractal'){run(()=>{placeFractal(engine,point,{color});toast('分形已放到画纸上，可以移动和放大它');});return;}
  if(tool==='board-filter'){
    filterGesture=creative.options();
    pointerId=event.pointerId;
    $('painting').setPointerCapture(pointerId);
    filterTarget.style.width=`${filterGesture.radius*200/engine.width}%`;
    filterTarget.style.height=`${filterGesture.radius*200/engine.height}%`;
    positionFilterTarget(point,$('painting').getBoundingClientRect());
    filterTarget.hidden=false;
    return;
  }
  try {
    if(tool==='move'){
      const hit=engine.pickLayer(point);
      if(!hit){toast('请点住画里的小伙伴或笔迹来移动，背景会留在最下面');return;}
      engine.activeId=hit.id;renderLayers();
    }
    if ((tool === 'pen') || (tool === 'stamp' && engine.fairyMode !== 'dynamic') || ['line','triangle','rect','pentagon','hexagon','roundrect','ellipse','star'].includes(tool)) engine.ensureDrawingLayer(tool==='stamp'?'魔法袋笔迹':'我的画笔');
    engine.begin(point, { tool, color, size: classic.strokeSize(), opacity: Number($('opacity').value) / 100, brush: $('brush').value, pointerType: pointer.pointerType, pressure: pointer.pressure, ...studio.options(),...creative.options(),...materials.options(),...assist.options() });
    if (engine.gesture) { pointerId = event.pointerId; $('painting').setPointerCapture(pointerId); if(tool==='stamp') stampTimer=setInterval(()=>engine.repeatStamp(),160); }
  } catch (error) { toast(error.message); }
});
$('painting').addEventListener('dblclick',()=>run(()=>engine.finishPath()));
// Keep drawing gestures, but suppress the embedded browser's reload menu.
document.addEventListener('contextmenu',event=>event.preventDefault());
function previewStamp(point) {
  hoverPoint=point;
  const next=tool==='stamp'&&engine.stampImages?.length&&point?{point,size:Number($('size').value)}:null,previous=engine.stampPreview;
  // 预览没有变化就不要重绘：悬停移动时的全量合成会让 WebView 来不及
  // 应答光标查询，指针在移动中闪回系统箭头。
  if(previous===next||(previous&&next&&previous.point.x===next.point.x&&previous.point.y===next.point.y&&previous.size===next.size))return;
  engine.stampPreview=next;engine.render();
}
$('size').addEventListener('input',()=>previewStamp(hoverPoint));
function updatePaintingPointer(event,{preview=true}={}){
  // Coalesced touch samples share one layout rectangle. Reading it once per
  // pointer event avoids repeated getBoundingClientRect calls on tablets.
  const rect=$('painting').getBoundingClientRect();if(preview)previewStamp(engine.point(event,rect));
  if (event.pointerId !== pointerId) return;
  if(filterGesture){positionFilterTarget(engine.point(event,rect),rect);return;}
  const highFrequency=isHighFrequencyEraser(engine.gesture?.options),warpGesture=['warp','paper-warp'].includes(engine.gesture?.kind);
  // Once raw events are observed, pointermove may expose the same history in
  // its coalesced list, sometimes in an older order. Consume only its current
  // point so a soft eraser cannot erase the same area twice or briefly move
  // backwards along the stroke.
  // Coalesced micro-steps are pointless for the warp smudge — each dab already
  // carries the full displacement — and multiplying ~250px pixel warps per
  // frame pegs the CPU. Consume only the freshest sample for it.
  const latestOnly=engine.gesture?.rawPointerSampling||warpGesture;
  const samples=latestOnly?[event]:collectPointerSamples(event,highFrequency);
  for(const sample of samples){const move=toUnifiedPointer(sample, source => engine.point(source, rect), 'move');if(warpGesture)warpFrameQueue.enqueue({x:move.x,y:move.y});else engine.update({x:move.x,y:move.y});}
}
$('painting').addEventListener('pointermove', event => updatePaintingPointer(event));
// Pointermove stays the path for every tool. Raw samples are an additive
// stream for the two continuous erasers only, so fast eraser drags connect
// into solid strokes without raising the event rate of brushes or shapes.
$('painting').addEventListener('pointerrawupdate', event => {
  if (event.pointerId !== pointerId || !isHighFrequencyEraser(engine.gesture?.options)) return;
  engine.gesture.rawPointerSampling = true;
  updatePaintingPointer(event, { preview: false });
});
$('painting').addEventListener('pointerleave',()=>previewStamp(null));
function finishPointer(event) {
  if(event.pointerId!==pointerId)return;
  clearInterval(stampTimer);
  if(filterGesture){
    const options=filterGesture;
    const rect=$('painting').getBoundingClientRect();
    const point=event.type==='pointerup'?positionFilterTarget(engine.point(event,rect),rect):null;
    clearFilterTarget();
    releasePaintingPointer();
    if(point)run(()=>engine.applyBoardFilter(options.filterKind,{...options,...point}));
    return;
  }
  const cancelled=event.type==='pointercancel';
  try{
    if(cancelled)warpFrameQueue.cancel();
    else warpFrameQueue.flush();
    if(event.type==='pointerup'&&engine.gesture&&usesPixelPen(engine.gesture.options))
      updatePaintingPointer(event,{preview:false});
    engine.end(cancelled);
  }finally{releasePaintingPointer();}
}
$('painting').addEventListener('pointerup',finishPointer);$('painting').addEventListener('pointercancel',finishPointer);$('painting').addEventListener('lostpointercapture',finishPointer);
function finishDrawingInput() {
  clearInterval(stampTimer);
  clearFilterTarget();
  warpFrameQueue.flush();
  engine.end();
  releasePaintingPointer();
  previewStamp(null);
}
window.addEventListener('blur', finishDrawingInput);
if (offlineWeb) document.addEventListener('visibilitychange', () => {
  if (!ready || document.visibilityState !== 'hidden') return;
  finishDrawingInput();
  autosave.flush();
  recorder.flush().catch(error => toast(error.message));
});
document.addEventListener('keydown', event => {
  if (busy || event.target.matches('input,select,textarea') || document.querySelector('dialog[open]')) return;
  if(event.key==='Enter'&&engine.path){event.preventDefault();run(()=>engine.finishPath());return;}
  if (event.key === 'Escape') { clearInterval(stampTimer); clearFilterTarget(); warpFrameQueue.cancel(); previewStamp(null); engine.finishPath(true);engine.end(true); releasePaintingPointer(); return; }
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
    finishDrawingInput();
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
    finishDrawingInput();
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
      finishDrawingInput();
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
    brushes: $('brush').options.length, effects: studio.effectCount, tools: Object.keys(toolNames),
    version: window.LUOYE_VERSION || '开发版', classicUnits: 14, toolPages: 3, textStyles: 10,
    musicTracks: 20, darkroomGroups: 7, proceduralFractals: 3, nortonThumbnailPresets: 20,
    fairyFrames: catalog.reduce((count, asset) => count + (asset.fairyGroups?.reduce(
      (frames, group) => frames + group.frames.length, 0) || 0), 0),
  });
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
  objectControls.hidden=tool!=='move'||!layer||$('smaller').disabled;
  if(layer) $('object-caption').textContent=layer.sprites?'调整这串动态图案':layer.name;
}
document.addEventListener('toolchange',objectState);document.addEventListener('objectchange',objectState);objectState();
