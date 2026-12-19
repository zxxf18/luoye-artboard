// Keep the corner illustrations at the paper's short-edge scale. Some frames
// have a band of repeating trim between two rows of illustrations. On tall
// sheets repeat only that band, alternating direction so adjacent edges meet.
export function drawPaperFrame(ctx, image, width, height, repeatY) {
  const scale = Math.min(width, height) / Math.min(image.width, image.height);
  const inset = Math.min(image.width, image.height) * .28;
  const corner = inset * scale;
  const sx = [0, inset, image.width - inset, image.width];
  const dx = [0, corner, width - corner, width];
  const repeat = height > width && Array.isArray(repeatY) &&
    repeatY[0] > 0 && repeatY[0] < repeatY[1] && repeatY[1] < image.height;
  const [start, end] = repeat ? repeatY : [inset, image.height - inset];
  const top = repeat ? Math.round(start * scale) : corner;
  const bottom = height - (repeat ? Math.round((image.height - end) * scale) : corner);

  function row(y, h, destY, destH, sidesOnly) {
    for (let x = 0; x < 3; x++) {
      if (sidesOnly && x === 1) continue;
      ctx.drawImage(image, sx[x], y, sx[x + 1] - sx[x], h,
        dx[x], destY, dx[x + 1] - dx[x], destH);
    }
  }
  row(0, start, 0, top, false);
  row(end, image.height - end, bottom, height - bottom, false);
  const span = bottom - top;
  if (!repeat) return row(start, end - start, top, span, true);
  // An odd number of strips restores the original orientation at the bottom.
  // Limit work for extremely narrow imported paper or a short source band.
  const ratio = span / ((end - start) * scale);
  const count = Math.min(15, 1 + 2 * Math.floor(ratio / 2));
  for (let i = 0; i < count; i++) {
    const from = top + Math.round(span * i / count);
    const to = top + Math.round(span * (i + 1) / count);
    if (from === to) continue;
    if (i % 2) {
      ctx.save();
      ctx.translate(0, from + to);
      ctx.scale(1, -1);
    }
    row(start, end - start, from, to - from, true);
    if (i % 2) ctx.restore();
  }
}
