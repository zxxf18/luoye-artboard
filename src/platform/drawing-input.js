import { rgbHex, usesPixelPen } from '../core/brushes.js';
import { collectPointerSamples, createLatestFrameQueue, isHighFrequencyEraser } from '../core/input-sampling.js';
import { toUnifiedPointer } from '../core/pointer.js';
import { previewFractal } from '../ui/fractal-placement.js';

function mountFilterTarget(engine) {
  const target = document.createElement('div');
  target.className = 'filter-target';
  target.hidden = true;
  target.setAttribute('aria-hidden', 'true');
  document.getElementById('sheet').append(target);

  function position(point, rect) {
    const x = Math.max(0, Math.min(engine.width, point.x));
    const y = Math.max(0, Math.min(engine.height, point.y));
    target.style.transform = `translate(${x / engine.width * rect.width}px,${y / engine.height * rect.height}px) translate(-50%,-50%)`;
    return { x, y };
  }

  return {
    show(radius, point, rect) {
      target.style.width = `${radius * 200 / engine.width}%`;
      target.style.height = `${radius * 200 / engine.height}%`;
      position(point, rect);
      target.hidden = false;
    },
    position,
    hide() { target.hidden = true; },
  };
}

export function mountDrawingInput({
  engine, tools, run, toast, isBusy, onRelease,
  studio, creative, materials, assist, classic, styledText, layerPanel,
}) {
  const el = id => document.getElementById(id);
  const canvas = engine.canvas, size = el('size');
  const filterTarget = mountFilterTarget(engine);
  const warping = () => ['warp', 'paper-warp'].includes(engine.gesture?.kind);
  const warpQueue = createLatestFrameQueue(point => {
    if (pointerId !== undefined && warping()) engine.update(point);
  });
  let pointerId, fractal, filter, stampTimer, hoverPoint;

  function previewStamp(point) {
    hoverPoint = point;
    const previous = engine.stampPreview;
    const next = point && engine.stampImages?.length ? { point, size: Number(size.value) } : null;
    if (previous == null && !next) return;
    if (previous && next && previous.point.x === point.x && previous.point.y === point.y && previous.size === next.size) return;
    engine.stampPreview = next;
    engine.render();
  }

  function begin(pointer, ctrlKey, rect) {
    const tool = tools.getTool(), color = tools.getColor();
    const point = { x: pointer.x, y: pointer.y };
    if (tool === 'clone' && (ctrlKey || studio.pickingClone())) {
      engine.setCloneSource(point);
      studio.clonePicked();
      toast('仿制源点已设定');
      return;
    }
    if (tool === 'picker') {
      const picked = rgbHex(engine.sampleColor(point));
      if (ctrlKey) {
        el('background-color').value = picked;
        el('background-color').dispatchEvent(new Event('input'));
      } else tools.setColor(picked);
      tools.setTool('pen');
      return;
    }
    if (tool === 'text') return styledText.open(point);
    if (tool === 'fractal') {
      fractal = previewFractal(engine, point, rect);
      return;
    }
    if (tool === 'board-filter') {
      filter = creative.options();
      filterTarget.show(filter.radius, point, rect);
      return;
    }
    if (tool === 'move') {
      const hit = engine.pickLayer(point);
      if (!hit) return toast('请点住画里的小伙伴或笔迹来移动，背景会留在最下面');
      engine.activeId = hit.id;
      layerPanel.render();
    }

    // Create a layer before the recorder enters begin/addVertex. It needs a
    // separate addLayer event to keep IDs stable across cancellation and replay.
    if (tool === 'stamp' && engine.fairyMode !== 'dynamic') engine.ensureDrawingLayer('魔法袋笔迹');
    else if (tool === 'pen' || (tools.isShape(tool) && !engine.path)) engine.ensureDrawingLayer();
    if (tool === 'scratch') {
      // A low-opacity brush or a narrow nib must never leave the foil half-covered.
      return engine.begin(point, {
        tool, color, ...assist.options(), size: classic.strokeSize(), scratchTip: classic.scratchTip(),
        opacity: 1, ratio: 1, brush: 'pencil', pointerType: pointer.pointerType,
      });
    }
    const options = {
      tool, color, opacity: Number(el('opacity').value) / 100,
      ...studio.options(), ...materials.options(), ...assist.options(),
    };
    if (tool === 'polygon' || tool === 'bezier' || (tool === 'select' && options.selectionShape === 'bezier')) {
      if (tool === 'select') options.tool = 'select-bezier';
      engine.addVertex(point, { ...options, size: Number(size.value) });
      return;
    }
    engine.begin(point, {
      ...options, ...creative.options(), size: classic.strokeSize(), brush: el('brush').value,
      pointerType: pointer.pointerType, pressure: pointer.pressure,
    });
  }

  function startPointer(event) {
    if (isBusy() || pointerId !== undefined || event.button !== 0) return;
    el('toast').classList.remove('visible');
    event.preventDefault();
    canvas.focus({ preventScroll: true });
    try {
      const rect = canvas.getBoundingClientRect();
      begin(toUnifiedPointer(event, source => engine.point(source, rect), 'down'), event.ctrlKey, rect);
    } catch (error) {
      finish({ cancel: true });
      toast(error.message);
      return;
    }
    if (!fractal && !filter && !engine.gesture) return;
    pointerId = event.pointerId;
    try {
      canvas.setPointerCapture(pointerId);
    } catch {
      // A WebView may lack pointer capture. Still release a drag ending off paper.
      window.addEventListener('pointerup', endPointer);
      window.addEventListener('pointercancel', endPointer);
    }
    if (tools.getTool() === 'stamp') stampTimer = setInterval(() => engine.repeatStamp(), 160);
  }

  function movePointer(event) {
    const raw = event.type === 'pointerrawupdate';
    const gesture = engine.gesture;
    if (pointerId !== undefined && event.pointerId !== pointerId) return;
    const erasing = isHighFrequencyEraser(gesture?.options);
    if (raw && (pointerId === undefined || !erasing)) return;
    const preview = !raw && tools.getTool() === 'stamp';
    if (pointerId === undefined && !preview) return;
    // All coalesced samples use one layout read. Ordinary hover needs none.
    const rect = canvas.getBoundingClientRect();
    if (preview) previewStamp(engine.point(event, rect));
    if (fractal) return fractal.update(engine.point(event, rect));
    if (filter) return filterTarget.position(engine.point(event, rect), rect);
    if (!gesture || pointerId === undefined) return;
    if (warping()) return warpQueue.enqueue(engine.point(event, rect));
    // Once raw samples arrive, the following pointermove can replay older
    // positions. Keep its newest point only, so erasing never runs backwards.
    if (raw) gesture.rawPointerSampling = true;
    const samples = !raw && gesture.rawPointerSampling ? [event] : collectPointerSamples(event, erasing);
    for (const sample of samples) {
      const point = engine.point(sample, rect);
      // Unlike an ordinary pen, a paper eraser reapplies its entire mask on
      // each update. A duplicate endpoint would deepen the soft eraser.
      if (erasing && gesture.kind === 'paper-erase' && gesture.end.x === point.x && gesture.end.y === point.y) continue;
      engine.update(point);
    }
  }

  function release() {
    const id = pointerId;
    pointerId = undefined;
    if (id === undefined) return;
    window.removeEventListener('pointerup', endPointer);
    window.removeEventListener('pointercancel', endPointer);
    onRelease();
    if (canvas.hasPointerCapture?.(id)) canvas.releasePointerCapture(id);
  }

  // Pointer up, lost capture, blur and tool changes commit a stroke. Only
  // a deliberate pointer up applies a filter or adds a final pixel-pen point.
  function finish({ cancel = false, up } = {}) {
    clearInterval(stampTimer);
    if (fractal) {
      const placement = fractal;
      fractal = undefined;
      placement.hide();
      release();
      if (up) run(() => placement.commit(engine.point(up)));
      return;
    }
    const pending = filter;
    let target;
    try {
      if (pending) {
        if (up) {
          const rect = canvas.getBoundingClientRect();
          target = filterTarget.position(engine.point(up, rect), rect);
        }
      } else {
        if (cancel) warpQueue.cancel();
        else warpQueue.flush();
        if (up && engine.gesture && (usesPixelPen(engine.gesture.options) || engine.gesture.options.tool === 'scratch')) engine.update(engine.point(up));
        engine.end(cancel);
      }
    } finally {
      if (pending) {
        filter = undefined;
        filterTarget.hide();
      }
      release();
      if (!up) previewStamp(null);
    }
    if (target) run(() => engine.applyBoardFilter(pending.filterKind, { ...pending, ...target }));
  }

  function endPointer(event) {
    if (event.pointerId !== pointerId) return;
    finish({ cancel: event.type === 'pointercancel', up: event.type === 'pointerup' ? event : null });
  }

  canvas.addEventListener('pointerdown', startPointer);
  canvas.addEventListener('pointermove', movePointer);
  canvas.addEventListener('pointerrawupdate', movePointer);
  canvas.addEventListener('pointerleave', event => {
    if (pointerId === undefined || pointerId === event.pointerId) previewStamp(null);
  });
  canvas.addEventListener('dblclick', () => run(() => engine.finishPath()));
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) canvas.addEventListener(type, endPointer);
  size.addEventListener('input', () => previewStamp(hoverPoint));
  window.addEventListener('blur', () => finish());
  return {
    get active() { return pointerId !== undefined; },
    finish: () => finish(),
    cancel() { engine.finishPath(true); finish({ cancel: true }); },
  };
}
