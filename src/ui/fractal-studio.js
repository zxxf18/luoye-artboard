import { makeCanvas } from '../core/engine.js';

// 缩略图、预览与作品图层复用同一组图案。角度由图层保存，图案始终正向绘制。
export const FRACTAL_PRESETS = Object.freeze([
  { id: 'snowflake', name: '小雪花', hint: '六条圆胳膊层层开出小雪花' },
  { id: 'mandala', name: '窗花', hint: '一圈圈花瓣转出来的窗花' },
  { id: 'sunflower', name: '太阳花', hint: '按黄金角度排出的花盘' },
  { id: 'star', name: '星星花', hint: '大星星尖上再开小星星' },
  { id: 'tree', name: '分形树', hint: '每根枝条再长两根，梢头开花' },
  { id: 'romanesco', name: '花菜塔', hint: '一颗颗小塔按三瓣转着长' },
  { id: 'carpet', name: '花毯', hint: '方巾中间镂空，一层套一层' },
  { id: 'web', name: '蜘蛛网', hint: '一圈一圈织出来的大网' },
  { id: 'firework', name: '烟花', hint: '亮点一圈圈炸开像烟花' },
  { id: 'dandelion', name: '蒲公英', hint: '一圈圈小伞兵准备起飞' },
  { id: 'kaleidoscope', name: '万花筒', hint: '转一转就是一朵新花' },
  { id: 'lollipop', name: '棒棒糖', hint: '一圈圈绕出来的糖果' },
  { id: 'lightning', name: '闪电', hint: '一道闪电分出小闪电' },
]);

const FRACTAL_VIEWBOX = 218;
export const FRACTAL_MAX_DEPTH = 6;
export const FRACTAL_SIZE_RANGE = Object.freeze({ min: 120, max: 920 });

/** 滑杆对孩子展示 0–100% 的百分比，内部仍按像素渲染；两端对齐范围。 */
export function fractalPercentToSize(percent) {
  const value = Math.round(Number(percent));
  if (!Number.isFinite(value) || value < 0 || value > 100) {
    throw new Error('分形大小百分比需要在 0 到 100 之间。');
  }
  return FRACTAL_SIZE_RANGE.min + Math.round((FRACTAL_SIZE_RANGE.max - FRACTAL_SIZE_RANGE.min) * value / 100);
}

export function fractalSizeToPercent(size) {
  const value = Math.round(Number(size));
  if (!Number.isFinite(value) || value < FRACTAL_SIZE_RANGE.min || value > FRACTAL_SIZE_RANGE.max) {
    throw new Error(`分形大小需要在 ${FRACTAL_SIZE_RANGE.min} 到 ${FRACTAL_SIZE_RANGE.max} 之间。`);
  }
  return Math.round((value - FRACTAL_SIZE_RANGE.min) * 100 / (FRACTAL_SIZE_RANGE.max - FRACTAL_SIZE_RANGE.min));
}

const FRACTAL_DEFAULTS = Object.freeze({ preset: 'snowflake', color: '#285b49', size: 420, depth: 2 });
export const fractalState = { ...FRACTAL_DEFAULTS };

export function normalizeFractalDepth(value) {
  const depth = Math.round(Number(value));
  if (!Number.isFinite(depth) || depth < 1 || depth > FRACTAL_MAX_DEPTH) {
    throw new Error(`分形次数需要在 1 到 ${FRACTAL_MAX_DEPTH} 之间。`);
  }
  return depth;
}

