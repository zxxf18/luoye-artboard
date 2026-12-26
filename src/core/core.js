// Dynamic stamps are kept as compact sprite records and rendered through the
// coalesced frame scheduler.  The old limits were reached after only a few
// strokes with animated Magic Bag assets.
import { validOperation } from './operations.js';
import { PROJECT_FORMAT, PROJECT_VERSION } from './document.js';
import { floodFill, closedFloodFill } from './regions.js';
export { floodFill, closedFloodFill };
export const MAX_SPRITES_PER_LAYER=100000;
export const MAX_PROJECT_SPRITES=500000;
export const MAX_LAYERS=200;
export const SCRATCH_BASE_MODES = Object.freeze(['solid', 'rainbow', 'aurora', 'sunset', 'transparent']);
export function fitInside(width, height, maxWidth, maxHeight) {
  const scale = Math.min(maxWidth / width, maxHeight / height);
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}

export function toLayerPoint(point, layer) {
  const angle = -layer.rotation * Math.PI / 180;
  const x = point.x - layer.x, y = point.y - layer.y;
  return {
    x: ((x * Math.cos(angle) - y * Math.sin(angle)) / layer.scale) * (layer.flipX ? -1 : 1) + layer.width / 2,
    y: ((x * Math.sin(angle) + y * Math.cos(angle)) / layer.scale) * (layer.flipY ? -1 : 1) + layer.height / 2,
  };
}

export class History {
  #pastBytes = 0;

