import { readFile } from 'node:fs/promises';
import path from 'node:path';

const runtimeFields = [
  'id', 'name', 'category', 'collection', 'src', 'thumbnail', 'width', 'height',
  'coloring', 'frames', 'frameDuration', 'frameRepeatY', 'fairyMode', 'fairyGroups', 'fairyBehavior',
];

// Keep provenance and original resources in catalog.json. The startup script
// needs the displayed artwork, placement metadata, and frame playback data.
export function renderRuntimeAssetCatalog(catalog) {
  const assets = catalog.map(asset =>
    Object.fromEntries(runtimeFields.filter(key => Object.hasOwn(asset, key)).map(key => [key, asset[key]])));
  return 'window.LUOYE_ASSETS = ' + JSON.stringify(assets) + ';\n';
}

export async function readAssetCatalog(root) {
  return JSON.parse(await readFile(path.join(root, 'public/assets/catalog.json'), 'utf8'));
}

// The old store batch publishes a whole sheet and a single cover at once.
// Replaying it for a partially replaced sheet would undo later cell repairs.
export function storeArtJobs(plan, catalog) {
  const items = new Map(catalog.map(item => [item.id, item]));
  return plan.filter(job => {
    const item = items.get(job.id);
    if (!item) throw new Error('Unknown asset ' + job.id);
    if (item.quality === 'original-imagegen-text-only') return false;
    if (item.masterSource?.startsWith('local-only/gallery-quality/')) return false;
    return !item.repairs?.some(repair => repair.masterSource || repair.sourceCommit);
  });
}