/** 主色直接来自调色板。明暗层分别设上限、下限，让白色或黑色也有清楚的轮廓。 */
function fractalShades(color) {
  const main = /^#[0-9a-f]{6}$/i.test(color) ? String(color) : FRACTAL_DEFAULTS.color;
  const [r, g, b] = main.slice(1).match(/../g).map(c => parseInt(c, 16) / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  const lightness = (max + min) * 50;
  const hue = d < .04 ? 215 : 60 * (max === r ? (g - b) / d : max === g ? (b - r) / d + 2 : (r - g) / d + 4);
  const saturation = d < .04 ? 18 : Math.min(93, 52 + d * 50);
  const tint = (shift, l) => `hsl(${Math.round(hue + shift + 360) % 360}, ${Math.round(saturation)}%, ${Math.round(l)}%)`;
  const dark = tint(-9, 15 + lightness * .24);
  return {
    main, dark,
    ink: .21 * r + .72 * g + .07 * b > .78 ? dark : main,
    mid: tint(12, 42 + lightness * .2),
    light: tint(-16, 74 + lightness * .13),
    cream: '#fff9e2',
    accent: r > .75 && g > .56 && b < .5 ? '#fa745c' : '#ffc54c',
  };
}

function circle(ctx, x, y, r, color) {
  ctx.fillStyle = color;
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
}

function capsule(ctx, x1, y1, x2, y2, w, color) {
  ctx.strokeStyle = color;
  ctx.lineWidth = w;
  ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
}

function bead(ctx, x, y, r, color, shades) {
  circle(ctx, x, y, r, shades.dark);
  circle(ctx, x, y, r * .8, color);
  circle(ctx, x - r * .22, y - r * .26, r * .26, shades.cream);
}

// 第一个分支朝上，后续分支绕中心等角度旋转。图案使用半径 100 的局部坐标。
function rosette(ctx, count, draw, angle = 0) {
  ctx.save();
  ctx.rotate(angle);
  for (let i = 0; i < count; i++) {
    draw(i);
    ctx.rotate(Math.PI * 2 / count);
  }
  ctx.restore();
}

function fillStar(ctx, x, y, r, color, rotation = -Math.PI / 2) {
  ctx.fillStyle = color;
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = rotation + i * Math.PI / 5, rr = i % 2 ? r * .48 : r;
    const px = x + Math.cos(a) * rr, py = y + Math.sin(a) * rr;
    if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py);
  }
  ctx.closePath(); ctx.fill();
}

function fillPetal(ctx, start, end, width, color) {
  const y = -(start + end) / 2;
  ctx.fillStyle = color;
  ctx.beginPath(); ctx.moveTo(0, -start);
  ctx.quadraticCurveTo(-width * 2, y, 0, -end);
  ctx.quadraticCurveTo(width * 2, y, 0, -start);
  ctx.fill();
}

function drawSnowflake(ctx, depth, s) {
  rosette(ctx, 6, () => {
    const count = depth + 1;
    capsule(ctx, 0, 0, 0, -92, 12, s.dark);
    capsule(ctx, 0, 0, 0, -92, 8, s.main);
    for (let i = 0; i < count; i++) {
      const t = i / (count - 1), y = -24 - 50 * t, x = 25 - t * 13;
      for (const sign of [-1, 1]) {
        capsule(ctx, 0, y, sign * x, y - x, 11 - depth, s.dark);
        capsule(ctx, 0, y, sign * x, y - x, 8 - depth, i % 2 ? s.mid : s.light);
      }
    }
    bead(ctx, 0, -94, 7, s.light, s);
    ctx.save(); ctx.rotate(Math.PI / 6);
    fillPetal(ctx, 4, 60, 6, s.mid);
    bead(ctx, 0, -67, 5, s.accent, s);
    ctx.restore();
  });
  rosette(ctx, 6, () => fillPetal(ctx, 0, 28, 8, s.light));
  bead(ctx, 0, 0, 13, s.accent, s);
}

function drawMandala(ctx, depth, s) {
  const colors = [s.main, s.light, s.mid];
  for (let ring = 0; ring <= depth; ring++) {
    const r = 99 - ring * 65 / depth;
    rosette(ctx, 8, () => {
      fillPetal(ctx, 0, r, r * .206, s.dark);
      fillPetal(ctx, 3, r * .95, r * .175, colors[ring % 3]);
      circle(ctx, 0, -r * .80, r * .047, ring % 2 ? s.ink : s.accent);
    }, ring * Math.PI / 8);
  }
  bead(ctx, 0, 0, 14, s.accent, s);
}

function drawSunflower(ctx, depth, s) {
  const petals = 10 + depth * 2;
  rosette(ctx, petals, () => fillPetal(ctx, 29, 90, 43 * Math.PI / petals, s.mid), Math.PI / petals);
  rosette(ctx, petals, () => {
    fillPetal(ctx, 30, 101, 60 * Math.PI / petals, s.dark);
    fillPetal(ctx, 32, 97, 52 * Math.PI / petals, s.main);
    fillPetal(ctx, 41, 88, 14 * Math.PI / petals, s.light);
  });
  circle(ctx, 0, 0, 49, s.dark);
  const count = 18 + depth * 22;
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < count; i++) {
    const r = 44 * Math.sqrt(i / count);
    circle(ctx, Math.cos(i * golden) * r, Math.sin(i * golden) * r, 31 / Math.sqrt(count), i % 3 ? s.accent : s.cream);
  }
}