  constructor(budget = 96 * 1024 * 1024) { this.budget = budget; this.clear(); }
  clear() { this.past = []; this.future = []; this.#pastBytes = 0; }
  push(entry) {
    this.future = []; this.past.push(entry);
    this.#pastBytes += entry.bytes || 0;
    while (this.past.length > 1 && this.#pastBytes > this.budget) {
      this.#pastBytes -= this.past.shift().bytes || 0;
    }
  }
  undo() {
    const entry = this.past.pop();
    if (!entry) return false;
    this.#pastBytes -= entry.bytes || 0;
    entry.undo();
    this.future.push(entry);
    return true;
  }
  redo() {
    const entry = this.future.pop();
    if (!entry) return false;
    entry.redo();
    this.past.push(entry);
    this.#pastBytes += entry.bytes || 0;
    return true;
  }
}

export function validateProject(value) {
  const fail = (message) => { throw new Error(message); };
  if (!value || value.format !== PROJECT_FORMAT || value.version !== PROJECT_VERSION) fail('不是支持的落叶画板工程，或版本过新。');
  if (!value.schema || ![value.schema.canvas, value.schema.layers, value.schema.brushes, value.schema.tools, value.schema.animation, value.schema.operations].every(v => v === 1)) fail('工程结构版本不受支持。');
  // The canvas index is redundant but mandatory; it must agree with the
  // top-level size, which stays the compatibility source of truth.
  if (value.canvas === undefined || value.canvas.width !== value.width || value.canvas.height !== value.height) fail('画布索引与工程尺寸不一致。');
  if (!Array.isArray(value.operations) || value.operations.length > 2000) fail('操作记录无效。');
  for (const entry of value.operations) if (!validOperation(entry)) fail('操作记录条目无效。');
  const size = (w, h) => Number.isInteger(w) && Number.isInteger(h) && w > 0 && h > 0 && w <= 4096 && h <= 4096 && w * h <= 8_388_608;
  if (!size(value.width, value.height)) fail('画布尺寸超出当前版本支持范围。');
  if (typeof value.title !== 'string' || value.title.length > 120) fail('作品名称无效。');
  if (!Array.isArray(value.layers) || value.layers.length < 1 || value.layers.length > MAX_LAYERS) fail(`工程需要 1–${MAX_LAYERS} 个图层。`);
  const ids = new Set(),resources=new Set(); let bytes = 0, pixels = 0,sprites=0;
  const resourcePixels=(image,width,height)=>{if(resources.has(image))return;resources.add(image);pixels+=width*height;};
  const png = (image, width, height) => {
    if (typeof image !== 'string' || !/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(image)) fail('工程只能包含内嵌 PNG 图片。');
    let header;
    try { header = Uint8Array.from(atob(image.slice(22, 66)), c => c.charCodeAt(0)); } catch { fail('PNG 编码无效。'); }
    const signature = [137, 80, 78, 71, 13, 10, 26, 10];
    if (header.length < 24 || signature.some((v, i) => v !== header[i])) fail('PNG 文件头无效。');
    const view = new DataView(header.buffer);
    if (view.getUint32(16) !== width || view.getUint32(20) !== height) fail('PNG 尺寸与工程记录不一致。');
  };
  for (const layer of value.layers) {
    if (!layer || typeof layer.id !== 'string' || ids.has(layer.id)) fail('图层标识重复或缺失。');
    ids.add(layer.id);
    if (!size(layer.width, layer.height)) fail('图层尺寸无效。');
    pixels += layer.width * layer.height;
    if (typeof layer.name !== 'string' || layer.name.length > 120) fail('图层名称无效。');
    if (![layer.x, layer.y, layer.rotation, layer.scale, layer.opacity].every(Number.isFinite)) fail('图层参数无效。');
    if (layer.scale <= 0 || layer.scale > 100 || layer.opacity < 0 || layer.opacity > 1 || Math.abs(layer.x) > 100_000 || Math.abs(layer.y) > 100_000) fail('图层参数超出范围。');
    if (typeof layer.visible !== 'boolean') fail('图层可见性无效。');
    if (layer.flipX !== undefined && typeof layer.flipX !== 'boolean') fail('图层镜像参数无效。');
    if (layer.flipY !== undefined && typeof layer.flipY !== 'boolean') fail('图层镜像参数无效。');
    if (layer.role !== undefined && !['background', 'scratch', 'scratch-base'].includes(layer.role)) fail('图层类型无效。');
    if (layer.scratchStyle !== undefined) {
      if (layer.role !== 'scratch' || !layer.scratchStyle || typeof layer.scratchStyle !== 'object') fail('刮刮画样式无效。');
      for (const key of ['color', 'secondaryColor', 'baseColor', 'baseSecondaryColor']) {
        if (layer.scratchStyle[key] !== undefined && (typeof layer.scratchStyle[key] !== 'string' || layer.scratchStyle[key].length > 128)) fail('刮刮画颜色无效。');
      }
      if (layer.scratchStyle.baseMode !== undefined && !SCRATCH_BASE_MODES.includes(layer.scratchStyle.baseMode)) fail('刮刮画底色模式无效。');
    }
    png(layer.image, layer.width, layer.height);
    bytes += layer.image.length;
    if(layer.eraseMask!==undefined){png(layer.eraseMask,layer.width,layer.height);bytes+=layer.eraseMask.length;pixels+=layer.width*layer.height;}
    if (layer.frames !== undefined) {
      if (!Array.isArray(layer.frames) || layer.frames.length > 60 || !Number.isFinite(layer.frameDuration) || layer.frameDuration < 30 || layer.frameDuration > 10000) fail('动画参数无效。');
      for (const frame of layer.frames) {
        png(frame, layer.width, layer.height);
        bytes += frame.length; resourcePixels(frame,layer.width,layer.height);
      }
    }
    if(layer.sprites!==undefined){
      if(!Array.isArray(layer.sprites)||layer.sprites.length>MAX_SPRITES_PER_LAYER||!Array.isArray(layer.spriteGroups)||!layer.spriteGroups.length||layer.spriteGroups.length>200)fail('魔法袋组合无效。');
      sprites+=layer.sprites.length;if(sprites>MAX_PROJECT_SPRITES)fail('一幅画最多支持 500,000 个动态图案。');
      for(const group of layer.spriteGroups){
        if(!group||!Array.isArray(group.frames)||!group.frames.length||group.frames.length>60||!Number.isFinite(group.frameDuration)||group.frameDuration<30||group.frameDuration>10000)fail('魔法袋动画无效。');
        for(const frame of group.frames){if(!size(frame.width,frame.height))fail('魔法袋图片尺寸无效。');png(frame.image,frame.width,frame.height);bytes+=frame.image.length;resourcePixels(frame.image,frame.width,frame.height);}
      }
      for(const sprite of layer.sprites)if(!sprite||!Number.isInteger(sprite.group)||!layer.spriteGroups[sprite.group]||![sprite.x,sprite.y,sprite.size,sprite.opacity].every(Number.isFinite)||Math.abs(sprite.x)>100000||Math.abs(sprite.y)>100000||sprite.size<=0||sprite.size>4096||sprite.opacity<0||sprite.opacity>1)fail('魔法袋位置或大小无效。');
      if(layer.spriteMask){png(layer.spriteMask,layer.width,layer.height);bytes+=layer.spriteMask.length;pixels+=layer.width*layer.height;}
    }
  }
  if (bytes > 128 * 1024 * 1024 || pixels > 90_000_000) fail('工程太大，超过当前版本的安全预算。');
  return value;
}
