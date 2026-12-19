import { makeCanvas } from './engine.js';
import { toLayerPoint } from './core.js';
import { brushSegment } from './brushes.js';
import { shapeEraserBounds, shapeEraserSegment } from './shape-eraser.js';

function materializeEraseMask(target) {
  if (target.canvas) return target.canvas;
  const canvas=makeCanvas(target.layer.width,target.layer.height),ctx=canvas.getContext('2d');
  if(target.before)ctx.drawImage(target.before,0,0);
  else{ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);}
  target.canvas=canvas;
  target.layer.eraseMask=canvas;
  return canvas;
}

const projectionKeys = ['x', 'y', 'scale', 'rotation', 'flipX', 'flipY', 'width', 'height'];

// Each target owns one projected selection for this drag. The layer passed in
// is a snapshot, so a change to the original transform invalidates the cache.
function eraseClip(engine, target, layer) {
  if (!engine.selection) return null;
  const clip = target.clip;
  if (clip?.selection === engine.selection && projectionKeys.every(key => clip.layer[key] === layer[key])) return clip;
  target.clip = {
    selection: engine.selection, layer, mask: engine.layerMask(layer),
    tiles: new Map(), touched: new Set(), coverage: new Map(),
  };
  return target.clip;
}

function rectangleFootprint(layer, left, top, right, bottom) {
  // Under rotation either diagonal can give the widest extent. Include a
  // pixel of antialiasing at both edges. captureTiles clamps to the layer.
  const corners = [
    { x: left, y: top }, { x: left, y: bottom },
    { x: right, y: top }, { x: right, y: bottom },
  ].map(point => toLayerPoint(point, layer));
  const xs = corners.map(point => point.x), ys = corners.map(point => point.y);
  const x = Math.min(...xs) - 1, y = Math.min(...ys) - 1;
  return { x, y, width: Math.max(...xs) + 1 - x, height: Math.max(...ys) + 1 - y };
}

// Erasure belongs to the content it erases. A mask above the entire scene would
// erase future strokes and replacement backgrounds as well (a permanent hole).
export function beginPaperErase(engine, point, options) {
  options={...options,color:'#000000'}; // Only alpha matters; erasers do not depend on the paint color.
  const editable=engine.layers.filter(l=>l.visible&&l.opacity>0);
  if(engine.scenePixels()+editable.filter(l=>!l.eraseMask).reduce((n,l)=>n+l.width*l.height,0)>90000000)throw new Error('画面太复杂，请先减少部分图层，再使用橡皮。');
  // Keep existing masks by reference and allocate a new full-size mask only
  // after this gesture actually intersects the layer. A paper eraser spans
  // the scene, so eager allocation scales with every visible layer even for a
  // small local stroke.
  const targets=editable.map(layer=>({layer,before:layer.eraseMask,canvas:null,last:toLayerPoint(point,layer)}));
  engine.gesture={kind:'paper-erase',targets,options,start:point,end:point};
  updatePaperErase(engine,point);
}
export function updatePaperErase(engine,point) {
  const g=engine.gesture;g.end=point;
  if(g.options.eraserMode==='rect'){engine.render();return;}
  for(const t of g.targets){
    // Sample the previous position before advancing t.last; the segment below
    // must connect the two, or a fast eraser drag degenerates into dots with
    // gaps between pointer samples.
    const previous=t.last, next=toLayerPoint(point,t.layer),layer={...t.layer,canvas:t.canvas},gBrush={layer,options:g.options};
    const padding=g.options.size/layer.scale*2+4;
    const bounds=g.options.eraserMode==='shape'
      ?shapeEraserBounds(previous,next,g.options.size,layer.scale,layer.width,layer.height)
      :{x:Math.min(previous.x,next.x)-padding,y:Math.min(previous.y,next.y)-padding,width:Math.abs(next.x-previous.x)+2*padding,height:Math.abs(next.y-previous.y)+2*padding};
    t.last=next;
    if(bounds.width<=0||bounds.height<=0||bounds.x+bounds.width<=0||bounds.y+bounds.height<=0||bounds.x>=layer.width||bounds.y>=layer.height)continue;
    materializeEraseMask(t);layer.canvas=t.canvas;
    // Undo swaps whole masks. Save pixels only to clip this stroke to a selection.
    const clip = eraseClip(engine, t, layer);
    if (clip) engine.captureTiles(layer, bounds, clip.tiles, clip.touched);
    if(g.options.eraserMode==='shape'){
      gBrush.shapeStarted=t.shapeStarted;gBrush.shapeTravel=t.shapeTravel;
      shapeEraserSegment(t.canvas.getContext('2d'),gBrush,previous,next);
      t.shapeStarted=gBrush.shapeStarted;t.shapeTravel=gBrush.shapeTravel;
    }else brushSegment(t.canvas.getContext('2d'),gBrush,previous,next);
    if (clip) {
      engine.maskTiles(layer, clip.touched, clip.mask, null, clip.coverage);
      clip.touched.clear();
    }
  }
  engine.render();
}
export function endPaperErase(engine,cancel) {
  const g=engine.gesture;
  const left = Math.min(g.start.x, g.end.x), right = Math.max(g.start.x, g.end.x);
  const top = Math.min(g.start.y, g.end.y), bottom = Math.max(g.start.y, g.end.y);
  const rectangle = g.options.eraserMode === 'rect' && !cancel && left < right && top < bottom;
  if (rectangle) {
    for(const t of g.targets){
      const layer={...t.layer,canvas:t.canvas};
      const halfWidth=layer.width*layer.scale/2,halfHeight=layer.height*layer.scale/2,angle=layer.rotation*Math.PI/180;
      const radiusX=Math.abs(Math.cos(angle))*halfWidth+Math.abs(Math.sin(angle))*halfHeight;
      const radiusY=Math.abs(Math.sin(angle))*halfWidth+Math.abs(Math.cos(angle))*halfHeight;
      if(layer.x+radiusX<=left||layer.x-radiusX>=right||layer.y+radiusY<=top||layer.y-radiusY>=bottom)continue;
      materializeEraseMask(t);layer.canvas=t.canvas;
      const ctx=t.canvas.getContext('2d');
      const selection = engine.layerMask(layer);
      const tiles = selection && new Map();
      if (selection) engine.captureTiles(layer, rectangleFootprint(layer, left, top, right, bottom), tiles);
      // Map a rectangle on the paper to each rotated/scaled layer.
      ctx.save();ctx.translate(layer.width/2,layer.height/2);ctx.scale((layer.flipX?-1:1)/layer.scale,(layer.flipY?-1:1)/layer.scale);ctx.rotate(-layer.rotation*Math.PI/180);ctx.translate(-layer.x,-layer.y);
      ctx.globalCompositeOperation='destination-out';ctx.fillRect(left,top,right-left,bottom-top);ctx.restore();
      if (selection) engine.maskTiles(layer, tiles, selection);
    }
  }
  // Only the old and new masks survive the gesture. Leave selection tiles
  // and untouched layers out of the history entry.
  const modified = g.targets.filter(t => t.canvas).map(({ layer, before, canvas }) => ({ layer, before, canvas }));
  // A fully covered animated stamp has no visible pixels left. Remove that
  // instance as well as masking partial overlaps, so erasing frees capacity.
  if (rectangle && !engine.selectionCanvas) {
    for(const t of modified)if(t.layer.sprites){
      const l=t.layer,angle=l.rotation*Math.PI/180,c=Math.cos(angle),s=Math.sin(angle);
      t.beforeSprites=l.sprites;t.afterSprites=l.sprites.filter(item=>{
        const dx=(item.x-l.width/2)*l.scale*(l.flipX?-1:1),dy=(item.y-l.height/2)*l.scale*(l.flipY?-1:1),x=l.x+dx*c-dy*s,y=l.y+dx*s+dy*c,r=item.size*l.scale*(Math.abs(c)+Math.abs(s))/2;
        return x-r<left||x+r>right||y-r<top||y+r>bottom;
      });l.sprites=t.afterSprites;
    }
  }
  const undo = () => {
    for (const t of modified) {
      t.layer.eraseMask = t.before;
      if (t.beforeSprites) t.layer.sprites = t.beforeSprites;
    }
  };
  if (cancel) undo();
  else if (modified.length) {
    const bytes = modified.reduce((n, t) => n + t.canvas.width * t.canvas.height * 4 + (t.beforeSprites?.length || 0) * 48, 0);
    const redo = () => {
      for (const t of modified) {
        t.layer.eraseMask = t.canvas;
        if (t.afterSprites) t.layer.sprites = t.afterSprites;
      }
    };
    engine.history.push({ bytes, undo, redo });
  }
  engine.gesture=null;engine.changed();
}