function drawStarFlower(ctx, depth, s) {
  const grow = (x, y, r, rotation, level) => {
    if (level < depth) {
      // 小星星只向外侧生长，避免向内的递归互相遮挡。
      const spread = level < 3 ? 2 : 1;
      for (let i = -spread; i <= spread; i++) {
        const a = rotation + i * Math.PI * 2 / 5;
        grow(x + Math.cos(a) * r * 1.16, y + Math.sin(a) * r * 1.16, r * .4, a, level + 1);
      }
    }
    fillStar(ctx, x, y, r, level % 2 ? s.dark : s.mid, rotation);
    if (r > 2) fillStar(ctx, x, y, r * .82, level % 2 ? s.main : s.light, rotation);
    if (r > 6) fillStar(ctx, x, y, r * .42, s.accent, rotation);
  };
  const extent = 1.16 * (1 - .4 ** (depth - 1)) / .6 + .4 ** (depth - 1);
  grow(0, 5, 96 / extent, -Math.PI / 2, 1);
}

function drawTree(ctx, depth, s) {
  const branch = (x, y, angle, len, w, level) => {
    const ex = x + Math.cos(angle) * len, ey = y + Math.sin(angle) * len;
    capsule(ctx, x, y, ex, ey, w, s.dark);
    capsule(ctx, x, y, ex, ey, w * .53, s.main);
    if (level <= depth) {
      for (const sign of [-1, 1]) branch(ex, ey, angle + sign * .62, len * .71, w * .68, level + 1);
    } else {
      const size = len * .66 + 2;
      ctx.save(); ctx.translate(ex, ey);
      rosette(ctx, 5, () => {
        circle(ctx, 0, -size * .68, size * .5, s.mid);
        circle(ctx, 0, -size * .62, size * .33, s.light);
      }, angle);
      circle(ctx, 0, 0, size * .34, s.accent);
      ctx.restore();
    }
  };
  branch(0, 88, -Math.PI / 2, [0, 76, 66, 60, 56, 54, 52][depth], 17, 1);
  for (const sign of [-1, 1]) {
    capsule(ctx, 0, 89, sign * 24, 89, 11, s.ink);
    capsule(ctx, sign * 15, 88, sign * 29, 73, 8, s.mid);
  }
}

function drawRomanesco(ctx, depth, s) {
  const bud = (x, y, r, level, rotation) => {
    if (level < depth) {
      for (let i = 0; i < 3; i++) {
        const a = rotation + i * Math.PI * 2 / 3;
        bud(x + Math.cos(a) * r * 1.21, y + Math.sin(a) * r * 1.21, r * .56, level + 1, rotation + .5);
      }
    }
    circle(ctx, x, y, r, s.dark);
    circle(ctx, x, y, r * .93, level % 2 ? s.main : s.mid);
    for (let i = 0; i < 3; i++) {
      const a = rotation + i * Math.PI * 2 / 3;
      circle(ctx, x + Math.cos(a) * r * .52, y + Math.sin(a) * r * .52, r * .31, s.light);
    }
    circle(ctx, x, y, r * .25, s.accent);
  };
  const extent = 1.21 * (1 - .56 ** (depth - 1)) / .44 + .56 ** (depth - 1);
  bud(0, 5, 98 / extent, 1, -Math.PI / 2);
}

function drawCarpet(ctx, depth, s) {
  // 先铺色，再用镂空花毯做透明蒙版。
  const side = 186;
  ctx.fillStyle = s.dark;
  ctx.fillRect(-side / 2, -side / 2, side, side);
  const tile = side / 3;
  for (let i = 0; i < 9; i++) {
    if (i === 4) continue;
    const x = (i % 3 - 1) * tile, y = (Math.floor(i / 3) - 1) * tile;
    ctx.fillStyle = i % 2 ? s.main : s.mid;
    ctx.fillRect(x - 30, y - 30, 60, 60);
    ctx.fillStyle = depth % 2 ? s.light : s.accent;
    ctx.fillRect(x - 14, y - 14, 28, 28);
  }
  // 同一层的八块完全相同，逐级复用子块，六层只需 40 次贴图。
  const mask = (width, level) => {
    const canvas = makeCanvas(width, width, false), c = canvas.getContext('2d');
    const third = width / 3;
    if (level === 1) {
      c.fillRect(0, 0, width, width);
      c.clearRect(third, third, third, third);
      return canvas;
    }
    const child = mask(third, level - 1);
    for (let i = 0; i < 9; i++) {
      if (i !== 4) c.drawImage(child, i % 3 * third, Math.floor(i / 3) * third, third, third);
    }
    return canvas;
  };
  ctx.save();
  ctx.globalCompositeOperation = 'destination-in';
  // 每次三等分必须落在整数像素，避免缩略图只采到空洞中心导致整块消失。
  const cells = 3 ** depth;
  ctx.imageSmoothingEnabled = cells > ctx.canvas.width * side / FRACTAL_VIEWBOX;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(mask(cells, depth), -side / 2, -side / 2, side, side);
  ctx.restore();
}

