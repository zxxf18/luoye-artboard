import { FRACTAL_PRESETS, FRACTAL_MAX_DEPTH, fractalState, fractalPercentToSize, fractalSizeToPercent, renderFractalCanvas } from './fractal-studio.js';

const FRACTAL_INKS = {
  snowflake: '#329fda', mandala: '#e64f70', sunflower: '#f39918', star: '#975ae4',
  tree: '#299864', romanesco: '#85ac29', carpet: '#be5344', web: '#5d75c3',
  firework: '#f45f46', dandelion: '#2798a8', kaleidoscope: '#9457c0',
  lollipop: '#ec5389', lightning: '#f59a18',
};

export function buildFractalPanel({ getColor }) {
  const panel = document.createElement('section');
  panel.className = 'fractal-params';
  panel.setAttribute('aria-label', '分形参数');
  panel.innerHTML = `
    <div class="fractal-sample" aria-hidden="true"></div>
    <div class="fractal-fields">
      <div class="fractal-field fractal-size-field">
        <span>大小</span>
        <input id="fractal-size" type="range" min="0" max="100" step="1" value="${fractalSizeToPercent(fractalState.size)}" aria-label="分形大小百分比">
        <output id="fractal-size-value" for="fractal-size">${fractalSizeToPercent(fractalState.size)}%</output>
      </div>
      <div class="fractal-field fractal-depth-field">
        <span>分形次数</span>
        <div class="fractal-stepper">
          <button type="button" id="fractal-depth-down" aria-label="减少分形次数">−</button>
          <output id="fractal-depth-value"></output>
          <button type="button" id="fractal-depth-up" aria-label="增加分形次数">＋</button>
        </div>
      </div>
    </div>
    <button class="fractal-ink" type="button" aria-pressed="true"><i></i><span>原色</span></button>`;
  const sample = panel.querySelector('.fractal-sample');
  const ink = panel.querySelector('.fractal-ink');
  const down = panel.querySelector('#fractal-depth-down');
  const up = panel.querySelector('#fractal-depth-up');
  const list = document.createElement('div');
  list.className = 'fractal-presets';
  list.setAttribute('role', 'group');
  list.setAttribute('aria-label', '分形图案');

  let original = true;
  function highlight(color) {
    for (const swatch of document.getElementById('swatches').children) {
      swatch.setAttribute('aria-pressed', String(swatch.dataset.color === color));
    }
  }

  function refresh() {
    fractalState.color = original ? FRACTAL_INKS[fractalState.preset] : getColor();
    ink.setAttribute('aria-pressed', String(original));
    // Only highlight a swatch if its colour will actually be used.
    highlight(original ? null : fractalState.color);
    down.disabled = fractalState.depth <= 1;
    up.disabled = fractalState.depth >= FRACTAL_MAX_DEPTH;
    panel.querySelector('#fractal-depth-value').textContent = fractalState.depth;
    sample.replaceChildren(renderFractalCanvas({ size: 192 }));
    for (const card of list.children) {
      card.setAttribute('aria-pressed', String(card.dataset.fractalPreset === fractalState.preset));
    }
  }

  panel.querySelector('#fractal-size').oninput = event => {
    fractalState.size = fractalPercentToSize(event.target.value);
    panel.querySelector('#fractal-size-value').textContent = event.target.value + '%';
  };
  down.onclick = () => { fractalState.depth--; refresh(); };
  up.onclick = () => { fractalState.depth++; refresh(); };
  ink.onclick = () => { original = !original; refresh(); };
  document.addEventListener('palettechange', event => {
    if (panel.hidden || event.detail?.target === 'background') return;
    original = false;
    refresh();
  });

  function hide() {
    if (original && !panel.hidden) highlight(getColor());
    panel.hidden = true;
  }

  function showPresets(subtools) {
    panel.hidden = false;
    // Draw the thumbnails only on first use. These are small, fixed-depth
    // versions of the actual patterns, independent of the live sample.
    if (!list.childElementCount) {
      for (const preset of FRACTAL_PRESETS) {
        const card = document.createElement('button');
        card.type = 'button';
        card.className = 'subtool-card fractal-preset-card';
        card.dataset.fractalPreset = preset.id;
        card.title = preset.hint;
        const art = renderFractalCanvas({ preset: preset.id, color: FRACTAL_INKS[preset.id], size: 120, depth: 2 });
        art.setAttribute('aria-hidden', 'true');
        card.append(art, Object.assign(document.createElement('span'), { textContent: preset.name }));
        card.onclick = () => { fractalState.preset = preset.id; refresh(); };
        list.append(card);
      }
    }
    refresh();
    subtools.append(list);
  }
  return { panel, showPresets, hide };
}
