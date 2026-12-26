import { bundledImageSource } from './bundled-images.js';
import { drawPaperFrame } from './frame.js';
import { seededRandom } from './pixels.js';
import { History, SCRATCH_BASE_MODES, fitInside, floodFill, toLayerPoint, validateProject, MAX_LAYERS, MAX_PROJECT_SPRITES } from './core.js';
import { documentHeader } from './document.js';
import { OperationLog, nextOperationId, operationTypeForTool } from './operations.js';

export function makeCanvas(width, height, readback = true) {
  const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height;
  // Offscreen layers are read for every history tile; choose a stable readback path.
  canvas.getContext('2d', {willReadFrequently:readback});
  return canvas;
}

const IMAGE_CACHE_MAX_PIXELS = 8_388_608;
const IMAGE_CACHE_MAX_ENTRIES = 48;
const imageCache = new Map();
const imageLoads = new Map();
let imageCachePixels = 0;
function imageCacheKey(src) {
  return typeof src === 'string' && /^(?:assets|classic)\//.test(src) ? src : null;
}
function rememberImage(key, image) {
  const width = Number(image.naturalWidth || image.width) || 0;
  const height = Number(image.naturalHeight || image.height) || 0;
  const pixels = width * height;
  if (!pixels || pixels > IMAGE_CACHE_MAX_PIXELS) return;
  const previous = imageCache.get(key);
  if (previous) imageCachePixels -= previous.pixels;
  imageCache.delete(key); imageCache.set(key, { image, pixels }); imageCachePixels += pixels;
  while ((imageCache.size > IMAGE_CACHE_MAX_ENTRIES || imageCachePixels > IMAGE_CACHE_MAX_PIXELS) && imageCache.size) {
    const oldestKey = imageCache.keys().next().value;
    const oldest = imageCache.get(oldestKey);
    imageCache.delete(oldestKey); imageCachePixels -= oldest.pixels;
  }
}
export function clearImageCache() { imageCache.clear(); imageCachePixels = 0; }

export async function loadImage(src) {
  const key = imageCacheKey(src);
  const cached = key && imageCache.get(key);
  if (cached) { imageCache.delete(key); imageCache.set(key, cached); return cached.image; }
  const pending = imageLoads.get(src);
  if (pending) return pending;
  const task = bundledImageSource(src).then(source => new Promise((resolve, reject) => {
    const image = new Image(); image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('图片无法读取，请检查素材或文件。')); image.src = globalThis.LUOYE_IMAGE_DATA?.[src] || source;
  }));
  imageLoads.set(src, task);
  try { const image = await task; if (key) rememberImage(key, image); return image; }
  finally { if (imageLoads.get(src) === task) imageLoads.delete(src); }
}

function canvasPNG(canvas){
  return new Promise((resolve,reject)=>canvas.toBlob(blob=>{
    if(!blob){reject(new Error('图片编码失败，请重试保存。'));return;}
    const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(reader.error);reader.readAsDataURL(blob);
  },'image/png'));
}
// Animation frame resources are immutable; edits replace frames. A weak cache
// avoids encoding the same resource on every autosave without retaining old art.
const animationFrameExports=new WeakMap();
// Small stamps reuse a prescaled frame. Bound the cache independently of the
// document; original frames remain the source for large/zoomed/exported art.
const stampFrames=new WeakMap(),stampLRU=new Set();let stampCachePixels=0;
function sizedStampFrame(frame,size){
  if(size>=Math.max(frame.width,frame.height))return frame;
  const width=Math.max(1,Math.ceil(frame.width*size/Math.max(frame.width,frame.height))),height=Math.max(1,Math.ceil(frame.height*size/Math.max(frame.width,frame.height))),key=width+'x'+height;
  let sizes=stampFrames.get(frame);if(!sizes){sizes=new Map();stampFrames.set(frame,sizes);}
  let entry=sizes.get(key);
  if(!entry){
    const pixels=width*height;if(pixels>4_000_000)return frame;
    while(stampCachePixels+pixels>8_000_000&&stampLRU.size){const old=stampLRU.values().next().value;stampLRU.delete(old);old.sizes.delete(old.key);stampCachePixels-=old.pixels;}
    const canvas=makeCanvas(width,height,false),ctx=canvas.getContext('2d');ctx.imageSmoothingQuality='high';ctx.drawImage(frame,0,0,width,height);
    entry={canvas,pixels,sizes,key};sizes.set(key,entry);stampCachePixels+=pixels;
  }
  stampLRU.delete(entry);stampLRU.add(entry);return entry.canvas;
}
function framePNG(frame,width=frame.width,height=frame.height){
  let sizes=animationFrameExports.get(frame);if(!sizes){sizes=new Map();animationFrameExports.set(frame,sizes);}
  const key=width+'x'+height;let value=sizes.get(key);
  if(!value){const canvas=makeCanvas(width,height);canvas.getContext('2d').drawImage(frame,0,0,width,height);value=canvasPNG(canvas).catch(error=>{sizes.delete(key);throw error;});sizes.set(key,value);}
  return value;
}

export const SCRATCH_DEFAULTS = Object.freeze({
  color: '#162346', secondaryColor: '#44366f', baseMode: 'rainbow',
  baseColor: '#fffdf8', baseSecondaryColor: '',
});
const LEGACY_SCRATCH_DEFAULTS = { ...SCRATCH_DEFAULTS, color: '#c99559', secondaryColor: '#f0d49f', baseMode: 'solid' };
const LEGACY_SCRATCH_RAINBOW = ['#ff6b6b', '#ffb347', '#ffe66d', '#8bd17c', '#67c5e8', '#8d8de8', '#d18bd5'];
export const SCRATCH_GRADIENTS = Object.freeze({
  rainbow: ['#ff538d', '#ff8842', '#ffdf49', '#abed56', '#28e7bb', '#48cfff', '#9285ff', '#fa77db'],
  aurora: ['#66a2ff', '#48e4ed', '#62ffbd', '#deff91', '#69f8e9', '#77b3ff', '#bc8dff'],
  sunset: ['#ff6975', '#ffae45', '#ffef80', '#ffb086', '#ff77ae', '#d882ff'],
});

