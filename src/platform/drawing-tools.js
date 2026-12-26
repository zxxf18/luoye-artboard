// The ready message sent to native hosts also uses these stable tool IDs.
export const drawingToolHints = {
  pen: '拿起画笔，把想象画下来',
  eraser: '轻轻擦掉画纸上已有的笔迹',
  fill: '点击画纸里想填色的区域',
  move: '拖动当前图层，让小伙伴找到好位置',
  line: '按住拖动，画一条直线',
  rect: '按住拖动，画一个矩形',
  ellipse: '按住拖动，画一个椭圆',
  text: '点击画面，放上想说的话',
  picker: '点击画面，取一个喜欢的颜色',
  select: '拖动圈选，可直接复制、剪切；切换工具会取消圈选',
  magic: '设置公差，点击选择颜色相连的区域',
  stamp: '选好图案和大小，在画纸上拖一拖',
  clone: 'Ctrl 点选仿制源，再拖动复制；也可用工具选项设置源点',
  warp: '推拉：拖动变形；缩放：点击或拖动。负速度用于反向变形',
  'board-filter': '在画纸上点击或拖动选定滤镜位置，松手应用',
  fractal: '点一下印图案，拖一拖改变大小和方向',
  scratch: '选一支刮笔，拖一拖，露出藏起来的颜色',
};

function drawingHint(tool) {
  if (tool === 'polygon' || tool === 'bezier') return '点击添加顶点／控制点，Enter 或双击完成，Esc 取消';
  return drawingToolHints[tool] || '按住拖动，绘制选定的几何形状';
}

export function mountDrawingTools({ engine, toast, finishInput, switchPenSettings, onToolChange }) {
  const el = id => document.getElementById(id);
  const canvas = el('painting'), size = el('size'), opacity = el('opacity');
  let tool = 'pen', color = '#000000';
  let shapeStyle = { size: 8, opacity: 100 }, stampSize = 160, scratchSize = 54, previousSize;
  let shapes;

  function isShape(id) {
    // The studio mounts its geometry menu after the initial pen. Both layer
    // routing and size restoration use that same set of variants.
    shapes ??= new Set(Array.from(el('geometry').options, option => option.value));
    return shapes.has(id);
  }

  function syncTool() {
    canvas.dataset.tool = tool;
    canvas.dataset.brush = el('brush').value;
    const hint = el('tool-hint');
    hint.textContent = hint.title = drawingHint(tool);
  }

  function switchSettings(next) {
    const leavingShape = isShape(tool), enteringShape = isShape(next);
    if (leavingShape && !enteringShape) {
      shapeStyle = { size: Number(size.value), opacity: Number(opacity.value) };
    }
    if (tool === 'stamp') {
      stampSize = Number(size.value);
      engine.resetStampProgress();
    }
    if (tool === 'scratch') {
      scratchSize = Number(size.value);
      size.value = previousSize;
      el('size-value').textContent = size.value;
    }
    switchPenSettings(tool, next);
    if (next === 'scratch') {
      previousSize = Number(size.value);
      size.value = scratchSize;
      el('size-value').textContent = size.value;
    }
    if (next === 'stamp') {
      size.value = stampSize;
      el('size-value').textContent = size.value;
    } else if (!leavingShape && enteringShape) {
      size.value = shapeStyle.size;
      el('size-value').textContent = size.value;
      opacity.value = shapeStyle.opacity;
      el('opacity-value').textContent = opacity.value + '%';
    }
  }

  function setTool(next) {
    finishInput();
    if (next === 'scratch' && tool !== 'scratch') {
      try { engine.prepareScratchCard(); }
      catch (error) { toast(error.message); return; }
    }
    if (tool !== next) {
      if (engine.path) engine.finishPath(true);
      engine.clearSelection();
      switchSettings(next);
    }
    tool = next;
    syncTool();
    onToolChange(tool);
    document.dispatchEvent(new Event('toolchange'));
  }

  function syncColor() {
    el('color').value = color;
    for (const button of el('swatches').children) button.setAttribute('aria-pressed', button.dataset.color === color);
  }

  function setColor(next) {
    finishInput();
    color = next;
    syncColor();
    document.dispatchEvent(new Event('palettechange'));
  }

  const palette = ['#000000','#285b49','#759667','#aeca96','#e0b24a','#ed9448','#d9715f','#cf6f83','#b398b7','#7694b9','#68a9ae','#ffffff'];
  for (const swatch of palette) {
    const button = document.createElement('button');
    button.className = 'swatch';
    button.dataset.color = swatch;
    button.style.background = swatch;
    button.style.setProperty('--swatch', swatch);
    button.setAttribute('aria-label', '颜色 ' + swatch);
    button.onclick = () => setColor(swatch);
    el('swatches').append(button);
  }
  el('color').oninput = event => setColor(event.target.value);
  el('size').oninput = () => { el('size-value').textContent = size.value; };
  el('opacity').oninput = () => { el('opacity-value').textContent = opacity.value + '%'; };
  syncTool();
  syncColor();
  return { getTool: () => tool, setTool, getColor: () => color, setColor, isShape };
}