// Keep each object independent while a distortion gesture crosses several layers.
// Only touched layers are materialized. Undo restores animation and transforms.
export function beginPaperWarp(engine,point,options){
  engine.gesture={kind:'paper-warp',options,targets:engine.layers.filter(l=>l.visible&&l.opacity>0).map(layer=>({layer,before:{...layer},last:toLayerPoint(point,layer)}))};
  if(options.warpKind==='zoom')updatePaperWarp(engine,point);
}
export function updatePaperWarp(engine,point){
  const outer=engine.gesture;
  try{for(const target of outer.targets){
    const local=toLayerPoint(point,target.layer),r=(outer.options.radius||120)/target.layer.scale;
    if(local.x+r<0||local.y+r<0||local.x-r>target.layer.width||local.y-r>target.layer.height){target.last=local;if(target.edit)target.edit.last=local;continue;}
    if(!target.edit){
      const canvas=makeCanvas(target.layer.width,target.layer.height);engine.drawLayer(canvas.getContext('2d'),target.layer);
      target.edit={kind:'warp',layer:target.layer,options:outer.options,last:target.last};target.layer.canvas=canvas;
      for(const key of ['frames','sprites','spriteGroups','spriteMask','spriteClip','eraseMask'])delete target.layer[key];
    }
    engine.gesture=target.edit;engine.warpDab(local,{render:false});target.last=local;
  }}finally{engine.gesture=outer;}engine.render();
}
export function endPaperWarp(engine,cancel){
  const targets=engine.gesture.targets.filter(t=>t.edit);
  const assign=(layer,value)=>{for(const key of Object.keys(layer))if(!(key in value))delete layer[key];Object.assign(layer,value);};
  const before=()=>{for(const t of targets)assign(t.layer,t.before);};
  if(cancel)before();else if(targets.length){for(const t of targets)t.after={...t.layer};engine.history.push({bytes:targets.reduce((n,t)=>n+engine.layerPixels(t.before)*4+t.layer.width*t.layer.height*4,0),undo:before,redo:()=>{for(const t of targets)assign(t.layer,t.after);}});}
  engine.gesture=null;engine.changed();
}