export function scratchStyle(options = {}, legacy = false) {
  const defaults = legacy ? LEGACY_SCRATCH_DEFAULTS : SCRATCH_DEFAULTS;
  const baseMode = options.baseMode ?? (options.baseColor ? 'solid' : defaults.baseMode);
  return {
    color: typeof options.color === 'string' && options.color.trim() ? options.color.trim() : defaults.color,
    secondaryColor: typeof options.secondaryColor === 'string' ? options.secondaryColor.trim() : defaults.secondaryColor,
    baseMode: SCRATCH_BASE_MODES.includes(baseMode) ? baseMode : 'solid',
    baseColor: typeof options.baseColor === 'string' && options.baseColor.trim() ? options.baseColor.trim() : defaults.baseColor,
    baseSecondaryColor: typeof options.baseSecondaryColor === 'string' ? options.baseSecondaryColor.trim() : '',
  };
}

function fillScratchPaper(ctx, width, height, colors) {
  if (colors.length > 1 && ctx.createLinearGradient) {
    const gradient = ctx.createLinearGradient(0, 0, width, height);
    colors.forEach((color, i) => gradient.addColorStop(i / (colors.length - 1), color));
    ctx.fillStyle = gradient;
  } else ctx.fillStyle = colors[0];
  ctx.fillRect(0, 0, width, height);
}

export function paintScratchBase(ctx, width, height, style = {}, legacy = false) {
  const base = scratchStyle(style, legacy);
  if (base.baseMode === 'transparent') return;
  const colors = legacy && base.baseMode === 'rainbow' ? LEGACY_SCRATCH_RAINBOW
    : SCRATCH_GRADIENTS[base.baseMode] ?? [base.baseColor, base.baseSecondaryColor].filter(Boolean);
  fillScratchPaper(ctx, width, height, colors);
}

// A small, deterministic paper tile keeps a new coat identical after reset
// or replay without allocating another full-sheet pixel buffer.
let scratchGrain;
function scratchGrainTile() {
  if (scratchGrain) return scratchGrain;
  const size = 192, tile = makeCanvas(size, size, false);
  const ctx = tile.getContext('2d'), random = seededRandom(702);
  for (const ink of ['rgba(255,255,255,.085)', 'rgba(0,0,45,.11)']) {
    ctx.fillStyle = ink;
    for (let i = 0; i < 1450; i++) {
      ctx.fillRect(Math.floor(random() * size), Math.floor(random() * size), random() > .85 ? 2 : 1, 1);
    }
  }
  scratchGrain = tile;
  return tile;
}

export function paintScratchCover(ctx, width, height, style = {}, legacy = false) {
  const { color, secondaryColor } = scratchStyle(style, legacy);
  fillScratchPaper(ctx, width, height, secondaryColor ? [color, secondaryColor] : [color]);
  // User-picked flat colours stay exact.
  if (legacy || !secondaryColor || !ctx.createPattern) return;
  const grain = ctx.createPattern(scratchGrainTile(), 'repeat');
  if (grain) {
    ctx.fillStyle = grain;
    ctx.fillRect(0, 0, width, height);
  }
}

function hasVisibleAnimation(layer) {
  return layer.visible && layer.opacity > 0 && (layer.frames?.length || layer.sprites?.length);
}

// Render only the requested paper region. The visible canvas also contains
// guides and handles, which must stay out of both thumbnails and picked colors.
function paintPaperRegion(engine, canvas, x, y, width, height) {
  const ctx = canvas.getContext('2d');
  const cached = engine.staticComposite;
  if (cached && !engine.gesture && !(engine.playing && engine.layers.some(hasVisibleAnimation))) {
    ctx.drawImage(cached, x, y, width, height, 0, 0, canvas.width, canvas.height);
  } else {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.scale(canvas.width / width, canvas.height / height);
    ctx.translate(-x, -y);
    engine.drawLayers(ctx);
  }
  return ctx;
}

