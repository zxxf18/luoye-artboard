import { SCRATCH_DEFAULTS, SCRATCH_GRADIENTS, makeCanvas, paintScratchBase, paintScratchCover } from '../core/engine.js';
import { playfulIcon } from './playful-icons.js';
import { eraserRibbonSegment } from '../core/brushes.js';

const scratchCovers = [
  ['night', '星夜', SCRATCH_DEFAULTS.color, SCRATCH_DEFAULTS.secondaryColor],
  ['lagoon', '深海', '#10354f', '#166467'],
  ['grape', '葡萄紫', '#4b1f60', '#902e64'],
  ['ginkgo', '银杏金', '#c99559', '#f0d49f'],
  ['mint', '薄荷青', '#74a99e', '#b7ded7'],
  ['space', '星空紫', '#55557a', '#a29ac4'],
  ['peach', '蜜桃橙', '#df8a68', '#f4c39b'],
  ['ocean', '海风蓝', '#4b88b8', '#9ed1e4'],
];
const scratchReveals = [
  ['rainbow', '彩虹'], ['aurora', '极光'], ['sunset', '晚霞'],
  ['clear', '透明（露出下面的画）'], ['white', '白色', '#fffdf8'],
  ['cream', '奶油', '#f9e7be'], ['sky', '天空', '#cfe9f5'],
];

function scratchSwatches(kind) {
  if (kind === 'cover') return scratchCovers.map(([id, name, color, secondaryColor]) =>
    ({ id, name, background: `linear-gradient(135deg,${color},${secondaryColor})`, style: { color, secondaryColor } }));
  return scratchReveals.map(([id, name, solid]) => {
    const baseMode = solid ? 'solid' : id === 'clear' ? 'transparent' : id;
    const background = solid || (id === 'clear'
      ? 'repeating-conic-gradient(#dbd4c8 0% 25%, #fff 0% 50%) 50% / 12px 12px'
      : `linear-gradient(135deg,${SCRATCH_GRADIENTS[id].join(',')})`);
    return { id, name, background, style: { baseMode, baseColor: solid || SCRATCH_DEFAULTS.baseColor, baseSecondaryColor: '' } };
  });
}

// Miniature finished cards. Paint the actual cover and reveal gradients so
// the picture shows what a child can scratch out, without touching the paper.
function scratchSample(style, path) {
  const canvas = makeCanvas(200, 104, false);
  canvas.setAttribute('aria-hidden', 'true');
  const ctx = canvas.getContext('2d');
  paintScratchCover(ctx, canvas.width, canvas.height, style);
  ctx.globalCompositeOperation = 'destination-out';
  ctx.lineWidth = 6;
  ctx.lineCap = ctx.lineJoin = 'round';
  ctx.stroke(new Path2D(path));
  ctx.globalCompositeOperation = 'destination-over';
  paintScratchBase(ctx, canvas.width, canvas.height, style);
  return canvas;
}

const scratchExamples = [
  ['night', 'rainbow', '彩虹', 'M26 80a74 67 0 0 1 148 0M41 80a59 52 0 0 1 118 0M56 80a44 37 0 0 1 88 0M71 80a29 22 0 0 1 58 0M24 24h15M31 17v15M162 26h14M169 19v14'],
  ['lagoon', 'aurora', '极光', 'M22 51Q63 0 131 51Q63 102 22 51ZM131 51L173 22Q165 51 173 80ZM64 28Q80 52 64 74M44 48h2M98 34Q82 12 62 12L64 26M30 16h1M14 30h1M89 69Q103 90 119 83L110 62'],
  ['grape', 'sunset', '晚霞', 'M65 64a35 35 0 1 1 70 0M28 64h144M51 76h98M74 89h51M100 9v8M40 23l12 10M160 23l-12 10M23 45l16 4M177 45l-16 4'],
  ['ginkgo', 'white', '银杏金', 'M100 88Q91 62 55 58L27 25Q60 8 87 18L100 38L114 18Q145 8 173 25L145 58Q109 62 100 88ZM100 86L63 28M100 86L137 28M100 86V43M23 67h15M30 60v14M164 73h15M172 66v14'],
];

