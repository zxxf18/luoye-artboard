const frame = document.querySelector('iframe');
const results = [];
const themeIds = ['spring', 'summer', 'autumn', 'winter', 'mechanical', 'space', 'ocean', 'candy', 'academy'];
function matchesThemeLogo(source, id) {
  return ['.png', '-windows.png'].some(suffix => source?.endsWith(`branding/themes/app-icon-${id}${suffix}`));
}
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
function assert(value, message) { if (!value) throw Error(message); }
function inside(el, root) {
  const a = el.getBoundingClientRect(), b = root.getBoundingClientRect();
  return a.left >= b.left - 1 && a.right <= b.right + 1 && a.top >= b.top - 1 && a.bottom <= b.bottom + 1;
}
async function load(width, height) {
  frame.style.width = `${width}px`;
  frame.style.height = `${height}px`;
  frame.contentWindow?.localStorage?.removeItem('luoye-theme');
  await new Promise(resolve => { frame.onload = resolve; frame.src = '/'; });
  const doc = frame.contentDocument;
  for (let i = 0; i < 240 && doc.body.dataset.appReady !== 'true'; i++) await pause(25);
  assert(doc.body.dataset.appReady === 'true', `${width}×${height} 应用未完成初始化`);
  await pause(120);
  return doc;
}
function visible(node) { return node && node.getClientRects().length > 0; }
function box(node) {
  const rect = node?.getBoundingClientRect?.();
  return rect ? { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height } : null;
}
function overlaps(a, b, margin = 1) {
  const x = box(a), y = box(b);
  return x && y && x.left < y.right - margin && x.right > y.left + margin && x.top < y.bottom - margin && x.bottom > y.top + margin;
}
function iconSignature(icon) {
  if (!icon) return null;
  const rect = box(icon);
  return {
    tag: icon.tagName,
    source: icon.getAttribute('src') || '',
    width: Math.round(rect?.width || 0),
    height: Math.round(rect?.height || 0),
  };
}
function themedIcon(doc, selector) {
  return doc.querySelector(selector);
}
function readSkin(doc) {
  const pen = doc.querySelector('.tool-button[data-tool="pen"]');
  const header = doc.querySelector('#theme-open');
  const pencil = pen?.querySelector('svg.playful-icon');
  const theme = header?.querySelector('svg.playful-icon');
  assert(pencil && theme, '画笔或主题按钮缺少图案');
  for (const button of [pen, header]) {
    const style = getComputedStyle(button);
    if (!style.backgroundImage.includes('branding/buttons/')) continue;
    assert(style.backgroundRepeat.startsWith('no-repeat') && style.backgroundSize.startsWith('100% 100%'),
      '按钮装饰须铺满单个按钮且不能重复拼接');
  }
  const paths = svg => [...svg.querySelectorAll('path')].map(path => path.getAttribute('d')).join('|');
  return {
    pencil: pencil.innerHTML, theme: theme.innerHTML,
    pencilPaths: paths(pencil), themePaths: paths(theme),
    penFace: getComputedStyle(pen).backgroundImage,
    headerFace: getComputedStyle(header).backgroundImage,
    panel: getComputedStyle(doc.querySelector('.classic-left')).backgroundImage,
    scene: getComputedStyle(doc.querySelector('.header-actions'), '::before').backgroundImage,
  };
}
async function checkSkinImages(background, expected, label) {
  const sources = [...background.matchAll(/url\(["']?([^"')]+)["']?\)/g)].map(match => match[1]);
  assert(sources.length === expected.length, `${label}图片层数错误：${background}`);
  for (const [index, file] of expected.entries()) {
    const url = new URL(sources[index], document.baseURI);
    assert(url.pathname.endsWith(`/branding/${file}`), `${label}第 ${index + 1} 层应为 ${file}`);
    const image = new Image();
    image.src = url.href;
    await image.decode().catch(() => { throw Error(`${label}素材无法显示：${file}`); });
  }
}
function artworkStyles(doc) {
  // Pixel checks alone won't catch a tint over the canvas or a covered color swatch.
  return JSON.stringify([...doc.querySelectorAll('#painting, #sheet, .color-value-control, .color-history-value, .swatch')].map(node => {
    const style = getComputedStyle(node);
    return [style.backgroundColor, style.backgroundImage, style.opacity, style.filter, style.mixBlendMode];
  }));
}
function warmYellow(value) {
  const channels = value.match(/\d+(?:\.\d+)?/g)?.map(Number) || [];
  if (channels.length < 3 || channels[3] === 0) return false;
  const [r, g, b] = channels;
  // Old playroom controls use high-red, warm-yellow fills (#ffefd1, #ffe3b2,
  // #ffdb97, #f6c979, ...). Cream paper and white surfaces are excluded by
  // the blue-channel threshold; real swatches are excluded by selector.
  return r > 230 && g > 165 && b < 220 && g - b > 18;
}
function themedControlResiduals(doc) {
  // Autumn is the preserved original skin; its warm amber controls are the
  // intentional baseline. Other skins must not inherit those legacy fills.
  if (doc.body.dataset.theme === 'autumn') return [];
  const selector = [
    '.header-actions button', '.workspace-tabs button', '.tool-button',
    '.brush-card', '.subtool-card', '.detail-bar > label', '.parameter-slider',
    '.left-actions button', '.more-colors',
    '#palette-open', '#more-open', '#theme-open', '#display-open',
    '.tool-page',
  ].join(',');
  return [...doc.querySelectorAll(selector)].filter(visible).filter(node => {
    if (node.matches('.theme-card, .theme-card-preview, .swatch, .preset-color, .color-value-control, .color-history-value')) return false;
    return warmYellow(getComputedStyle(node).backgroundColor);
  });
}
async function inspectAboutIcon(doc, themeId) {
  const themeDialog = doc.querySelector('#theme-dialog');
  if (themeDialog?.open) themeDialog.close();
  const aboutButton = doc.querySelector('#about-open');
  assert(visible(aboutButton), `关于入口不可见：${themeId}`);
  aboutButton.click();
  await pause(20);
  const about = doc.querySelector('#about-dialog');
  assert(about?.open, `关于弹窗未打开：${themeId}`);
  const icon = themedIcon(about, '.about-mark .about-theme-icon, .about-mark [data-theme-icon], .about-mark svg, .about-mark img');
  assert(icon && visible(icon), `关于缺少主题图标：${themeId}`);
  const mark = icon.closest('.about-mark');
  const iconStyle = getComputedStyle(icon), markStyle = getComputedStyle(mark);
  const variant = [
    iconStyle.filter, iconStyle.opacity, markStyle.backgroundColor,
    icon.dataset.theme || icon.dataset.themeIcon || icon.dataset.themeLogo || '',
  ].join('|');
  const signature = iconSignature(icon);
  about.querySelector('#about-close')?.click();
  await pause(20);
  doc.querySelector('#theme-open')?.click();
  await pause(20);
  return { signature, variant };
}
function contrast(fg, bg) {
  const parse = value => { const m = value.match(/\d+(?:\.\d+)?/g)?.map(Number) || []; return m.length >= 3 ? m.slice(0, 3).map(v => v / 255) : null; };
  const luminance = value => { const rgb = parse(value); if (!rgb) return null; return rgb.reduce((sum, channel, i) => sum + (channel <= .03928 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4) * [0.2126, 0.7152, 0.0722][i], 0); };
  const a = luminance(fg), b = luminance(bg); return a === null || b === null ? 99 : (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
}
async function pick(doc, id) {
  const entry = doc.querySelector('#theme-open');
  assert(visible(entry), '换肤入口不可见');
  const label = entry.querySelector('span')?.textContent.trim();
  assert(label && entry.getAttribute('aria-label') === label, '主题入口文字与辅助标签不一致');
  entry.click();
  await pause(15);
  const dialog = doc.querySelector('#theme-dialog');
  const card = dialog?.querySelector(`.theme-card[data-theme="${id}"]`);
  assert(dialog?.open && card, `主题卡片缺失：${id}`);
  const cardLogo = card.querySelector('.theme-card-logo');
  assert(cardLogo?.tagName === 'IMG', `主题卡片没有使用主题 Logo：${id}`);
  assert(cardLogo.dataset.themeLogo === id, `主题卡片 Logo 主题不匹配：${id}`);
  assert(matchesThemeLogo(cardLogo.getAttribute('src'), id), `主题卡片 Logo 资源不匹配：${id}`);
  assert(cardLogo.complete && cardLogo.naturalWidth >= cardLogo.getBoundingClientRect().width * 2, `主题卡片 Logo 未加载或清晰度不足：${id}`);
  card.click();
  await pause(180);
  assert(doc.body.dataset.theme === id, `主题没有切换到 ${id}`);
  assert(card.getAttribute('aria-pressed') === 'true', `主题选中态没有同步：${id}`);
  return dialog;
}
for (const [width, height] of [[1280, 720], [568, 320], [375, 240], [2560, 1440]]) {
  try {
    const doc = await load(width, height);
    const painting = doc.querySelector('#painting');
    const canvasSize = `${painting.width}×${painting.height}`;
    const asset = doc.querySelector('#asset-grid .asset img');
    const assetSource = asset?.getAttribute('src') || '';
    const canvasPixels = painting.toDataURL();
    const originalArtwork = artworkStyles(doc);
    const foreground = doc.querySelector('#foreground-palette')?.style.backgroundColor;
    const background = doc.querySelector('#background-palette')?.style.backgroundColor;
    const history = doc.querySelector('#foreground-history')?.innerHTML;
    const brandIcon = themedIcon(doc, '.brand .brand-icon-svg, .brand .brand-icon, .brand [data-brand-icon]');
    assert(brandIcon && visible(brandIcon), '左上缺少独立应用图标');
    assert(brandIcon.tagName === 'IMG' && matchesThemeLogo(brandIcon.getAttribute('src'), 'autumn'), '左上未使用卡通小孩主题 logo');
    assert(!brandIcon.closest('.theme-scene'), '主题动效不应替换左上应用图标');
    const brandSignature = iconSignature(brandIcon);
    const aboutVariants = [];
    const aboutSignatures = [];
    assert(doc.querySelector('#theme-open')?.closest('.header-actions'), '换肤入口不在主工具栏');
    assert(doc.querySelector('#display-open')?.closest('#more-dialog .more-actions'), '界面大小入口未放入设置');
    assert(doc.querySelector('#about-open')?.closest('.header-actions'), '关于入口未放入主工具栏');
    const settings = doc.querySelector('#more-dialog .more-actions');
    for (const id of ['gallery', 'export', 'reset-settings']) {
      assert(settings?.contains(doc.getElementById(id)), `${id} 未放入设置`);
    }
    assert(doc.querySelector('.header-actions > #ui-language-choose'), '语言入口未放入主工具栏');
    doc.querySelector('#more-open')?.click();
    const settingsDialog = settings.closest('dialog');
    assert(settingsDialog.open && settingsDialog.scrollWidth <= settingsDialog.clientWidth, '设置弹窗出现横向滚动');
    doc.querySelector('#more-done')?.click();
    doc.querySelector('#ui-language-choose')?.click();
    const chooser = doc.querySelector('#choice-dialog');
    assert(!settingsDialog.open && chooser?.open, '语言应独立打开画板选项弹窗');
    chooser.querySelector('#choice-cancel')?.click();
    assert(!settingsDialog.open && !chooser.open, '取消语言选择应返回画板');
    assert(inside(brandIcon, doc.querySelector('.app-header')), '左上应用图标超出顶部栏边界');
    const originalSkin = JSON.stringify(readSkin(doc));
    const skins = [];
    for (const id of themeIds) {
      const dialog = await pick(doc, id);
      const skin = readSkin(doc);
      if (width > 1100 && height >= 580) {
        const layers = [`scenes/${id}.svg`];
        if (id === 'autumn') layers.unshift('scenes/autumn-cub.png');
        await checkSkinImages(skin.scene, layers, '顶部插画');
      } else assert(skin.scene === 'none', '小屏应将顶部插画位置留给工具按钮');
      if (id === 'autumn') {
        assert(JSON.stringify(skin) === originalSkin, '切回秋季后未完整恢复原始按钮与面板');
      } else {
        const trim = [`buttons/${id}.svg`];
        await checkSkinImages(skin.penFace, trim, '画笔按钮');
        if (width > 700 && height > 500) await checkSkinImages(skin.headerFace, trim, '顶部按钮');
      }
      skins.push(skin);
      const box = dialog.getBoundingClientRect();
      assert(box.left >= 2 && box.top >= 2 && box.right <= width - 2 && box.bottom <= height - 2, `主题弹窗越出窗口：${width}×${height}`);
      assert(dialog.scrollHeight <= dialog.clientHeight + 2, `主题弹窗需要滚动：${width}×${height} / ${id}`);
      assert(`${painting.width}×${painting.height}` === canvasSize, `换肤改变了画纸分辨率：${id}`);
      assert(painting.toDataURL() === canvasPixels, `换肤改变了画布像素：${id}`);
      assert(artworkStyles(doc) === originalArtwork, `换肤改变了画纸或真实色块的显示效果：${id}`);
      assert(doc.querySelector('#foreground-palette')?.style.backgroundColor === foreground, `换肤改变了前景色：${id}`);
      assert(doc.querySelector('#background-palette')?.style.backgroundColor === background, `换肤改变了第二色：${id}`);
      assert(doc.querySelector('#foreground-history')?.innerHTML === history, `换肤改变了历史色：${id}`);
      assert((doc.querySelector('#asset-grid .asset img')?.getAttribute('src') || '') === assetSource, `换肤改变了素材：${id}`);
      const scenes = [...doc.querySelectorAll('.theme-scene')];
      assert(scenes.every(scene => scene.closest('.brand') && !scene.closest('#painting, .canvas-sheet, .asset img, .asset canvas')), `主题动效越界：${id}`);
      assert(!doc.querySelector('.theme-decoration'), '不应存在全屏主题装饰层');
      const currentBrandIcon = themedIcon(doc, '.brand .brand-icon-svg, .brand .brand-icon, .brand [data-brand-icon]');
      assert(currentBrandIcon && !currentBrandIcon.closest('.theme-scene'), `左上图标被主题动效替换：${id}`);
      const brandStyle = getComputedStyle(currentBrandIcon);
      assert(['Top', 'Right', 'Bottom', 'Left'].every(side => parseFloat(brandStyle[`border${side}Width`]) === 0), `左上 Logo 仍有边框：${id}`);
      assert(brandStyle.boxShadow === 'none', `左上 Logo 仍有边框阴影：${id}`);
      const currentBrandSignature = iconSignature(currentBrandIcon);
      const minimumLogoSize = width <= 380 ? 26 : width <= 640 || height <= 500 ? 30 : width <= 980 ? 36 : 44;
      assert(currentBrandSignature.width >= minimumLogoSize && currentBrandSignature.height >= minimumLogoSize, `左上 Logo 尺寸过小：${id}`);
      assert(currentBrandIcon.complete && currentBrandIcon.naturalWidth >= currentBrandSignature.width * 2, `主题 Logo 未加载或清晰度不足：${id}`);
      assert(!overlaps(currentBrandIcon, doc.querySelector('.brand > span')), `左上 Logo 与品牌文案重叠：${id}`);
      assert(currentBrandSignature.tag === brandSignature.tag && currentBrandSignature.width === brandSignature.width && currentBrandSignature.height === brandSignature.height, `主题切换改变左上图标尺寸：${id}`);
      assert(matchesThemeLogo(currentBrandSignature.source, id), `主题没有切换 Logo 资源：${id}`);
      assert(inside(currentBrandIcon, doc.querySelector('.app-header')), `主题图标超出顶部栏边界：${id}`);
      const residuals = themedControlResiduals(doc);
      assert(!residuals.length, `主题 ${id} 仍有未换肤的暖黄色控件：${residuals.slice(0, 4).map(node => node.id || node.className).join(', ')}`);
      const classic = doc.querySelector('.classic-colors'), panel = doc.querySelector('.classic-left');
      if (classic && panel) {
        assert(contrast(getComputedStyle(classic).backgroundColor, getComputedStyle(panel).backgroundColor) >= 1.05, `颜色面板层次不足：${id}`);
        const heading = classic.querySelector('h3');
        if (heading) assert(contrast(getComputedStyle(heading).color, getComputedStyle(classic).backgroundColor) >= 4.5, `颜色面板文字对比度不足：${id}`);
      }
      const cards = [...dialog.querySelectorAll('.theme-card')];
      assert(cards.length === themeIds.length && cards.filter(card => card.getAttribute('aria-pressed') === 'true').length === 1,
        `主题卡片数量或选中状态错误：${id}`);
      for (const button of dialog.querySelectorAll('button')) assert(visible(button), `主题按钮不可点击：${id}`);
      for (let i = 0; i < cards.length; i++) for (let j = i + 1; j < cards.length; j++) {
        assert(!overlaps(cards[i], cards[j]), `主题卡片重叠：${id} / ${i + 1}-${j + 1}`);
      }
      const about = await inspectAboutIcon(doc, id);
      aboutVariants.push(about.variant);
      aboutSignatures.push(about.signature);
    }
    for (const field of ['pencilPaths', 'themePaths', 'penFace', 'headerFace', 'panel']) {
      assert(new Set(skins.map(skin => skin[field])).size === themeIds.length, `不同主题共用了相同的按钮图案或皮肤：${field}`);
    }
    assert(new Set(aboutVariants).size >= 2, '关于图标没有随主题更换视觉配色');
    for (const [i, signature] of aboutSignatures.entries()) {
      assert(signature && signature.tag === 'IMG' && matchesThemeLogo(signature.source, themeIds[i]), '关于主题图标不是卡通小孩主题资源');
      assert(signature.width > 0 && signature.height > 0, '关于主题图标没有可见尺寸');
    }
    doc.querySelector('#theme-done').click();
    await pause(15);
    assert(!doc.querySelector('#theme-dialog').open, '主题弹窗没有关闭');
    const persisted = await doc.defaultView.localStorage.getItem('luoye-theme');
    assert(persisted === 'academy', '主题没有写入本地配置');
    await new Promise(resolve => { frame.onload = resolve; frame.src = '/'; });
    const reloaded = frame.contentDocument;
    for (let i = 0; i < 240 && reloaded.body.dataset.appReady !== 'true'; i++) await pause(25);
    assert(reloaded.body.dataset.theme === 'academy', `重新打开没有保持主题：${width}×${height}`);
    assert(JSON.stringify(readSkin(reloaded)) === JSON.stringify(skins.at(-1)), '重新打开没有恢复魔法学院按钮与面板');
    assert(reloaded.querySelectorAll('.theme-scene').length <= 1, '主题场景重复挂载');
    reloaded.querySelector('#more-open').click();
    reloaded.querySelector('#reset-settings').click();
    await pause(180);
    assert(reloaded.body.dataset.theme === 'autumn', '重置设置没有恢复秋季主题');
    assert(JSON.stringify(readSkin(reloaded)) === originalSkin, '重置设置没有恢复原始按钮与面板');
    assert(reloaded.defaultView.localStorage.getItem('luoye-theme') === null, '重置设置没有清除主题偏好');
    const controls = [...reloaded.querySelectorAll('.theme-card, #theme-open')].filter(node => node.getClientRects().length);
    assert(controls.every(node => node.getBoundingClientRect().width > 0 && node.getBoundingClientRect().height > 0), '主题控件没有可用尺寸');
    results.push({ name: `${width}×${height} · 九主题、持久化、画布与素材`, passed: true });
  } catch (error) {
    results.push({ name: `${width}×${height} · 九主题、持久化、画布与素材`, passed: false, error: error.message });
  }
}
document.querySelector('#results').replaceChildren(...results.map(result => {
  const li = document.createElement('li');
  li.textContent = `${result.passed ? '通过' : '失败'} ${result.name}${result.error ? ` — ${result.error}` : ''}`;
  return li;
}));
document.querySelector('#summary').textContent = `${results.filter(result => result.passed).length}/${results.length} passed`;
document.body.dataset.results = JSON.stringify(results);