function drawWeb(ctx, depth, s) {
  const spokes = 8, rings = depth + 1;
  rosette(ctx, spokes, () => {
    capsule(ctx, 0, 0, 0, -95, 4, s.dark);
    bead(ctx, 0, -95, 5, s.light, s);
  });
  for (let ring = 1; ring <= rings; ring++) {
    const r = 89 * ring / rings;
    ctx.strokeStyle = ring % 2 ? s.ink : s.mid;
    ctx.lineWidth = 5;
    ctx.beginPath(); ctx.moveTo(r, 0);
    for (let i = 1; i <= spokes; i++) {
      const a = i * Math.PI * 2 / spokes, mid = a - Math.PI / spokes;
      ctx.quadraticCurveTo(Math.cos(mid) * r * .62, Math.sin(mid) * r * .62, Math.cos(a) * r, Math.sin(a) * r);
    }
    ctx.stroke();
  }
  bead(ctx, 0, 0, 10, s.accent, s);
  ctx.save(); ctx.translate(39, 39);
  for (let i = -1; i <= 1; i++) capsule(ctx, -19, i * 10, 19, i * 10, 5, s.dark);
  circle(ctx, 0, 0, 16, s.dark);
  for (const x of [-6, 6]) {
    circle(ctx, x, 0, 5, s.cream);
    circle(ctx, x, 1, 2.4, s.dark);
  }
  ctx.restore();
}

function drawFirework(ctx, depth, s) {
  const count = 6 + depth * 2;
  rosette(ctx, count, i => {
    const r = i % 2 ? 85 : 65;
    capsule(ctx, 0, -28, 0, -r + 15, 7, s.mid);
    capsule(ctx, 0, -21, 0, -r + 24, 4, s.light);
    fillStar(ctx, 0, -r, 12, s.ink);
    circle(ctx, 0, -r, 3.5, s.accent);
    ctx.save(); ctx.rotate(Math.PI / count);
    for (let j = 0; j < 3; j++) circle(ctx, 0, -42 - j * 16, 5 - j, j % 2 ? s.ink : s.accent);
    ctx.restore();
  });
  fillStar(ctx, 0, 0, 30, s.dark);
  fillStar(ctx, 0, 0, 22, s.accent);
}

function drawDandelion(ctx, depth, s) {
  ctx.strokeStyle = s.dark; ctx.lineWidth = 6;
  ctx.beginPath(); ctx.moveTo(0, -20); ctx.quadraticCurveTo(-3, 60, -26, 95); ctx.stroke();
  ctx.save(); ctx.translate(0, -19);
  const count = 11 + depth * 3;
  rosette(ctx, count, i => {
    const r = i % 2 ? 50 : 64;
    capsule(ctx, 0, 0, 0, -r, 2.8, i % 2 ? s.mid : s.ink);
    for (let j = -1; j <= 1; j++) {
      capsule(ctx, 0, -r, j * 7, -r - 11, 2.6, s.ink);
      circle(ctx, j * 7, -r - 11, 3.2, s.mid);
    }
  });
  bead(ctx, 0, 0, 12, s.accent, s);
  ctx.restore();
}

function drawKaleidoscope(ctx, depth, s) {
  const rings = depth + 1;
  for (let ring = 1; ring <= rings; ring++) {
    const r = 16 + 71 * ring / rings;
    rosette(ctx, 8, i => {
      const w = r * .24, h = 13;
      ctx.fillStyle = (i + ring) % 2 ? s.ink : s.mid;
      ctx.beginPath(); ctx.moveTo(0, -r - h); ctx.lineTo(w, -r);
      ctx.lineTo(0, -r + h); ctx.lineTo(-w, -r); ctx.closePath(); ctx.fill();
      ctx.fillStyle = ring % 2 ? s.accent : s.light;
      ctx.beginPath(); ctx.moveTo(0, -r - h); ctx.lineTo(w, -r); ctx.lineTo(0, -r); ctx.fill();
      circle(ctx, 0, -r, w * .19, s.cream);
    }, ring * Math.PI / 8);
  }
  bead(ctx, 0, 0, 15, s.accent, s);
}