export function buildScratchPanel({ palette }) {
  const panel = document.createElement('section');
  panel.className = 'scratch-style-panel';
  panel.setAttribute('aria-label', '刮刮画参数');
  panel.innerHTML = '<div class="scratch-color-grid"></div><div class="scratch-size-row"></div>';
  const grid = panel.firstElementChild;
  const rows = {};
  const request = detail => document.dispatchEvent(new CustomEvent('scratch-style-change', { detail }));
  let current = null;

  for (const [kind, label] of [['cover', '纸面'], ['base', '刮开后']]) {
    const group = document.createElement('div');
    group.className = 'scratch-style-group';
    group.dataset.scratchKind = kind;
    group.innerHTML = `<span class="scratch-style-label">${label}</span><div class="scratch-style-choices" role="group" aria-label="${label}"></div>`;
    const row = group.lastElementChild;
    const choices = scratchSwatches(kind);
    for (const { id, name, background, style } of choices) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'scratch-style-chip';
      button.dataset.scratchStyle = id;
      button.title = name;
      button.setAttribute('aria-label', name);
      button.style.setProperty('--scratch-chip', background);
      button.style.background = background;
      button.onclick = () => request(style);
      row.append(button);
    }
    const custom = document.createElement('button');
    custom.type = 'button';
    custom.className = 'scratch-style-custom';
    custom.title = '自选颜色';
    custom.setAttribute('aria-label', kind === 'cover' ? '自选纸面颜色' : '自选刮开的颜色');
    custom.innerHTML = '<span class="scratch-plus-mark">+</span>';
    custom.onclick = () => palette.openCustom({
      value: (current || SCRATCH_DEFAULTS)[kind === 'cover' ? 'color' : 'baseColor'],
      title: custom.getAttribute('aria-label'),
      onApply: value => request(kind === 'cover' ? { color: value, secondaryColor: '' }
        : { baseMode: 'solid', baseColor: value, baseSecondaryColor: '' }),
    });
    row.append(custom);
    grid.append(group);
    rows[kind] = { row, custom, choices };
  }

  const sidebar = document.createElement('div');
  sidebar.className = 'scratch-sidebar';
  const examples = document.createElement('div');
  examples.className = 'scratch-examples';
  const presets = scratchExamples.map(([cover, base, name, path]) => {
    const style = { ...rows.cover.choices.find(item => item.id === cover).style,
      ...rows.base.choices.find(item => item.id === base).style };
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'subtool-card scratch-preset';
    button.textContent = name;
    button.onclick = () => request(style);
    examples.append(button);
    return { button, style, path };
  });
  const action = (type, icon, name, title) => {
    const button = document.createElement('button');
    button.className = 'subtool-card scratch-' + type + '-card';
    button.type = 'button';
    button.title = title;
    button.innerHTML = playfulIcon(icon) + '<span>' + name + '</span>';
    button.onclick = () => document.dispatchEvent(new Event('scratch-' + type));
    return button;
  };
  const remove = action('remove', 'new-paper', '去掉刮刮画', '移除覆盖层和底色，完整恢复画面；可以撤销');
  sidebar.append(examples, action('reset', 'scratch', '重新覆盖', '恢复覆盖层，可以再次刮开'), remove);

  let tip = 'round';
  const tips = document.createElement('div');
  tips.className = 'scratch-tips';
  tips.setAttribute('role', 'group');
  tips.setAttribute('aria-label', '刮笔');
  for (const [id, label] of [['round', '圆头'], ['dots', '圆点'], ['stars', '星星']]) {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.tip = id;
    button.setAttribute('aria-pressed', String(tip === id));
    button.onclick = () => {
      tip = id;
      for (const item of tips.children) item.setAttribute('aria-pressed', String(item === button));
    };
    const sample = makeCanvas(164, 52, false);
    sample.setAttribute('aria-hidden', 'true');
    button.append(sample, Object.assign(document.createElement('span'), { textContent: label }));
    tips.append(button);
  }

  function renderTip(button, style) {
    const id = button.dataset.tip, sample = button.firstElementChild;
    const ctx = sample.getContext('2d');
    ctx.clearRect(0, 0, 164, 52);
    ctx.save();
    paintScratchCover(ctx, 164, 52, style);
    const gesture = { layer: { scale: 1 }, options: { tool: 'scratch', scratchTip: id, size: id === 'round' ? 12 : 26, opacity: 1, color: '#000000' } };
    const start = { x: 17, y: 26 };
    eraserRibbonSegment(ctx, gesture, start, start);
    eraserRibbonSegment(ctx, gesture, start, { x: 147, y: 26 });
    ctx.globalCompositeOperation = 'destination-over';
    paintScratchBase(ctx, 164, 52, style);
    ctx.restore();
  }

  // The actual layer is authoritative after history navigation, file load,
  // failed edits, and repeated entry. A stroke leaves this reference intact.
  function sync(style) {
    if (style === current) return;
    current = style;
    remove.disabled = !style;
    for (const button of tips.children) renderTip(button, style || SCRATCH_DEFAULTS);
    const matches = patch => style && Object.keys(patch).every(key =>
      (key === 'baseColor' && patch.baseMode !== 'solid') || patch[key] === style[key]);
    for (const [kind, { row, custom, choices }] of Object.entries(rows)) {
      const selected = choices.find(item => matches(item.style));
      for (const item of row.children) {
        item.setAttribute('aria-pressed', String(!!style && (selected ? item.dataset.scratchStyle === selected.id : item === custom)));
      }
      const color = !selected && style ? style[kind === 'cover' ? 'color' : 'baseColor'] : '';
      custom.toggleAttribute('data-has-color', !!color);
      custom.style.background = color;
    }
    for (const { button, style: preset } of presets) button.setAttribute('aria-pressed', String(!!matches(preset)));
  }
  function showPresets(subtools) {
    for (const { button, style, path } of presets) {
      if (!button.querySelector('canvas')) button.prepend(scratchSample(style, path));
    }
    subtools.append(sidebar);
  }
  return { panel, sizeRow: panel.lastElementChild, tips, getTip: () => tip, showPresets, sync };
}