export class PaintEngine {
  constructor(canvas, onChange) {
    this.canvas = canvas; this.ctx = canvas.getContext('2d'); this.onChange = onChange;
    this.history = new History(); this.operations = new OperationLog(); this.layers = []; this.activeId = ''; this.playing = true;
    this.gesture = null; this.drawQueued = false; this.animationStart = performance.now();
    this.compositeSurfaces=new WeakMap();
    // The common case is a document with many unchanged raster layers. Keep a
    // single paper composite for those frames and invalidate it on mutations.
    this.staticComposite=null;
    // During a freehand gesture the active drawing layer changes every sample,
    // while lower layers stay immutable. When that layer is already on top,
    // reuse a cached composite of the lower layers and redraw only the active
    // layer for each frame. This keeps input latency independent of layer count.
    this.gestureComposite=null;
    this.metrics={frames:0,submissionMs:0,maxSubmissionMs:0,staticCacheHits:0,gestureCacheBuilds:0,gestureCacheHits:0,scenePrefixBuilds:0,scenePrefixHits:0,gradientStopCalculations:0};
    this.animationTimer = setInterval(() => { if (this.playing && this.layers.some(hasVisibleAnimation)) this.render(); }, 100);
    this.reset(1920, 1080);
  }
  reset(width, height) {
    this.width = width; this.height = height; this.canvas.width = width; this.canvas.height = height;
    this.layers = []; this.history.clear(); this.operations.clear(); this.gesture = null;
    this.addLayer('我的画笔', makeCanvas(width, height), false); this.changed();
  }
  get active() { return this.layers.find(l => l.id === this.activeId); }
  changed() { this.staticComposite=null; this.gestureComposite=null; this.scenePrefixComposite=null; this.render(); this.onChange?.(); }
  layerPixels(layer) {
    return layer.width*layer.height*(1+(layer.frames?.length||0)+(layer.spriteClip?1:0)+(layer.eraseMask?1:0))+(layer.spriteGroups||[]).reduce((n,g)=>n+g.frames.reduce((s,f)=>s+f.width*f.height,0),0);
  }
  scenePixels(layers=this.layers){
    const frames=new Set();let pixels=0;
    for(const l of layers){pixels+=l.width*l.height*(1+(l.spriteClip?1:0)+(l.eraseMask?1:0));for(const f of [...(l.frames||[]),...(l.spriteGroups||[]).flatMap(g=>g.frames)])if(!frames.has(f)){frames.add(f);pixels+=f.width*f.height;}}
    return pixels;
  }
  sceneSpriteCount(layers = this.layers) {
    return layers.reduce((count, layer) => count + (layer.sprites?.length || 0), 0);
  }
  assertSceneCapacity(planned){
    if (planned.length > MAX_LAYERS) throw new Error(`当前版本最多支持 ${MAX_LAYERS} 个图层。`);
    if (this.sceneSpriteCount(planned) > MAX_PROJECT_SPRITES) throw new Error('一幅画最多支持 500,000 个动态图案。');
    const eraseReserve=planned.reduce((n,l)=>n+(!l.eraseMask?l.width*l.height:0),0);
    if(this.scenePixels(planned)+eraseReserve>90000000)throw new Error('图层和动画已接近内存预算，请先擦除或移走一些内容。已为橡皮保留空间。');
  }
  addLayer(name = '新的图层', canvas = makeCanvas(this.width, this.height), record = true, extra = {}) {
    this.assertSceneCapacity([...this.layers,{width:canvas.width,height:canvas.height,...extra}]);
    const previous = this.activeId;
    const { insertAt = this.layers.length, ...properties } = extra;
    const layer = { id: crypto.randomUUID(), name, canvas, width: canvas.width, height: canvas.height,
      x: this.width / 2, y: this.height / 2, scale: 1, rotation: 0, opacity: 1, visible: true, ...properties };
    const position = insertAt;
    this.layers.splice(position, 0, layer); this.activeId = layer.id;
    if (record) this.history.push({ bytes: canvas.width * canvas.height * 4,
      undo: () => { this.layers = this.layers.filter(l => l.id !== layer.id); this.activeId = previous; },
      redo: () => { this.layers.splice(position, 0, layer); this.activeId = layer.id; } });
    this.changed(); return layer;
  }
  createScratchCard(options = {}) {
    const style = scratchStyle(options, this.legacyScratchPalette), canvas = makeCanvas(this.width, this.height);
    paintScratchCover(canvas.getContext('2d'), this.width, this.height, style, this.legacyScratchPalette);
    const layer = this.addLayer(options.name || '刮刮画', canvas, options.record !== false, { role: 'scratch', scratchStyle: style });
    return layer;
  }
  removeActive() {
    if (this.layers.length === 1) throw new Error('请至少保留一个图层。');
    const layer = this.active, position = this.layers.indexOf(layer);
    this.layers.splice(position, 1); this.activeId = this.layers.at(-1).id;
    this.history.push({ bytes: layer.width * layer.height * 4,
      undo: () => { this.layers.splice(position, 0, layer); this.activeId = layer.id; },
      redo: () => { this.layers = this.layers.filter(l => l.id !== layer.id); this.activeId = this.layers.at(-1).id; } });
    this.changed();
  }
  restoreLayerStack(layers, activeId = this.activeId) {
    // Inserts, removals and reordering splice the live list. Keep the saved
    // order isolated while preserving the objects referenced by pixel edits.
    this.layers = layers.slice();
    this.activeId = activeId;
  }
  clearAnimated(){
    this.end();const before=this.layers.slice(),previous=this.activeId;
    const removed=before.filter(l=>l.role!=='background'&&(l.sprites||l.frames?.length));if(!removed.length)return;
    this.layers=before.filter(l=>!removed.includes(l));
    if(!this.layers.length)this.addLayer('我的画笔',makeCanvas(this.width,this.height),false);
    this.activeId=this.layers.some(l=>l.id===previous)?previous:this.layers.at(-1).id;
    const after=this.layers.slice(),active=this.activeId;
    this.history.push({
      bytes: this.scenePixels(removed) * 4,
      undo: () => this.restoreLayerStack(before, previous),
      redo: () => this.restoreLayerStack(after, active),
    });
    this.changed();
  }
  reorder(delta) {
    const layer = this.active, from = this.layers.indexOf(layer), to = from + delta;
    if (to < 0 || to >= this.layers.length || layer.role === 'background' || this.layers[to].role === 'background') return;
    const move = (a, b) => this.layers.splice(b, 0, this.layers.splice(a, 1)[0]);
    move(from, to); this.history.push({ bytes: 0, undo: () => move(to, from), redo: () => move(from, to) }); this.changed();
  }
  setProperty(layer, key, value) {
    const before = layer[key]; if (before === value) return;
    layer[key] = value;
    this.history.push({ bytes: 0, undo: () => { layer[key] = before; }, redo: () => { layer[key] = value; } });
    this.changed();
  }
  resizeActiveObject(factor) {
    const layer=this.active;if(!layer||layer.role==='background'||!Number.isFinite(factor)||factor<=0||factor>10)return;
    const before={scale:layer.scale,x:layer.x,y:layer.y},scale=Math.max(.05,Math.min(40,layer.scale*factor));
    let cx=layer.width/2,cy=layer.height/2;
    if(layer.sprites?.length){const xs=layer.sprites.map(s=>s.x),ys=layer.sprites.map(s=>s.y);cx=(Math.min(...xs)+Math.max(...xs))/2;cy=(Math.min(...ys)+Math.max(...ys))/2;}
    const dx=(cx-layer.width/2)*(layer.scale-scale)*(layer.flipX?-1:1),dy=(cy-layer.height/2)*(layer.scale-scale)*(layer.flipY?-1:1),angle=layer.rotation*Math.PI/180;
    const after={scale,x:layer.x+dx*Math.cos(angle)-dy*Math.sin(angle),y:layer.y+dx*Math.sin(angle)+dy*Math.cos(angle)};
    Object.assign(layer,after);this.history.push({bytes:0,undo:()=>Object.assign(layer,before),redo:()=>Object.assign(layer,after)});this.changed();
  }
  undo() { if (this.gesture) this.end(true); if (this.history.undo()) this.changed(); }
  redo() { if (this.history.redo()) this.changed(); }
  render() {
    if (this.drawQueued) return;
    this.drawQueued = true;
    // WKWebView can suspend animation frames while a native window is occluded.
    // Keep the actual canvas current for snapshots and the next visible frame.
    const draw = () => { if(!this.drawQueued)return;this.drawQueued=false;clearTimeout(this.renderDeadline);cancelAnimationFrame(this.renderFrame);const start=performance.now();this.paint(this.ctx,true);const elapsed=performance.now()-start;this.metrics.frames++;this.metrics.submissionMs+=elapsed;this.metrics.maxSubmissionMs=Math.max(this.metrics.maxSubmissionMs,elapsed); };
    this.renderFrame=requestAnimationFrame(draw);this.renderDeadline=setTimeout(draw,16);
  }
  transform(ctx, layer) {
    ctx.translate(layer.x, layer.y); ctx.rotate(layer.rotation * Math.PI / 180);
    ctx.scale(layer.scale * (layer.flipX ? -1 : 1), layer.scale * (layer.flipY ? -1 : 1));
    ctx.translate(-layer.width / 2, -layer.height / 2);
  }
  compositeSurface(layer,kind){
    let surfaces=this.compositeSurfaces.get(layer);if(!surfaces){surfaces={};this.compositeSurfaces.set(layer,surfaces);}
    let canvas=surfaces[kind];if(!canvas||canvas.width!==layer.width||canvas.height!==layer.height)canvas=surfaces[kind]=makeCanvas(layer.width,layer.height,false);
    const ctx=canvas.getContext('2d');ctx.setTransform(1,0,0,1,0,0);ctx.globalCompositeOperation='source-over';ctx.globalAlpha=1;ctx.clearRect(0,0,canvas.width,canvas.height);return canvas;
  }
  drawLayer(ctx, layer, time = this.playing ? performance.now()-this.animationStart : this.animationTime||0, applyMask=true, sample=null) {
    if(applyMask&&layer.eraseMask){const c=this.compositeSurface(layer,'erase'),target=c.getContext('2d');this.drawLayer(target,layer,time,false,sample);target.globalCompositeOperation='destination-in';target.drawImage(layer.eraseMask,0,0);ctx.drawImage(c,0,0);return;}
    if(layer.sprites){
      let target=ctx,clipCanvas;
      if(layer.spriteClip){clipCanvas=this.compositeSurface(layer,'clip');target=clipCanvas.getContext('2d');}
      for(const item of layer.sprites){
        if(sample){
          // A pick samples a single layer-local pixel. Keep every sprite that
          // can touch it, including overlapping translucent sprites and masks.
          const radius=item.size/2+1;
          if(Math.abs(item.x-sample.x-.5)>radius||Math.abs(item.y-sample.y-.5)>radius)continue;
        }
        const group=layer.spriteGroups[item.group],elapsed=Math.max(0,time-(item._birth||0)),frame=group.frames[Math.floor(elapsed/group.frameDuration)%group.frames.length],scale=item.size/Math.max(frame.width,frame.height);
        const source=sizedStampFrame(frame,item.size*Math.max(1,layer.scale));
        const alpha=target.globalAlpha;target.globalAlpha=alpha*item.opacity;target.drawImage(source,item.x-frame.width*scale/2,item.y-frame.height*scale/2,frame.width*scale,frame.height*scale);target.globalAlpha=alpha;
      }
      if(clipCanvas){target.globalCompositeOperation='destination-in';target.drawImage(layer.spriteClip,0,0);ctx.drawImage(clipCanvas,0,0);}
    }else{
      const elapsed=Math.max(0,time-(layer._birth||0));
      const frame=layer.frames?.length?layer.frames[Math.floor(elapsed/layer.frameDuration)%layer.frames.length]:layer.canvas;
      ctx.drawImage(frame,0,0,layer.width,layer.height);
    }
  }
  paint(ctx, guides = false) {
    ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalCompositeOperation='source-over';ctx.globalAlpha=1;ctx.clearRect(0, 0, this.width, this.height);
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, this.width, this.height);
    // Resolve one timeline position per frame. Apart from avoiding a clock
    // read for every layer, this keeps animated layers on the same frame when
    // a scene contains many of them.
    const frameTime=this.playing?performance.now()-this.animationStart:this.animationTime||0;
    const hasPlayingDynamic=this.playing&&this.layers.some(hasVisibleAnimation);
    if (!this.gesture&&!hasPlayingDynamic) {
      if (!this.staticComposite || this.staticComposite.width!==this.width || this.staticComposite.height!==this.height) {
        // This surface is only drawn from and then blitted to the visible
        // canvas. It never participates in pixel readback, so keep it on the
        // browser's normal compositing path instead of forcing a software
        // readback surface.
        const cached=makeCanvas(this.width,this.height,false),cachedCtx=cached.getContext('2d');
        cachedCtx.fillStyle='#ffffff';cachedCtx.fillRect(0,0,this.width,this.height);
        this.drawLayers(cachedCtx,null,frameTime);
        this.staticComposite=cached;
      } else this.metrics.staticCacheHits++;
      ctx.drawImage(this.staticComposite,0,0);
    } else {
      const gestureLayer=this.gesture?.layer;
      // A cache is safe only when the edited layer is the top layer and no
      // animation is changing the lower layers. Other gestures keep the full
      // painter order so their output remains pixel-identical.
      const cached=this.gestureCompositeFor(gestureLayer,hasPlayingDynamic,frameTime);
      if(cached){
        ctx.drawImage(cached,0,0);
        if(gestureLayer.visible){ctx.save();ctx.globalAlpha=gestureLayer.opacity;this.transform(ctx,gestureLayer);this.drawLayer(ctx,gestureLayer);ctx.restore();}
      } else {
        // With animated layers in the scene the full painter order still runs
        // every frame. Everything below the first animated layer is static
        // during playback, so blit that prefix from one cached surface and
        // repaint only the animated layers (and any layers above them).
        const prefix=this.scenePrefixFor(hasPlayingDynamic,gestureLayer);
        if(prefix){ ctx.drawImage(prefix.canvas,0,0); this.drawLayers(ctx,null,frameTime,prefix.count); }
        else this.drawLayers(ctx,null,frameTime);
      }
    }
    const g = this.gesture;
    if (guides && g && ['line', 'rect', 'ellipse'].includes(g.options.tool)) {
      ctx.save(); this.transform(ctx, g.layer); this.drawShape(ctx, g); ctx.restore();
    }
    ctx.restore();
  }
  gestureCompositeFor(layer, hasPlayingDynamic = false, frameTime = this.playing ? performance.now()-this.animationStart : this.animationTime||0) {
    if(!layer||hasPlayingDynamic||this.layers.at(-1)!==layer)return null;
    const cached=this.gestureComposite;
    if(cached?.layer===layer&&cached.canvas.width===this.width&&cached.canvas.height===this.height){this.metrics.gestureCacheHits++;return cached.canvas;}
    const canvas=makeCanvas(this.width,this.height,false),cachedCtx=canvas.getContext('2d');
    cachedCtx.setTransform(1,0,0,1,0,0);cachedCtx.globalCompositeOperation='source-over';cachedCtx.globalAlpha=1;cachedCtx.clearRect(0,0,this.width,this.height);
    this.drawLayers(cachedCtx,layer,frameTime);this.gestureComposite={layer,canvas};this.metrics.gestureCacheBuilds++;return canvas;
  }
  /**
   * Cache the layers below the first animated layer while animations play.
   * A scene with a background, artwork and several animated stamps would
   * otherwise re-composite every static layer on each animation tick and on
   * every drawing frame. Returns null when there is no worthwhile prefix or
   * when the active gesture edits inside the prefix (its cached pixels would
   * go stale mid-stroke).
   */
  scenePrefixFor(hasPlayingDynamic, gestureLayer = null) {
    // Paper erases and warps edit multiple layers, including the prefix.
    if (!hasPlayingDynamic || this.gesture?.targets) return null;
    let first = -1;
    for (let index = 0; index < this.layers.length; index++) {
      if (hasVisibleAnimation(this.layers[index])) { first = index; break; }
    }
    if (first <= 0) return null;
    if (gestureLayer && this.layers.indexOf(gestureLayer) < first) return null;
    const cached = this.scenePrefixComposite;
    if (cached && cached.count === first && cached.canvas.width === this.width && cached.canvas.height === this.height) {
      this.metrics.scenePrefixHits++;
      return cached;
    }
    const canvas = makeCanvas(this.width, this.height, false), cachedCtx = canvas.getContext('2d');
    cachedCtx.fillStyle = '#ffffff'; cachedCtx.fillRect(0, 0, this.width, this.height);
    this.drawLayers(cachedCtx, null, 0, 0, first);
    this.scenePrefixComposite = { canvas, count: first };
    this.metrics.scenePrefixBuilds++;
    return this.scenePrefixComposite;
  }
  drawLayers(ctx,skipLayer=null,time=this.playing?performance.now()-this.animationStart:this.animationTime||0,start=0,end=this.layers.length) {
    for (let index = start; index < end; index++) {
      const layer = this.layers[index];
      if (layer===skipLayer||!layer.visible) continue;
      ctx.save(); ctx.globalAlpha = layer.opacity; this.transform(ctx, layer);
      this.drawLayer(ctx,layer,time); ctx.restore();
    }
  }
  point(event, rect = this.canvas.getBoundingClientRect()) {
    const r = rect;
    return { x: (event.clientX - r.left) * this.width / r.width, y: (event.clientY - r.top) * this.height / r.height };
  }
  pickLayer(point) {
    let ctx;
    for(let i=this.layers.length-1;i>=0;i--){
      const layer=this.layers[i];
      if(!layer.visible||layer.opacity===0||layer.role==='background')continue;
      const local=toLayerPoint(point,layer),x=Math.floor(local.x),y=Math.floor(local.y);
      if(x<0||y<0||x>=layer.width||y>=layer.height)continue;
      const canvas=layer.canvas;
      if(!layer.sprites&&!layer.frames?.length&&!layer.eraseMask&&canvas.width===layer.width&&canvas.height===layer.height){
        if(canvas.getContext('2d').getImageData(x,y,1,1).data[3]>8)return layer;
        continue;
      }
      ctx??=makeCanvas(1,1).getContext('2d');
      ctx.clearRect(0,0,1,1);
      ctx.save();ctx.translate(-x,-y);this.drawLayer(ctx,layer,undefined,true,{x,y});ctx.restore();
      if(ctx.getImageData(0,0,1,1).data[3]>8)return layer;
    }
    return null;
  }
  captureTiles(layer, bounds, tiles, touched = null) {
    const size = 128;
    let context;
    const minX = Math.max(0, Math.floor(bounds.x / size)), minY = Math.max(0, Math.floor(bounds.y / size));
    const maxX = Math.min(Math.ceil(layer.width / size) - 1, Math.floor((bounds.x + bounds.width) / size));
    const maxY = Math.min(Math.ceil(layer.height / size) - 1, Math.floor((bounds.y + bounds.height) / size));
    for (let y = minY; y <= maxY; y++) for (let x = minX; x <= maxX; x++) {
      const key = `${x}:${y}`;
      let tile = tiles.get(key);
      if (!tile) {
        context ??= layer.canvas.getContext('2d');
        const left = x * size, top = y * size;
        tile = { x: left, y: top, before: context.getImageData(left, top, Math.min(size, layer.width - left), Math.min(size, layer.height - top)) };
        tiles.set(key, tile);
      }
      touched?.add(tile);
    }
  }
  recordPixels(layer, tiles) {
    if (!tiles.size) return;
    const context = layer.canvas.getContext('2d'); let bytes = 0;
    for (const tile of tiles.values()) { tile.after = context.getImageData(tile.x, tile.y, tile.before.width, tile.before.height); bytes += tile.before.data.byteLength * 2; }
    this.history.push({ bytes,
      undo: () => { for (const t of tiles.values()) context.putImageData(t.before, t.x, t.y); },
      redo: () => { for (const t of tiles.values()) context.putImageData(t.after, t.x, t.y); } });
  }
  begin(point, options) {
    const layer = this.active;
    // Scratch strokes use destination-out and must never target the artwork.
    if (options.tool === 'scratch' && layer?.role !== 'scratch') return;
    if (!layer?.visible) throw new Error('先显示当前图层，或选择另一个图层。');
    if ((layer.frames?.length || layer.sprites) && options.tool !== 'move') throw new Error('动画图层请用移动工具编辑；绘画时新建一个图层。');
    const local = toLayerPoint(point, layer);
    const gesture = { layer, options: { ...options }, start: local, last: local, end: local,
      origin: point, x: layer.x, y: layer.y, tiles: new Map(), engineMetrics: this.metrics };
    gesture.coalesceDistance = this.strokeCoalesceDistance(gesture);
    this.gesture = gesture;
    if (['pen', 'eraser', 'scratch'].includes(options.tool)) this.segment(local, local);
    if (options.tool === 'fill') {
      const ctx = layer.canvas.getContext('2d'), before = ctx.getImageData(0, 0, layer.width, layer.height);
      const next = new ImageData(new Uint8ClampedArray(before.data), layer.width, layer.height);
      const color = options.color.match(/\w\w/g).map(h => parseInt(h, 16));
      const result = floodFill(next.data, layer.width, layer.height, local.x, local.y, [...color, Math.round(options.opacity * 255)], options.tolerance);
      if (result.count) {
        ctx.putImageData(next, 0, 0);
        this.history.push({ bytes: before.data.byteLength * 2, undo: () => ctx.putImageData(before, 0, 0), redo: () => ctx.putImageData(next, 0, 0) });
      }
      this.gesture = null; this.changed();
    }
  }
  strokeCoalesceDistance(gesture) {
    const options = gesture?.options;
    // Reuse the same pending-tip and sharp-turn handling for scratch strokes.
    if (options?.tool === 'scratch') return Math.min(64, (options.size / gesture.layer.scale) * .25);
    if (!options || options.tool !== 'pen') return 0;
    // A wide brush covers a small neighbourhood around every sample. Keep
    // the source path at that visual resolution instead of sending every
    // high-frequency pointer sample through all assisted copies. Dabs and
    // gradients get a slightly larger tolerance because their own spacing
    // already fills the skipped interval; line-like brushes use a smaller
    // tolerance to retain their contour.
    const factor = {
      // Keep gradient segments close to the ribbon footprint. Very short
      // round-capped segments read as a row of dots even when their colours
      // are mathematically continuous; a wider step preserves the smooth
      // path while reducing both cap overlap and gradient allocations.
      rainbow: .5, duotone: .5,
      spray: .32, watercolor: .32, crayon: .34, chalk: .34, effect: .32,
      pencil: .18, brush: .18, marker: .18, tube: .18,
    }[options.brush];
    if (!factor) return 0;
    const gradient = options.brush === 'rainbow' || options.brush === 'duotone';
    const assist = options.assist;
    const assistFanout = assist?.mode === 'radial'
      ? Math.max(2, Math.min(16, Math.round(Number(assist.axes) || 8)))
      : assist?.mode === 'four' ? 4 : 2;
    const multiCopyAssist = assist?.enabled === true && assistFanout > 1;
    // Gradient brushes already had this path because their colour stops are
    // expensive even without symmetry. Other brush textures coalesce whenever
    // an enabled assist mode paints more than one copy; ordinary single-copy
    // strokes keep their original sample density.
    if (!gradient && !multiCopyAssist) return 0;
    const width = Math.max(1, Number(options.size || 0)) / Math.max(.01, Number(gesture.layer?.scale) || 1);
    // A very wide gradient ribbon already covers a broad footprint. Keep the
    // legacy 72px cap for ordinary sizes, but allow the largest tips to skip
    // safely covered samples; this prevents thousands of redundant gradient
    // strokes during a long drag without opening visible gaps.
    const cap = gradient && width > 320 ? Math.min(180, width * factor) : 72;
    return Math.max(2, Math.min(cap, width * factor));
  }
  segment(a, b) {
    const { layer, options: o, tiles } = this.gesture;
    const width = o.size / layer.scale, padding = width * 2 + 4;
    this.captureTiles(layer, { x: Math.min(a.x, b.x) - padding, y: Math.min(a.y, b.y) - padding,
      width: Math.abs(a.x - b.x) + padding * 2, height: Math.abs(a.y - b.y) + padding * 2 }, tiles);
    const ctx = layer.canvas.getContext('2d'); ctx.save(); ctx.strokeStyle = o.color; ctx.fillStyle = o.color;
    ctx.globalAlpha = o.opacity; ctx.lineWidth = width; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    if (o.tool === 'eraser' || o.tool === 'scratch') ctx.globalCompositeOperation = 'destination-out';
    if (o.brush === 'soft' && o.tool !== 'eraser') { ctx.shadowColor = o.color; ctx.shadowBlur = width / 3; ctx.globalAlpha *= .5; }
    if (o.brush === 'crayon' && o.tool !== 'eraser') {
      const distance = Math.hypot(b.x - a.x, b.y - a.y), steps = Math.max(1, Math.ceil(distance / 2));
      ctx.globalAlpha *= .45;
      for (let i = 0; i <= steps; i++) {
        const x = a.x + (b.x - a.x) * i / steps, y = a.y + (b.y - a.y) * i / steps;
        for (let j = 0; j < 8; j++) {
          const angle = (x * 17 + y * 7 + j * 49) % 360 * Math.PI / 180;
          const radius = ((x * 3 + y * 13 + j * 31) % 100) / 100 * width / 2;
          ctx.fillRect(x + Math.cos(angle) * radius, y + Math.sin(angle) * radius, Math.max(1, width / 15), Math.max(1, width / 15));
        }
      }
    } else if (a.x === b.x && a.y === b.y) { ctx.beginPath(); ctx.arc(a.x, a.y, width / 2, 0, Math.PI * 2); ctx.fill(); }
    else { ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); }
    ctx.restore(); this.render();
  }
  update(point) {
    const g = this.gesture; if (!g) return;
    if (g.options.tool === 'move') { g.layer.x = g.x + point.x - g.origin.x; g.layer.y = g.y + point.y - g.origin.y; }
    else {
      const local = toLayerPoint(point, g.layer);
      // Browsers may report the same coalesced sample more than once. A
      // duplicate dab does not change pixels but still captures readback
      // tiles and schedules a frame, which is noticeable on large tablets.
      if (g.last && local.x === g.last.x && local.y === g.last.y) return;
      g.end = local;
      const dx = g.last ? local.x - g.last.x : 0, dy = g.last ? local.y - g.last.y : 0;
      const distanceSquared = dx * dx + dy * dy;
      const coalesceDistance = g.coalesceDistance ?? this.strokeCoalesceDistance(g);
      if (coalesceDistance && g.last) {
        const now = performance.now();
        // Never hold ink for more than one frame. This keeps a slow finger or
        // stylus stroke feeling live even when every sample is inside the
        // thick-brush footprint.
        if (g.pending && now - g.pendingAt >= 16) {
          const pending = g.pending;
          this.segment(g.last, pending);
          g.last = pending;
          g.pending = null;
          g.pendingAt = 0;
        }
        if (distanceSquared < coalesceDistance * coalesceDistance) {
          if (g.pending) {
            const ax = g.pending.x - g.last.x, ay = g.pending.y - g.last.y;
            const bx = local.x - g.pending.x, by = local.y - g.pending.y;
            const firstLength = Math.hypot(ax, ay), secondLength = Math.hypot(bx, by);
            // A sharp turn inside the coalescing window is visually meaningful.
            // Commit the previous point before holding the new one so a thick
            // brush does not cut a corner into a straight chord.
            if (firstLength > 0 && secondLength > 0 && (ax * bx + ay * by) < firstLength * secondLength * .55) {
              const turn = g.pending;
              this.segment(g.last, turn);
              g.last = turn;
              g.pending = null;
              g.pendingAt = 0;
            }
          }
          if (!g.pending) g.pendingAt = now;
          g.pending = local;
          return;
        }
        // The current sample crossed the coalescing radius. Commit the held
        // point only when it represents a real turn. A smooth gradient path
        // can skip that intermediate point; submitting it would split one
        // visually equivalent segment into two expensive gradient passes.
        if (g.pending) {
          const pending = g.pending;
          const ax = pending.x - g.last.x, ay = pending.y - g.last.y;
          const bx = local.x - pending.x, by = local.y - pending.y;
          const firstLength = Math.hypot(ax, ay), secondLength = Math.hypot(bx, by);
          const sharpTurn = firstLength > 0 && secondLength > 0 && (ax * bx + ay * by) < firstLength * secondLength * .55;
          g.pending = null;
          g.pendingAt = 0;
          if (sharpTurn) {
            this.segment(g.last, pending);
            g.last = pending;
          }
        }
      }
      if (['pen', 'eraser', 'scratch'].includes(g.options.tool)) this.segment(g.last, local); g.last = local; g.pending = null; g.pendingAt = 0;
    }
    this.render();
  }
  drawShape(ctx, g) {
    const { start: a, end: b, options: o } = g;
    ctx.strokeStyle = o.color; ctx.lineWidth = o.size / g.layer.scale; ctx.globalAlpha *= o.opacity; ctx.lineCap = 'round';
    ctx.beginPath();
    if (o.tool === 'line') { ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); }
    else if (o.tool === 'rect') ctx.rect(a.x, a.y, b.x - a.x, b.y - a.y);
    else ctx.ellipse((a.x + b.x) / 2, (a.y + b.y) / 2, Math.abs(b.x - a.x) / 2, Math.abs(b.y - a.y) / 2, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  end(cancel = false) {
    const g = this.gesture; if (!g) return;
    if (cancel) {
      g.layer.x = g.x; g.layer.y = g.y;
      const ctx = g.layer.canvas.getContext('2d'); for (const t of g.tiles.values()) ctx.putImageData(t.before, t.x, t.y);
    } else if (g.options.tool === 'move') {
      const after = { x: g.layer.x, y: g.layer.y };
      if (after.x !== g.x || after.y !== g.y) this.history.push({ bytes: 0,
        undo: () => Object.assign(g.layer, { x: g.x, y: g.y }), redo: () => Object.assign(g.layer, after) });
    } else {
      // A held coalesced sample still counts as the stroke's last ink.
      if (g.pending && ['pen', 'eraser', 'scratch'].includes(g.options.tool) && (g.pending.x !== g.last.x || g.pending.y !== g.last.y)) {
        const pending = g.pending;
        g.pending = null;
        this.segment(g.last, pending);
        g.last = pending;
      }
      if (['line', 'rect', 'ellipse'].includes(g.options.tool)) {
        const padding = g.options.size / g.layer.scale + 2;
        this.captureTiles(g.layer, { x: Math.min(g.start.x, g.end.x) - padding, y: Math.min(g.start.y, g.end.y) - padding,
          width: Math.abs(g.end.x - g.start.x) + padding * 2, height: Math.abs(g.end.y - g.start.y) + padding * 2 }, g.tiles);
        const ctx = g.layer.canvas.getContext('2d'); ctx.save(); this.drawShape(ctx, g); ctx.restore();
      }
      this.recordPixels(g.layer, g.tiles);
      // Every finished gesture lands in the operation log with bounded
      // payload metadata; strokes themselves stay in the layer snapshot.
      this.operations.record({ id: nextOperationId(), type: operationTypeForTool(g.options.tool), toolId: g.options.tool,
        payload: { size: g.options.size, opacity: g.options.opacity, points: g.points || 1 } });
    }
    this.gesture = null; this.changed();
  }
  async addAsset(asset) {
    if(asset.coloring) {
      const image=await loadImage(asset.src),canvas=makeCanvas(this.width,this.height),ctx=canvas.getContext('2d');
      const fit=fitInside(image.width,image.height,this.width,this.height);
      ctx.fillStyle='#ffffff';ctx.fillRect(0,0,this.width,this.height);
      ctx.drawImage(image,(this.width-fit.width)/2,(this.height-fit.height)/2,fit.width,fit.height);
      return this.replaceBackground(asset.name,canvas,{sourceId:asset.id,insertAt:0,role:'background'});
    }
    if(asset.category==='frame') {
      const image=await loadImage(asset.src),canvas=makeCanvas(this.width,this.height),ctx=canvas.getContext('2d');
      drawPaperFrame(ctx, image, this.width, this.height, asset.frameRepeatY);
      return this.addLayer(asset.name,canvas,true,{sourceId:asset.id});
    }
    const image = await loadImage(asset.src), canvas = makeCanvas(image.width, image.height);
    canvas.getContext('2d').drawImage(image, 0, 0);
    const full = ['background', 'frame', 'paper', 'texture'].includes(asset.category);
    const fit = fitInside(image.width, image.height, this.width * (full ? 1 : .32), this.height * (full ? 1 : .5));
    const extra = { scale: fit.width / image.width, sourceId: asset.id };
    if(asset.category==='background')extra.scale=Math.max(this.width/image.width,this.height/image.height);
    if (['background', 'paper', 'texture'].includes(asset.category)) { extra.insertAt = 0; extra.role = 'background'; }
    if (asset.frames?.length) { extra.frames = await Promise.all(asset.frames.map(loadImage)); extra.frameDuration = asset.frameDuration; }
    if (extra.role === 'background') return this.replaceBackground(asset.name, canvas, extra);
    const layer=this.addLayer(asset.name, canvas, true, extra);
    if(extra.frames)Object.defineProperty(layer,'_birth',{value:this.playing?performance.now()-this.animationStart:this.animationTime||0,writable:true});
    return layer;
  }
  replaceBackground(name, canvas, extra) {
      // Replace the paper beneath the artwork in one undoable operation.
      const before = this.layers.slice(), previous = this.activeId;
      this.layers = before.filter(layer => layer.role !== 'background' && !/^(color[0-4]|paper|texture)-/.test(layer.sourceId || ''));
      let background;
      try { background = this.addLayer(name, canvas, false, extra); }
      catch (error) { this.layers = before; this.activeId = previous; throw error; }
      this.activeId = this.layers.find(layer => layer.id === previous)?.id || this.layers.at(-1).id;
      const after = this.layers.slice(), active = this.activeId;
      this.history.push({ bytes: [...before.filter(layer => !after.includes(layer)), background].reduce((n, layer) => n + layer.width * layer.height * 4, 0),
        undo: () => this.restoreLayerStack(before, previous),
        redo: () => this.restoreLayerStack(after, active) });
      this.changed(); return background;
  }
  isReusableDrawingLayer(layer) {
    return layer?.visible && layer.opacity > 0 && !layer.frames?.length && !layer.sprites &&
      !layer.eraseMask && !layer.sourceId && !layer.role &&
      layer.width === this.width && layer.height === this.height &&
      layer.scale === 1 && layer.rotation === 0 && layer.x === this.width / 2 && layer.y === this.height / 2;
  }
  ensureDrawingLayer(name = '我的画笔') {
    if (!this.isReusableDrawingLayer(this.active) || this.active !== this.layers.at(-1)) this.addLayer(name);
    return this.active;
  }
  async serialize(title) {
    const widthAtStart=this.width,heightAtStart=this.height;
    const operations = this.operations.snapshot();
    const jobs = this.layers.map(layer => {
      const { id, name, width, height, x, y, scale, rotation, opacity, visible, flipX, flipY, sourceId, role, scratchStyle: coverStyle } = layer;
      const item = { id, name, width, height, x, y, scale, rotation, opacity, visible, flipX: !!flipX, flipY: !!flipY, sourceId, role };
      if (role === 'scratch' && coverStyle) item.scratchStyle = coverStyle;
      // Start every mutable-canvas snapshot before yielding, so drawing can
      // continue while PNG encoding completes without mixing document revisions.
      const jobs=[canvasPNG(layer.canvas).then(value=>{item.image=value;})];
      if(layer.eraseMask)jobs.push(canvasPNG(layer.eraseMask).then(value=>{item.eraseMask=value;}));
      if (layer.frames?.length) {
        jobs.push(Promise.all(layer.frames.map(frame=>framePNG(frame,width,height))).then(value=>{item.frames=value;}));
        item.frameDuration = layer.frameDuration;
      }
      if(layer.sprites){
        item.sprites=layer.sprites.map(s=>({...s}));item.spriteMask=layer.spriteMask;
        jobs.push(Promise.all(layer.spriteGroups.map(async g=>({frameDuration:g.frameDuration,frames:await Promise.all(g.frames.map(async frame=>({width:frame.width,height:frame.height,image:await framePNG(frame)})))}))).then(value=>{item.spriteGroups=value;}));
      }
      return Promise.all(jobs).then(()=>item);
    });
    const layers=await Promise.all(jobs);
    // Never write a document that our own importer would refuse to reopen.
    return validateProject({ ...documentHeader(widthAtStart, heightAtStart), title, width: widthAtStart, height: heightAtStart, layers, operations });
  }
  async restore(raw) {
    const value = validateProject(raw), layers = [];
    const resources=new Map(),resource=src=>{if(!resources.has(src))resources.set(src,loadImage(src));return resources.get(src);};
    // Decode and validate the entire incoming document before replacing the current one.
    for (const info of value.layers) {
      const image = await loadImage(info.image);
      if (image.width !== info.width || image.height !== info.height) throw new Error('图层图片与记录尺寸不一致。');
      const canvas = makeCanvas(info.width, info.height); canvas.getContext('2d').drawImage(image, 0, 0);
      const layer = { ...info, canvas }; delete layer.image;
      // Projects from before style metadata used a gold cover and white base.
      // Keep the saved PNGs untouched and retain their palette for re-coating.
      if (layer.role === 'scratch') {
        layer.scratchStyle = scratchStyle(info.scratchStyle, true);
      }
      if(info.eraseMask){const mask=await loadImage(info.eraseMask);layer.eraseMask=makeCanvas(info.width,info.height);layer.eraseMask.getContext('2d').drawImage(mask,0,0);}
      if (info.frames) {
        Object.defineProperty(layer,'_birth',{value:this.playing?performance.now()-this.animationStart:this.animationTime||0,writable:true});
        layer.frames = [];
        for (const data of info.frames) { const frame = await resource(data); if (frame.width !== info.width || frame.height !== info.height) throw new Error('动画帧尺寸不一致。'); layer.frames.push(frame); }
      }
      if(info.sprites){
        const birth = this.playing ? performance.now() - this.animationStart : this.animationTime || 0;
        // A restored document can be a reusable recording snapshot. Own its
        // sprite list and descriptors before attaching animation state.
        layer.sprites = info.sprites.map(sprite => {
          const restored = { ...sprite };
          Object.defineProperty(restored, '_birth', { value: birth, writable: true });
          return restored;
        });
        layer.spriteGroups=[];
        for(const group of info.spriteGroups){const frames=[];for(const data of group.frames){const frame=await resource(data.image);if(frame.width!==data.width||frame.height!==data.height)throw new Error('魔法袋帧尺寸不一致。');frames.push(frame);}layer.spriteGroups.push({frameDuration:group.frameDuration,frames});}
        if(info.spriteMask)layer.spriteClip=await loadImage(info.spriteMask);
      }
      layers.push(layer);
    }
    this.width = value.width; this.height = value.height; this.canvas.width = value.width; this.canvas.height = value.height;
    this.layers = layers; this.activeId = layers.at(-1).id; this.history.clear(); this.operations.adopt(value.operations); this.gesture = null; this.changed();
    return value.title;
  }
  sampleColor(point) {
    const x = Math.max(0, Math.min(this.width - 1, Math.floor(point.x)));
    const y = Math.max(0, Math.min(this.height - 1, Math.floor(point.y)));
    const ctx = paintPaperRegion(this, makeCanvas(1, 1), x, y, 1, 1);
    const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
    return [r, g, b];
  }
  exportThumbnail(maxEdge) {
    const size = fitInside(this.width, this.height, maxEdge, maxEdge);
    const preview = makeCanvas(Math.max(1, size.width), Math.max(1, size.height), false);
    preview.getContext('2d').imageSmoothingQuality = 'high';
    paintPaperRegion(this, preview, 0, 0, this.width, this.height);
    return preview.toDataURL('image/png');
  }
  exportLayerPNG() { const layer=this.active,canvas=makeCanvas(layer.width,layer.height,false);this.drawLayer(canvas.getContext('2d'),layer);return canvas.toDataURL('image/png'); }
  exportPNG() { const canvas = makeCanvas(this.width, this.height, false); this.paint(canvas.getContext('2d')); return canvas.toDataURL('image/png'); }
}
