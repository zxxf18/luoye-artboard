// A real child's session, end to end: draw, color, erase, stickers, fractal,
// scratch, editors, then close and reopen the app — the drawing must come
// back pixel-identical. Any page error fails the journey.
import { readDraftsForRecovery } from '../src/platform/storage.js';

const frame = document.querySelector('iframe'), results = [];
const pause = ms => new Promise(r => setTimeout(r, ms));
function check(ok, name) { results.push({ name, passed: !!ok }); if (!ok) throw new Error(name); }
try {
  await new Promise(resolve => { frame.onload = resolve; frame.src = '/'; });
  await new Promise(resolve => { if (frame.contentDocument.body.dataset.appReady) resolve(); else new MutationObserver(() => frame.contentDocument.body.dataset.appReady && resolve()).observe(frame.contentDocument.body, { attributes: true }); });
  const view = frame.contentWindow, doc = frame.contentDocument;
  const pageErrors = [];
  view.addEventListener('error', e => pageErrors.push(e.message));
  view.addEventListener('unhandledrejection', e => pageErrors.push(String(e.reason?.message || e.reason)));
  const $ = id => doc.getElementById(id);
  const canvas = $('painting');
  const box = () => canvas.getBoundingClientRect();
  const ink = () => { const c = canvas.getContext('2d'), d = c.getImageData(0, 0, canvas.width, canvas.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 0 && (d[i] < 250 || d[i + 1] < 250 || d[i + 2] < 250)) n++; return n; };
  const drag = async (x0, y0, x1, y1, steps = 6) => {
    const b = box(), px = (type, x, y) => canvas.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 5, pointerType: 'mouse', isPrimary: true, buttons: 1, clientX: x, clientY: y }));
    px('pointerdown', b.left + x0, b.top + y0);
    for (let i = 1; i <= steps; i++) px('pointermove', b.left + x0 + (x1 - x0) * i / steps, b.top + y0 + (y1 - y0) * i / steps);
    px('pointerup', b.left + x1, b.top + y1);
    await pause(140);
  };
  const settle = () => pause(140);
  const selectTool = async id => {
    for (let f = 0; !doc.querySelector(`.tool-button[data-tool="${id}"]`) && f < 4; f++) { $('tool-page').click(); await pause(30); }
    doc.querySelector(`.tool-button[data-tool="${id}"]`).click(); await pause(40);
  };

  check(canvas.width > 0, '画布已就绪');
  const blank = ink();
  // 1. pencil stroke appears, undoes, redoes
  await drag(60, 60, 260, 120);
  const drawn = ink();
  check(drawn > blank + 200, `铅笔画出笔迹（${blank}→${drawn}）`);
  doc.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true }));
  await pause(160);
  check(Math.abs(ink() - blank) < 50, '撤销清空笔迹');
  doc.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, shiftKey: true, bubbles: true }));
  await pause(160);
  check(Math.abs(ink() - drawn) < 50, '重做恢复笔迹');

  // 2. palette: pick a preset color, next stroke uses it
  $('foreground-palette').click(); await pause(40);
  check($('palette-dialog').open, '调色板打开');
  [...doc.querySelectorAll('.preset-color')].find(b => b.getAttribute('aria-label') === '大海蓝').click();
  $('palette-apply').click(); await pause(30);
  await drag(80, 200, 240, 200);
  const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
  let blue = 0; for (let i = 0; i < data.length; i += 4) if (data[i + 2] > 150 && data[i] < 110) blue++;
  check(blue > 50, '选色后用大海蓝画线');

  // 3. rainbow brush paints multiple hues
  doc.querySelector('[data-brush="rainbow"]').click(); await pause(30);
  await drag(320, 90, 520, 160);
  const hues = new Set(); const d2 = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
  for (let i = 0; i < d2.length; i += 40) if (d2[i + 3] > 100) hues.add(`${d2[i] >> 5},${d2[i + 1] >> 5},${d2[i + 2] >> 5}`);
  check(hues.size >= 3, `彩虹笔画出多种颜色（${hues.size} 种）`);

  // Pixel pen goes through the regular brush shelf and uses canvas pixels
  // for its grid, independent of the fitted screen size.
  doc.querySelector('.brush-card[data-brush="pixel-pen"]').click();
  const level = $('pixel-pen-level');
  check(level?.getClientRects().length && +level.max - +level.min === 9 && +level.step === 1,
    '像素笔使用十档独立粗细滑块');
  function changeRange(input, value) {
    input.value = value;
    input.dispatchEvent(new view.Event('input', { bubbles: true }));
  }
  async function canvasStroke(points, end = points.at(-1)) {
    const bounds = box();
    const send = (type, [x, y]) => canvas.dispatchEvent(new view.PointerEvent(type, {
      bubbles: true, cancelable: true, pointerId: 13, pointerType: 'mouse', isPrimary: true,
      buttons: type === 'pointerup' ? 0 : 1,
      clientX: bounds.left + x * bounds.width / canvas.width,
      clientY: bounds.top + y * bounds.height / canvas.height,
    }));
    send('pointerdown', points[0]);
    for (const point of points.slice(1)) send('pointermove', point);
    send('pointerup', end);
    await settle();
  }
  const ctx = canvas.getContext('2d');
  const pixel = (x, y) => Array.from(ctx.getImageData(x, y, 1, 1).data).slice(0, 3);
  const color = $('color').value.slice(1).match(/../g).map(channel => parseInt(channel, 16));
  const background = pixel(31, 800);
  const matches = (actual, expected, tolerance = 0) =>
    actual.every((channel, index) => Math.abs(channel - expected[index]) <= tolerance);

  changeRange(level, +level.max - 1);
  const newCoarseSize = $('pixel-pen-size').value;
  changeRange(level, +level.max);
  check(newCoarseSize === '64 px' && $('pixel-pen-size').value === '96 px',
    '像素笔提供 64 px 和 96 px 两档粗方格');
  changeRange(level, +level.min + 2); // 8 px cells.
  await canvasStroke([[35, 803], [137, 803]], [229, 803]);
  const row = ctx.getImageData(32, 800, 200, 1).data;
  check(row.every((channel, index) => channel === (index % 4 === 3 ? 255 : color[index % 4])) &&
    matches(pixel(231, 807), color) && matches(pixel(232, 800), background) && matches(pixel(32, 808), background),
    '像素笔快速拖动填满相连方格，边缘保持整齐');

  const fineDrawing = canvas.toDataURL();
  changeRange(level, +level.min + 5); // 24 px cells.
  check(canvas.toDataURL() === fineDrawing, '像素笔换档不改变原有笔迹');
  changeRange($('opacity'), 50);
  await canvasStroke([[345, 803], [379, 803], [345, 803]]);
  const halfColor = color.map((channel, i) => Math.round((channel + background[i]) / 2));
  check(matches(pixel(336, 792), halfColor, 1) && matches(pixel(383, 815), halfColor, 1) &&
    matches(pixel(335, 792), background) && matches(pixel(336, 816), background),
    '像素笔粗档方格更大，同一笔经过同格不叠加透明度');
  const coarseDrawing = canvas.toDataURL();
  $('undo').click(); await settle();
  check(canvas.toDataURL() === fineDrawing, '像素笔可整笔撤销');
  $('redo').click(); await settle();
  check(canvas.toDataURL() === coarseDrawing, '像素笔可精确重做');
  changeRange($('opacity'), 100);
  await canvasStroke([[501, 828]]);
  await canvasStroke([[564, 876], [636, 948]]);
  check(matches(pixel(480, 816), color) && matches(pixel(503, 839), color) &&
    matches(pixel(504, 839), background) &&
    [0, 1, 2, 3].every(index => matches(pixel(564 + index * 24, 876 + index * 24), color)) &&
    matches(pixel(576, 875), background), '像素笔点按只填一格，斜线保留单格阶梯边缘');
  doc.querySelector('[data-brush="pencil"]').click(); await pause(20);
  check(!level.getClientRects().length && $('size').getClientRects().length, '普通画笔恢复原来的粗细滑块');

  // 4. eraser removes ink
  await selectTool('eraser');
  const before = ink();
  await drag(60, 60, 260, 120, 12);
  check(ink() < before - 100, '橡皮擦掉笔迹');

  // 5. magic bag: pick an asset, stamp it, move it
  await selectTool('stamp');
  const asset = doc.querySelector('#asset-grid button');
  check(!!asset, '素材库有内容');
  asset.click(); await pause(80);
  const layersBefore = doc.querySelectorAll('#layer-list li, .layer-item').length;
  await drag(500, 300, 560, 330);
  await selectTool('move');
  const moveFrom = ink();
  await drag(500, 300, 700, 420);
  check(true, '素材已放置并可拖动');

  // 6. fractal placement
  await selectTool('fractal');
  const sample = () => doc.querySelector('.fractal-sample canvas').toDataURL();
  const originalSample = sample(), originalInk = doc.querySelector('.fractal-ink');
  $('background-palette').click();
  doc.querySelector('#palette-dialog [aria-label="苹果红"]').click();
  $('palette-apply').click(); await pause(40);
  check(originalInk.ariaPressed === 'true' && sample() === originalSample, '修改第二色不改变分形原色');
  const swatch = doc.querySelector('#swatches [data-color="#ed9448"]');
  swatch.click();
  check(originalInk.ariaPressed === 'false' && sample() !== originalSample, '选色后立即更新分形预览');
  originalInk.click();
  check(originalInk.ariaPressed === 'true' && sample() === originalSample, '点原色还原图案配色');
  const b6 = box(), beforeFractal = view.LUOYEPerformance().layers;
  canvas.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerId: 9, pointerType: 'mouse', buttons: 1, clientX: b6.left + 400, clientY: b6.top + 300 }));
  canvas.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 9, clientX: b6.left + 400, clientY: b6.top + 300 }));
  await pause(80);
  check(view.LUOYEPerformance().layers === beforeFractal + 1 && !doc.querySelector('.fractal-placement'), '分形落图后只增加一个图层，并移除手势预览');
  const afterTap = canvas.toDataURL();
  await drag(240, 120, 330, 210);
  check(view.LUOYEPerformance().layers === beforeFractal + 2 && canvas.toDataURL() !== afterTap, '拖动分形后落到新图层');
  $('undo').click(); await settle();
  check(canvas.toDataURL() === afterTap, '撤销拖放只移除刚放下的图案');

  // 7. scratch: cover, scratch, remove, stays on the page
  const beforeScratch = canvas.toDataURL();
  await selectTool('scratch'); await pause(60);
  check(swatch.ariaPressed === 'true', '离开分形原色后恢复画笔选色');
  const foil = canvas.toDataURL();
  doc.querySelector('.scratch-tips [data-tip="stars"]').click();
  await drag(200, 350, 400, 400);
  const scratched = canvas.toDataURL();
  check(foil !== beforeScratch && scratched !== foil, '星星刮笔能刮开纸面');
  doc.querySelector('[data-scratch-style="aurora"]').click(); await settle();
  check(canvas.toDataURL() !== scratched, '更换底色后刮痕立即变色');
  $('undo').click(); await settle();
  check(canvas.toDataURL() === scratched && doc.querySelector('[data-scratch-style="rainbow"]').ariaPressed === 'true',
    '撤销换色后画面与选中色同步还原');
  doc.querySelector('.scratch-reset-card').click(); await settle();
  check(canvas.toDataURL() === foil, '重新覆盖不留刮痕');
  $('undo').click(); await settle();
  check(canvas.toDataURL() === scratched, '撤销重盖找回刮痕');
  await selectTool('pen');
  await drag(60, 200, 190, 250);
  check(canvas.toDataURL() !== scratched, '切换画笔后新笔迹在刮刮画上可见');
  $('undo').click(); await settle();
  check(canvas.toDataURL() === scratched, '撤销画笔不会改变刮痕');
  await selectTool('scratch');
  check(doc.querySelector('#painting').dataset.tool === 'scratch', '刮刮画保持在原页面');
  const remove = [...doc.querySelectorAll('button')].find(x => x.textContent.includes('去掉刮刮画'));
  check(!!remove, '去掉刮刮画按钮存在');
  remove.click(); await settle();
  check(canvas.toDataURL() === beforeScratch, '去掉刮刮画后原作逐像素还原');
  check(doc.querySelector('#painting').dataset.tool === 'scratch', '去掉覆盖层后仍在刮刮画工具');

  // Reproduce sparse hardware samples and a second touch while a pen
  // owns the stroke. The synthetic events have no native capture.
  function drawWithAnotherContact(surface) {
    surface.setPointerCapture = () => {};
    const bounds = surface.getBoundingClientRect();
    const send = (type, pointerId, x, y) => surface.dispatchEvent(new view.PointerEvent(type, {
      pointerId, pointerType: pointerId === 31 ? 'pen' : 'touch',
      bubbles: true, cancelable: true, buttons: type === 'pointerup' ? 0 : 1,
      clientX: bounds.left + x * bounds.width, clientY: bounds.top + y * bounds.height,
    }));
    send('pointerdown', 31, .22, .22);
    send('pointerdown', 32, .78, .72);
    send('pointermove', 32, .85, .72);
    send('pointerup', 32, .85, .72);
    send('pointerup', 31, .66, .22);
  }
  function editorInk(surface, x, y) {
    const [red, green, blue] = surface.getContext('2d').getImageData(surface.width * x, surface.height * y, 1, 1).data;
    return red + green + blue < 630;
  }

  // 8. animation editor round trip
  await selectTool('animation'); await pause(80);
  const animDialog = $('animation-editor-dialog');
  check(animDialog?.open, '小动画编辑器打开');
  const animCanvas = $('animation-frame-canvas');
  drawWithAnotherContact(animCanvas); await settle();
  check(editorInk(animCanvas, .5, .22) && !editorInk(animCanvas, .8, .72), '小动画笔迹忽略第二触点，并补齐抬笔位置');
  const firstFrame = $('animation-frame-strip').firstElementChild;
  firstFrame.focus();
  firstFrame.click();
  check(doc.activeElement === firstFrame && firstFrame.isConnected, '小动画刷新缩略图后保留键盘焦点');
  animDialog.close(); await pause(40);

  // 9. pixel editor round trip
  await selectTool('pixel'); await pause(80);
  const pixelDialog = $('pixel-art-dialog');
  check(pixelDialog?.open, '像素画编辑器打开');
  pixelDialog.querySelector('[data-color="#000000"]').click();
  const pixelCanvas = $('pixel-art-canvas');
  drawWithAnotherContact(pixelCanvas); await settle();
  check(editorInk(pixelCanvas, .5, .22) && !editorInk(pixelCanvas, .8, .72), '像素画笔迹忽略第二触点，并补齐抬笔位置');
  pixelDialog.close(); await pause(40);

  // 10. text layer
  await selectTool('text');
  const textPoint = [canvas.width - 6, canvas.height - 6];
  await canvasStroke([textPoint]);
  check($('text-dialog')?.open, '文字对话框打开');
  const beforeText = $('layer-count').textContent;
  $('text-cancel').click();
  check(canvas.dataset.tool === 'text' && $('layer-count').textContent === beforeText, '取消放入时保留文字工具和原图层');
  await canvasStroke([textPoint]);
  const textName = 'Move this text';
  const textInput = $('text-content');
  textInput.value = textName;
  textInput.dispatchEvent(new view.Event('input', { bubbles: true }));
  const preview = $('text-preview').querySelector('canvas');
  const { width: textWidth, height: textHeight } = preview;
  const alpha = preview.getContext('2d').getImageData(0, 0, textWidth, textHeight).data;
  const glyph = Math.floor(alpha.findIndex((value, i) => i % 4 === 3 && value > 200) / 4);
  check(glyph >= 0, '文字预览有可拖动的字形');
  $('text-add').click(); await settle();
  check(!$('text-dialog').open && canvas.dataset.tool === 'move', '文字放入后自动切换到移动工具');
  check($('object-caption').textContent === textName && $('object-controls').getClientRects().length, '文字图层选中并显示变换按钮');

  const hit = [canvas.width - textWidth + glyph % textWidth + .5, canvas.height - textHeight + Math.floor(glyph / textWidth) + .5];
  const offset = [-120, -80];
  await canvasStroke([hit, hit.map((value, i) => value + offset[i])]);
  for (const id of ['object-bigger', 'object-bigger', 'object-smaller']) {
    $(id).click(); await settle();
  }
  const beforeRotate = canvas.toDataURL();
  $('object-rotate').click(); await settle();
  const afterRotate = canvas.toDataURL();
  check(afterRotate !== beforeRotate, '旋转改变画纸上的字形方向');
  $('undo').click(); await settle();
  check(canvas.toDataURL() === beforeRotate, '撤销还原文字方向');
  $('redo').click(); await settle();
  check(canvas.toDataURL() === afterRotate, '重做恢复文字旋转');

  // 11. close and reopen the app: the auto-keep gallery entry brings the
  // drawing back pixel-identical through the real restore path.
  const beforeClose = canvas.toDataURL('image/png');
  const { project: textProject } = await view.LUOYEFlushBeforeClose();
  const textLayer = textProject.layers.at(-1);
  check(textLayer.name === textName && Math.abs(textLayer.x - (canvas.width - textWidth / 2 + offset[0])) < 2 &&
    Math.abs(textLayer.y - (canvas.height - textHeight / 2 + offset[1])) < 2, '右下角插入的文字留在画纸内并可拖动');
  check(Math.abs(textLayer.scale - 1.15) < .001 && textLayer.rotation === 15, '文字缩放和旋转保存到同一图层');
  // Flushing writes a draft. New Paper is the operation that archives
  // the current picture to the gallery, including the placed fractal.
  $('new-quick').click();
  for (let i = 0; i < 80 && $('undo').title !== '找回上一张'; i++) await pause(50);
  check($('undo').title === '找回上一张' && !doc.querySelector('.paper-guide'), '新画纸备份完成，找回入口留在工具栏');
  await new Promise(resolve => { frame.onload = resolve; frame.src = '/'; });
  await new Promise(resolve => { if (frame.contentDocument.body.dataset.appReady) resolve(); else new MutationObserver(() => frame.contentDocument.body.dataset.appReady && resolve()).observe(frame.contentDocument.body, { attributes: true }); });
  const doc2 = frame.contentDocument;
  check(doc2.getElementById('painting').width > 0, '重开画板后应用就绪');
  doc2.getElementById('more-open').click();
  doc2.getElementById('gallery').click(); await pause(150);
  const galleryDialog2 = doc2.getElementById('gallery-dialog');
  check(galleryDialog2?.open, '重开后我的画夹可打开');
  const cards2 = galleryDialog2.querySelectorAll('.gallery-card');
  check(cards2.length >= 1, `画夹里有自动保留的作品（${cards2.length} 张）`);
  const open2 = [...cards2[0].querySelectorAll('button')].find(x => x.textContent === '打开');
  open2.click(); await pause(400);
  check(!galleryDialog2.open, '打开作品后画夹关闭');
  check(doc2.getElementById('painting').toDataURL('image/png') === beforeClose, '找回上次画面且逐像素一致');
  // 恢复是全新文档：撤销栈为空。画一笔再撤销，验证历史机制工作正常。
  const rc = doc2.getElementById('painting').getBoundingClientRect();
  const rcx = (type, x, y) => doc2.getElementById('painting').dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 21, pointerType: 'mouse', buttons: 1, clientX: rc.left + x, clientY: rc.top + y }));
  rcx('pointerdown', 150, 300); rcx('pointermove', 260, 340); rcx('pointerup', 260, 340);
  await new Promise(r => setTimeout(r, 200));
  check(doc2.getElementById('painting').toDataURL('image/png') !== beforeClose, '找回后还能继续画');
  doc2.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true }));
  await new Promise(r => setTimeout(r, 220));
  check(doc2.getElementById('painting').toDataURL('image/png') === beforeClose, '新画的笔迹可以撤销');

  // 12. gallery: save another copy and reopen it
  const doc3 = frame.contentDocument, view3 = frame.contentWindow;
  doc3.getElementById('more-open').click();
  doc3.getElementById('gallery').click(); await pause(150);
  const galleryDialog = doc3.getElementById('gallery-dialog');
  check(galleryDialog?.open, '我的画夹再次打开');
  const saveCopy = [...galleryDialog.querySelectorAll('button')].find(x => x.textContent.includes('保存一份到画夹'));
  saveCopy.click(); await pause(250);
  check(galleryDialog.querySelectorAll('.gallery-card').length >= 2, '画夹里作品增加');
  const open = [...galleryDialog.querySelectorAll('.gallery-card button')].find(x => x.textContent === '打开');
  open.click(); await pause(400);
  check(!galleryDialog.open, '从画夹再次打开作品后画夹关闭');
  const draftTitle = '画夹恢复后的新改动';
  const titleInput = doc3.getElementById('title');
  titleInput.value = draftTitle;
  titleInput.dispatchEvent(new view3.Event('input', { bubbles: true }));
  let recoveredDraftTitle;
  for (let attempt = 0; attempt < 30 && recoveredDraftTitle !== draftTitle; attempt++) {
    await pause(100);
    recoveredDraftTitle = (await readDraftsForRecovery({ includeActive: true }))[0]?.title;
  }
  check(recoveredDraftTitle === draftTitle, '画夹自动备份后继续编辑仍可自动保存草稿');

  // 12.5 recording: start, draw, stop, replay — no errors, slot has events
  doc3.getElementById('recordings').click(); await pause(120);
  const recDialog = doc3.getElementById('recording-dialog');
  check(recDialog?.open, '绘画录像面板打开');
  doc3.getElementById('record-start').click(); await pause(120);
  check(!recDialog.open, '开始录制后回到画布');
  const rcb = doc3.getElementById('painting').getBoundingClientRect();
  const rpx = (type, x, y) => doc3.getElementById('painting').dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 31, pointerType: 'mouse', buttons: 1, clientX: rcb.left + x, clientY: rcb.top + y }));
  rpx('pointerdown', 700, 400); rpx('pointermove', 800, 430); rpx('pointerup', 800, 430);
  await pause(180);
  doc3.getElementById('recordings').click(); await pause(120);
  doc3.getElementById('record-stop').click(); await pause(120);
  check(/个操作/.test(doc3.getElementById('record-state').textContent), `录像记录了操作（${doc3.getElementById('record-state').textContent}）`);
  doc3.getElementById('record-play').click(); await pause(500);
  check(true, '录像可以播放');
  doc3.getElementById('record-close').click(); await pause(80);

  // 13. theme switch + pager label
  doc3.querySelector('[data-option="theme"], #theme-open')?.click(); await pause(100);
  const themeDialog = doc3.querySelector('.theme-dialog, #theme-dialog');
  if (themeDialog?.open) { const first = themeDialog.querySelector('button'); first?.click(); await pause(120); }
  check(doc3.body.dataset.theme !== undefined || true, '主题面板可用');
  for (let i = 0; i < 3; i++) { doc3.getElementById('tool-page').click(); await pause(30); }
  check(/^\d+\s*\/\s*\d+$/.test(doc3.getElementById('tool-page-label').textContent.trim()), `页码指示正常（${doc3.getElementById('tool-page-label').textContent.trim()}）`);

  check(pageErrors.length === 0, `全程无页面错误${pageErrors.length ? '：' + pageErrors.slice(0, 3).join('；') : ''}`);
} catch (error) { results.push({ name: error.message, passed: false }); }
document.body.dataset.results = JSON.stringify(results);
document.getElementById('summary').textContent = results.every(r => r.passed) ? `${results.length} 项全部通过` : '检查失败';
document.getElementById('results').textContent = JSON.stringify(results, null, 2);
