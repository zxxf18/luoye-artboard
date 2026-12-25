import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { themeScene } from '../src/ui/theme-scenes.js';
import { applyTheme, applyStoredTheme } from '../src/ui/theme-ui.js';
import { playfulIcon } from '../src/ui/playful-icons.js';

const root = new URL('../', import.meta.url);
const theme = readFileSync(new URL('src/ui/theme-ui.js', root), 'utf8');
const app = readFileSync(new URL('src/platform/app.js', root), 'utf8');
const display = readFileSync(new URL('src/ui/display-ui.js', root), 'utf8');
const classic = readFileSync(new URL('src/ui/classic-ui.js', root), 'utf8');
const i18n = readFileSync(new URL('src/ui/i18n.js', root), 'utf8');
const scenes = readFileSync(new URL('src/ui/theme-scenes.js', root), 'utf8');
const icons = readFileSync(new URL('src/ui/playful-icons.js', root), 'utf8');
const palette = readFileSync(new URL('src/ui/palette-ui.js', root), 'utf8');
const styles = readFileSync(new URL('public/playroom.css', root), 'utf8');
const toolStyles = readFileSync(new URL('public/tool-shelf.css', root), 'utf8');
const sceneStyles = readFileSync(new URL('public/theme-scenes.css', root), 'utf8');
const materials = readFileSync(new URL('src/ui/materials-ui.js', root), 'utf8');

const themeIds = ['spring', 'summer', 'autumn', 'winter', 'mechanical', 'space', 'ocean', 'candy', 'academy'];

test('all studios ship a header scene and autumn retains the original buttons', () => {
  const index = readFileSync(new URL('public/index.html', root), 'utf8');
  assert.match(index, /href="theme-skins\.css/);
  const skins = readFileSync(new URL('public/theme-skins.css', root), 'utf8');
  for (const id of themeIds) {
    const block = skins.split(`.playroom[data-theme="${id}"] {`)[1]?.split('}')[0];
    if (id === 'autumn') {
      assert.doesNotMatch(block, /--skin-trim/);
      assert.match(block, /branding\/scenes\/autumn-cub\.png/);
    }
    for (const kind of id === 'autumn' ? ['scenes'] : ['scenes', 'buttons']) {
      const file = `branding/${kind}/${id}.svg`;
      assert.ok(block?.includes(file), file);
      const svg = readFileSync(new URL('public/' + file, root), 'utf8');
      assert.match(svg, /<svg [^>]*viewBox=/);
      assert.doesNotMatch(svg, /<(?:script|image|foreignObject)\b/i);
    }
  }
  const tools = ['theme', 'save', 'language', 'undo', 'eraser', 'fill', 'picker', 'move',
    'pencil', 'spray', 'watercolor', 'brush', 'marker', 'crayon', 'chalk', 'tube',
    'effect', 'rainbow', 'duotone', 'pixel-pen'];
  for (const name of tools) {
    const versions = themeIds.map(id => playfulIcon(name, id));
    assert.equal(new Set(versions).size, themeIds.length, name);
    assert.equal(playfulIcon(name, 'unknown'), playfulIcon(name, 'autumn'));
    for (const svg of versions) {
      assert.ok(svg.includes(`data-playful-icon="${name}"`), name);
      assert.doesNotMatch(svg, /undefined|NaN/);
    }
  }
});

test('the transparent cub and the autumn landscape share the same aspect ratio', () => {
  const png = readFileSync(new URL('public/branding/scenes/autumn-cub.png', root));
  const svg = readFileSync(new URL('public/branding/scenes/autumn.svg', root), 'utf8');
  assert.equal(png.toString('hex', 0, 8), '89504e470d0a1a0a');
  assert.equal(png.toString('ascii', 12, 16), 'IHDR');
  assert.ok([4, 6].includes(png[25]) || png.includes('tRNS'), '小熊前景需要透明通道');
  const width = png.readUInt32BE(16), height = png.readUInt32BE(20);
  const [, viewWidth, viewHeight] = /viewBox="0 0 (\d+) (\d+)"/.exec(svg);
  assert.ok(width > 0 && height > 0);
  assert.equal(width * Number(viewHeight), height * Number(viewWidth));
});

test('theme picker defines nine stable themes with autumn as the default', () => {
  const ids = [...theme.matchAll(/id:\s*'([^']+)'/g)].map(match => match[1]);
  assert.deepEqual(ids, themeIds);
  assert.match(theme, /THEME_STORAGE_KEY\s*=\s*'luoye-theme'/);
  assert.match(theme, /DEFAULT_THEME\s*=\s*'autumn'/);
  assert.match(theme, /normalizeTheme\(value\)/);
  assert.match(theme, /id: 'candy', label: '糖果', caption: '甜甜画室'/);
  assert.match(theme, /id: 'academy', label: '魔法学院', caption: '星光魔法'/);
});

test('each registered theme has a distinct brand scene and an existing animation', () => {
  for (const id of themeIds) {
    const scene = themeScene(id, { animated: true });
    assert.ok(scene.includes(`theme-scene-${id}`));
    const motion = /data-motion="([^"]+)"/.exec(scene)?.[1];
    assert.ok(motion && sceneStyles.includes(`[data-motion="${motion}"]`), id);
  }
  assert.equal(themeScene('unknown'), themeScene('autumn'));
  assert.equal(themeScene('constructor'), themeScene('autumn'));
});