function drawLollipop(ctx, depth, s) {
  capsule(ctx, 0, 0, 0, 92, 17, s.dark);
  capsule(ctx, 0, 0, 0, 92, 10, s.cream);
  ctx.save(); ctx.translate(0, -26);
  circle(ctx, 0, 0, 74, s.dark);
  circle(ctx, 0, 0, 69, s.main);
  const turns = 1 + depth * .65, segments = Math.ceil(turns * 48);
  ctx.beginPath(); ctx.moveTo(0, 0);
  for (let i = 1; i <= segments; i++) {
    const t = i / segments, a = t * turns * Math.PI * 2;
    ctx.lineTo(Math.cos(a) * t * 58, Math.sin(a) * t * 58);
  }
  ctx.strokeStyle = s.mid; ctx.lineWidth = 48 / turns; ctx.stroke();
  ctx.strokeStyle = s.cream; ctx.lineWidth = 30 / turns; ctx.stroke();
  circle(ctx, -34, -35, 9, s.cream);
  circle(ctx, -20, -44, 4, s.cream);
  ctx.restore();
  for (const sign of [-1, 1]) {
    circle(ctx, sign * 14, 58, 12, s.mid);
    circle(ctx, sign * 15, 55, 6, s.light);
  }
  bead(ctx, 0, 58, 9, s.accent, s);
}

function drawLightning(ctx, depth, s) {
  function bolt(level) {
    if (level < depth) {
      for (const sign of [-1, 1]) {
        ctx.save();
        ctx.translate(sign * 47, sign * 11);
        ctx.rotate(sign > 0 ? -1.72 : 1.42);
        ctx.scale(.42, .42);
        bolt(level + 1);
        ctx.restore();
      }
    }
    ctx.lineWidth = 7; ctx.strokeStyle = s.dark;
    ctx.fillStyle = level % 2 ? s.main : s.mid;
    ctx.beginPath(); ctx.moveTo(6, -92);
    ctx.lineTo(54, -92); ctx.lineTo(9, -15); ctx.lineTo(44, -15);
    ctx.lineTo(-42, 91); ctx.lineTo(-15, 13); ctx.lineTo(-45, 13);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = s.light;
    ctx.beginPath(); ctx.moveTo(10, -85); ctx.lineTo(22, -85); ctx.lineTo(-31, 4); ctx.fill();
  }
  bolt(1);
  for (const sign of [-1, 1]) {
    fillStar(ctx, sign * 54, sign * 61, 14, s.accent);
    for (let i = 0; i < depth; i++) {
      const angle = -Math.PI * i / 5;
      circle(ctx, sign * (54 + Math.cos(angle) * 23), sign * (61 + Math.sin(angle) * 23), 3.8, i % 2 ? s.mid : s.ink);
    }
  }
}

const PRESET_DRAWERS = {
  snowflake: drawSnowflake, mandala: drawMandala, sunflower: drawSunflower, star: drawStarFlower,
  tree: drawTree, romanesco: drawRomanesco, carpet: drawCarpet, web: drawWeb,
  firework: drawFirework, dandelion: drawDandelion, kaleidoscope: drawKaleidoscope,
  lollipop: drawLollipop, lightning: drawLightning,
};

/** 在 size×size 的画布中心绘制指定分形；返回该画布。 */
export function renderFractalCanvas({ preset = fractalState.preset, size = fractalState.size, color = fractalState.color, depth = fractalState.depth } = {}) {
  const normalized = normalizeFractalDepth(depth);
  if (!Object.hasOwn(PRESET_DRAWERS, preset)) throw new Error('未知的分形图案。');
  const draw = PRESET_DRAWERS[preset];
  const width = Math.min(FRACTAL_SIZE_RANGE.max, Math.max(64, Math.round(Number(size) || FRACTAL_DEFAULTS.size)));
  const canvas = makeCanvas(width, width, false);
  const ctx = canvas.getContext('2d');
  ctx.save();
  ctx.translate(width / 2, width / 2);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.scale(width / FRACTAL_VIEWBOX, width / FRACTAL_VIEWBOX);
  draw(ctx, normalized, fractalShades(color));
  ctx.restore();
  return canvas;
}

/** 点击画纸时把当前分形作为图层放到点击处（可继续移动、缩放）。 */
export function placeFractal(engine, point, overrides = {}) {
  const canvas = renderFractalCanvas(overrides);
  engine.end();
  const preset = FRACTAL_PRESETS.find(item => item.id === (overrides.preset ?? fractalState.preset));
  const rotation = Number.isFinite(overrides.rotation) ? overrides.rotation : 0;
  return engine.addLayer(`分形 · ${preset?.name || '图案'}`, canvas, true, { x: point.x, y: point.y, rotation });
}
