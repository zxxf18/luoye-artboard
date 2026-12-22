import { localizedUICopy } from './i18n.js';

// Read before mountDisplay writes the default size. Older builds saved the
// size on launch, even when the child closed the window without drawing.
export function claimFirstVisit() {
  try {
    const key = 'luoye-first-visit';
    if (localStorage.getItem(key) || localStorage.getItem('luoye-first-stroke') ||
        localStorage.getItem('luoye-ui-size')) return false;
    localStorage.setItem(key, '1');
    return true;
  } catch {
    // When storage is unavailable we cannot promise to show the guide just once.
    return false;
  }
}

function visitStops() {
  const mobile = document.querySelector('.mobile-command[data-mobile-panel="brushes"]');
  const compact = mobile?.getBoundingClientRect().width > 0;
  const stops = [
    [compact ? mobile : document.querySelector('.brush-box'), '先挑一支喜欢的笔吧'],
    compact
      ? [document.querySelector('.mobile-command[data-mobile-panel="options"]'), '点「参数」，选个颜色']
      : [document.querySelector('#swatches .swatch:nth-child(6)'), '点这里，换个颜色'],
    [document.getElementById('painting'), '在白纸上划一划，试试你的笔'],
    [document.getElementById('save'), '点这里，把画保存下来'],
  ];
  return stops.filter(([element]) => {
    const box = element?.getBoundingClientRect();
    if (!box?.width || !box.height) return false;
    // The header can scroll horizontally on phones.
    const clip = element.closest('.header-actions')?.getBoundingClientRect();
    const x = box.left + box.width / 2, y = box.top + box.height / 2;
    return x > 0 && x < innerWidth && y > 0 && y < innerHeight &&
      (!clip || (x >= clip.left && x <= clip.right));
  });
}

// Work in the editor's coordinate space, including inside the tablet iframe.
// The brush tip is 44% down the transparent illustration.
export function visitPlacement(target, view, child, card) {
  const fit = (value, max) => Math.max(6, Math.min(value, max - 6));
  const right = target.left + target.width / 2 < view.width / 2;
  const edge = right ? target.left + target.width : target.left;
  const center = target.top + target.height / 2;
  // Near the header, stand below the control and point up at its lower corner.
  const raised = center < child.height * .44 + 6;
  const gap = raised ? 4 : 10;
  const x = fit(right ? edge + gap : edge - gap - child.width, view.width - child.width);
  const y = fit(raised ? target.top + target.height + gap : center - child.height * .44,
    view.height - child.height);
  const beside = right ? x + child.width : x - card.width;
  const stacked = beside < 6 || beside + card.width > view.width - 6;
  const cardX = stacked ? x + (child.width - card.width) / 2 : beside;
  const cardY = stacked
    ? (center < view.height / 2 ? y + child.height + 5 : y - card.height - 5)
    : y + (child.height - card.height) / 2;
  return { right, x, y, raised, cardX: fit(cardX, view.width - card.width),
    cardY: fit(cardY, view.height - card.height), stacked };
}

export function showFirstVisit() {
  const guide = document.createElement('aside');
  guide.id = 'first-visit';
  guide.className = 'first-visit';
  guide.innerHTML = `
    <div class="visit-spot" aria-hidden="true"></div>
    <img class="visit-child" src="branding/first-visit.webp" width="640" height="660" alt="" draggable="false">
    <div class="visit-card">
      <div role="status" aria-atomic="true"><span class="visit-count"></span><p id="visit-tip"></p></div>
      <div class="visit-actions">
        <button type="button" class="visit-skip">跳过</button>
        <button type="button" class="visit-next" aria-describedby="visit-tip"></button>
      </div>
    </div>`;
  const spot = guide.querySelector('.visit-spot'), child = guide.querySelector('img');
  const card = guide.querySelector('.visit-card'), tip = guide.querySelector('p');
  const next = guide.querySelector('.visit-next'), count = guide.querySelector('.visit-count');
  let index = 0, last = false, frame, target;
  const resize = new ResizeObserver(schedule);

  function close() {
    cancelAnimationFrame(frame);
    resize.disconnect();
    window.removeEventListener('resize', schedule);
    document.removeEventListener('scroll', schedule, true);
    document.removeEventListener('pointerdown', outside, true);
    document.removeEventListener('click', outside, true);
    document.removeEventListener('keydown', onKey, true);
    guide.remove();
  }
  function outside(event) {
    if (guide.contains(event.target)) return;
    // Let the real brush and swatch handlers run. A child can follow along
    // by choosing either one instead of reading the Next button.
    if ((target?.matches('.brush-box') && event.target.closest('.brush-card')) ||
        (target?.matches('.swatch') && event.target.closest('#swatches .swatch'))) {
      if (event.type === 'click') advance();
      return;
    }
    // A stroke, even through the illustration, goes straight to the canvas.
    close();
  }
  function onKey(event) {
    if (event.key === 'Escape') close();
  }
  function schedule() {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(render);
  }
  function move(element, left, top) {
    element.style.left = left + 'px';
    element.style.top = top + 'px';
  }
  function render() {
    const stops = visitStops();
    if (!stops.length || document.querySelector('dialog[open]')) return close();
    index = Math.min(index, stops.length - 1);
    target = stops[index][0];
    last = index === stops.length - 1;
    const message = localizedUICopy(stops[index][1]);
    if (tip.textContent !== message) tip.textContent = message;
    const progress = (index + 1) + ' / ' + stops.length;
    if (count.textContent !== progress) count.textContent = progress;
    const action = localizedUICopy(last ? '开始画画' : '下一步');
    if (next.textContent !== action) next.textContent = action;
    const box = target.getBoundingClientRect();
    const paper = target.id === 'painting';
    const size = Math.min(60, box.height / 3, box.width / 3);
    const anchor = paper ? {
      left: box.left + box.width * .3 - size / 2, top: box.top + (box.height - size) / 2,
      width: size, height: size,
    } : box;
    move(spot, anchor.left - 4, anchor.top - 4);
    spot.style.width = anchor.width + 8 + 'px';
    spot.style.height = anchor.height + 8 + 'px';
    spot.classList.toggle('on-paper', paper);
    const pos = visitPlacement(anchor, { width: innerWidth, height: innerHeight },
      { width: child.offsetWidth, height: child.offsetHeight }, card.getBoundingClientRect());
    guide.dataset.side = pos.stacked ? 'stack' : pos.right ? 'right' : 'left';
    const pose = pos.raised ? 'branding/first-visit-up.webp' : 'branding/first-visit.webp';
    if (child.getAttribute('src') !== pose) child.src = pose;
    child.style.transform = pos.right ? 'scaleX(-1)' : '';
    move(child, pos.x, pos.y);
    move(card, pos.cardX, pos.cardY);
  }

  function advance() {
    if (last) return close();
    index++;
    render();
  }
  guide.querySelector('.visit-skip').onclick = close;
  next.onclick = advance;
  document.body.prepend(guide);
  document.addEventListener('pointerdown', outside, true);
  document.addEventListener('click', outside, true);
  document.addEventListener('keydown', onKey, true);
  document.addEventListener('scroll', schedule, true);
  window.addEventListener('resize', schedule);
  resize.observe(card);
  resize.observe(child);
  resize.observe(document.getElementById('painting'));
  render();
  if (document.activeElement === document.body) next.focus({ preventScroll: true });
}