test('switching a skin updates mounted and new button artwork, restores saved choices and falls back to autumn', t => {
  const pencil = { dataset: { playfulIcon: 'pencil' }, innerHTML: '' };
  const saved = new Map();
  const globals = {
    document: { body: { dataset: {} }, querySelectorAll: () => [pencil] },
    localStorage: { getItem: key => saved.get(key), setItem: (key, value) => saved.set(key, value) },
    requestAnimationFrame: callback => callback(),
  };
  for (const [key, value] of Object.entries(globals)) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, key, previous);
      else delete globalThis[key];
    });
    Object.defineProperty(globalThis, key, { value, configurable: true });
  }
  const drawings = new Set();
  for (const id of themeIds) {
    assert.equal(applyTheme(id, { persist: true }), id);
    assert.equal(document.body.dataset.theme, id);
    assert.ok(pencil.innerHTML && playfulIcon('pencil').includes(pencil.innerHTML));
    drawings.add(pencil.innerHTML);
  }
  assert.equal(drawings.size, themeIds.length);
  assert.equal(applyTheme('unknown'), 'autumn');
  assert.equal(applyStoredTheme(), 'academy');
  assert.ok(playfulIcon('pencil', 'academy').includes(pencil.innerHTML));
});

test('mechanical theme uses a dark glossy metal palette', () => {
  assert.match(styles, /data-theme="mechanical"\]\s*\{[\s\S]*--theme-bg:\s*#11171d/);
  assert.match(styles, /data-theme="mechanical"\]\s*\{[\s\S]*--theme-accent:\s*#4bc0cf/);
  assert.match(styles, /theme-card\[data-theme="mechanical"\] \.theme-card-preview[^{]*\{[^}]*#0f151b/);
  assert.match(toolStyles, /data-theme="mechanical"\]\s*\{[\s\S]*--theme-classic-control:\s*#2c3b43/);
});

test('theme selection is persisted independently from projects and reset restores autumn', () => {
  assert.match(theme, /localStorage\.setItem\(THEME_STORAGE_KEY, theme\)/);
  assert.match(theme, /localStorage\.removeItem\(THEME_STORAGE_KEY\)/);
  assert.match(theme, /selected = applyTheme\(DEFAULT_THEME\)/);
  assert.match(app, /applyStoredTheme\(\);/);
  assert.match(app, /theme = mountTheme\(\);/);
  assert.match(app, /theme\?\.reset\?\.\(\)/);
});

test('theme visuals are lightweight CSS decoration and do not target canvas pixels or asset images', () => {
  for (const id of themeIds) {
    assert.match(styles, new RegExp(`data-theme="${id}"`));
  }
  assert.match(sceneStyles, /\.theme-scene\s*\{/);
  assert.doesNotMatch(styles, /\.theme-decoration\s*\{/);
  assert.doesNotMatch(sceneStyles, /\.theme-decoration\s*\{/);
  assert.match(sceneStyles, /@media \(prefers-reduced-motion: reduce\)/);
  assert.match(sceneStyles, /animation: theme-(breeze|waves|leaf-fall|snow|gear|planet|fish)/);
  assert.match(scenes, /candy:/);
  assert.match(sceneStyles, /theme-sprinkles/);
  assert.match(styles, /data-theme="candy"[\s\S]*--theme-bg:\s*#fff0f4/);
  assert.match(theme, /brandIcon\(/);
  assert.match(theme, /brandIcon\(theme\.id, \{ slot: 'theme' \}\)/);
  assert.match(scenes, /class="theme-scene/);
  assert.doesNotMatch(styles, /data-theme[^{}]*#painting/);
  assert.doesNotMatch(styles, /data-theme[^{}]*\.canvas-sheet/);
  assert.doesNotMatch(styles, /data-theme[^{}]*\.asset img/);
});

test('theme and settings entries stay in their intended containers', () => {
  assert.match(theme, /id\s*=\s*'theme-open'/);
  assert.match(theme, /header\.insertBefore\(entry/);
  assert.doesNotMatch(theme, /more-dialog \\.more-actions/);
  assert.match(display, /id='display-open'/);
  assert.match(classic, /id='about-open'/);
  assert.match(classic, /header\.append\(aboutButton\)/);
  assert.match(classic, /mountLanguageSettings\(header\)/);
  assert.match(i18n, /header\.append\(select\)/);
  assert.match(app, /mountDisplay\(\)/);
});

test('settings drawer gives every action a shared icon and aligned text slot', () => {
  for (const [id, icon] of [['gallery', 'folder'], ['export', 'download'], ['copy', 'copy'], ['cut', 'cut'], ['paste', 'paste'], ['selection-menu', 'select'], ['recordings', 'play'], ['import-image', 'image']]) {
    assert.match(classic, new RegExp(`'${id}','${icon}'`), `设置缺少 ${id} 或图标 ${icon}`);
  }
  assert.match(classic, /paperSize\.id='paper-size-open'/);
  assert.match(classic, /aboutButton\.id='about-open'/);
  assert.match(classic, /rename\.id='rename-open'/);
  assert.match(classic, /settingButton\(paperSize,'paper','画纸尺寸'\)/);
  assert.match(classic, /settingButton\(button,icon,label\)/);
  assert.match(classic, /settingButton\(rename,'pencil','给画起名字'\)/);
  assert.match(classic, /settingButton\(el\('reset-settings'\),'reset-settings','重置设置'\)/);
  assert.match(display, /button\.className='more-action'/);
  assert.match(icons, /image:'<rect/);
  assert.match(styles, /#more-dialog \.more-action[\s\S]*display:\s*grid/);
  assert.match(styles, /#more-dialog \.more-action > \.playful-icon/);
  assert.match(styles, /#more-dialog \.more-action > span[\s\S]*width:\s*100%/);
  assert.match(styles, /#more-dialog \.more-action > span[\s\S]*text-align:\s*left/);
});

test('classic color surfaces are themed separately from actual color controls', () => {
  assert.match(styles, /classic-colors/);
  for (const id of themeIds) {
    assert.match(styles, new RegExp(`data-theme="${id}"`));
  }
  assert.doesNotMatch(styles, /data-theme[^{}]*#foreground-palette/);
  assert.doesNotMatch(styles, /data-theme[^{}]*#background-palette/);
  assert.doesNotMatch(styles, /data-theme[^{}]*\.color-history/);
});

test('theme scene is confined to the brand and animation is reduced safely', () => {
  assert.match(sceneStyles, /\.theme-scene\s*\{[\s\S]*?overflow:\s*hidden/);
  assert.match(theme, /document\.querySelector\('\.brand'\)/);
  assert.match(sceneStyles, /\.theme-scene\s*\{[\s\S]*?pointer-events:\s*none/);
  assert.match(sceneStyles, /prefers-reduced-motion:[^}]+theme-scene/);
});

test('brand and about use the illustrated child logo with dedicated theme slots', () => {
  assert.match(classic, /about-mark/);
  assert.match(classic, /brandIcon\(/);
  assert.match(classic, /themechange/);
  assert.match(theme, /brand-icon(?:-svg)?|about-theme-icon/);
  assert.match(theme, /themechange/);
  assert.match(icons, /theme:/);
  assert.match(icons, /export function brandIcon/);
  assert.match(icons, /branding\/themes\/app-icon-\$\{themeId\}/);
  assert.match(icons, /-windows/);
  assert.match(icons, /\.png/);
  assert.match(styles, /\.about-mark img[^{]*\{[^}]*filter:none/);
  assert.match(styles, /\.theme-card-preview \.theme-card-logo[^{]*\{/);
  assert.match(styles, /header-actions #save[^{]*\{[^}]*var\(--theme-control/);
  // The true color controls carry explicit classes so global theme selectors
  // cannot overwrite their inline values.
  assert.match(palette, /color-value-control/);
  assert.match(palette, /swap-color-control/);
  assert.match(palette, /color-history-value/);
});

test('theme entry uses the shared command size and the final Chinese label', () => {
  assert.match(theme, /setAttribute\('aria-label', '主题'\)/);
  assert.match(theme, /<span>主题<\/span>/);
  assert.match(styles, /\.theme-entry[\s\S]*?min-width/);
  assert.match(styles, /theme-entry > \.playful-icon[\s\S]*?width/);
});

test('theme CSS exposes global control surfaces and excludes artwork pixels', () => {
  const skinStyles = `${styles}\n${toolStyles}`;
  assert.match(skinStyles, /\.playroom\[data-theme\][\s\S]*\.detail-bar/);
  assert.match(skinStyles, /\.playroom\[data-theme\][\s\S]*\.subtool-card/);
  assert.match(skinStyles, /\.playroom\[data-theme\][\s\S]*\.quick-palette/);
  assert.match(skinStyles, /--theme-control\s*:/);
  assert.match(skinStyles, /--theme-selected\s*:/);
  assert.doesNotMatch(styles, /\.playroom\[data-theme\][^{}]*#painting/);
  assert.doesNotMatch(styles, /\.playroom\[data-theme\][^{}]*\.canvas-sheet/);
  assert.match(toolStyles, /#painting/);
  assert.match(toolStyles, /\.asset img/);
});

test('theme chrome replaces legacy yellow scrollbars and canvas frame ring', () => {
  assert.match(styles, /\.playroom\[data-theme\]\s*\{[\s\S]*--theme-accent\s*:/);
  assert.match(styles, /\.playroom\[data-theme\]\s*:is\([\s\S]*\.classic-left \.brush-box[\s\S]*scrollbar-color:\s*var\(--theme-accent\)\s+var\(--theme-panel\)/);
  assert.match(styles, /\.playroom\[data-theme\]\s*:is\([\s\S]*::-webkit-scrollbar-thumb[\s\S]*background:\s*var\(--theme-accent\)/);
  assert.match(styles, /\.playroom\[data-theme\] \.viewport\s*\{[\s\S]*box-shadow:\s*0 0 0 2px var\(--theme-border\)/);
});

test('theme dialog is keyboard and small-window friendly', () => {
  assert.match(theme, /id = 'theme-open'/);
  assert.match(theme, /className = 'theme-dialog'/);
  assert.match(theme, /role="group" aria-label="主题配色"/);
  assert.match(theme, /setAttribute\('aria-pressed'/);
  assert.match(styles, /\.theme-grid\s*\{/);
  assert.match(styles, /@media \(max-width: 520px\), \(max-height: 420px\)/);
});

test('paper grain control explains that it changes brush texture rather than the paper', () => {
  assert.match(materials, /笔触纸感/);
  assert.match(materials, /模拟纸张颗粒/);
  assert.match(materials, /纸感强度/);
});
