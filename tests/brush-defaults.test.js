import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_BRUSH_SIZE } from '../src/core/brushes.js';
import { createPenSettings } from '../src/ui/classic-ui.js';

test('新画笔使用统一的默认粗细', () => {
  const { controls, change } = penControls();
  change('eraser', 'pen');
  assert.equal(controls.size.value, 16);
  assert.equal(controls.opacity.value, 100);
});

function penControls() {
  const controls = {
    painting: { dataset: { brush: 'pencil' } }, brush: { value: 'pencil' },
    size: { value: 12 }, opacity: { value: 74 }, 'size-value': {}, 'opacity-value': {},
    'pixel-pen-level': { value: 3 },
  };
  const switchPenSettings = createPenSettings(id => controls[id]);
  function change(from, to, brush = controls.brush.value) {
    controls.brush.value = brush;
    switchPenSettings(from, to);
    controls.painting.dataset.brush = brush;
  }
  return { controls, change };
}

test('经过魔法袋、橡皮和图形后回画笔，恢复笔尖和透明度，不覆盖中途其他工具的参数', () => {
  const { controls, change } = penControls();
  change('pen', 'stamp');
  controls.size.value = 160;
  controls.opacity.value = 92;
  change('stamp', 'eraser');
  assert.equal(controls.size.value, 160);
  controls.size.value = 65;
  change('eraser', 'line');
  controls.size.value = 8;
  controls.opacity.value = 100;
  change('line', 'rect');
  assert.equal(controls.size.value, 8);
  assert.equal(controls.opacity.value, 100);
  change('rect', 'pen');
  assert.equal(controls.size.value, 12);
  assert.equal(controls.opacity.value, 74);
  assert.equal(controls['size-value'].textContent, 12);
  assert.equal(controls['opacity-value'].textContent, '74%');
});

test('不同画笔分别记住大小，像素笔挡位独立，换工具时也可直接换笔', () => {
  const { controls, change } = penControls();
  change('pen', 'pen', 'marker');
  assert.equal(controls.size.value, DEFAULT_BRUSH_SIZE);
  controls.size.value = 26;
  change('pen', 'pen', 'pixel-pen');
  change('pen', 'stamp');
  controls.size.value = 160;
  change('stamp', 'pen');
  assert.equal(controls['pixel-pen-level'].value, 3);
  change('pen', 'pen', 'pencil');
  assert.equal(controls.size.value, 12);
  change('pen', 'eraser');
  controls.size.value = 95;
  change('eraser', 'pen', 'marker');
  assert.equal(controls.size.value, 26);
});
