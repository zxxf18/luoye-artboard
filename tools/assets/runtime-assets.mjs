import { copyFile, mkdir } from 'node:fs/promises';
import path from 'node:path';

const assetReadme = 'assets/README.md';

// Safari also requests conventional filenames at the site root for Web Clips.
// Keep these in both static outputs so they work on any host, including offline.
export const webIconAliases = new Map([
  ['apple-touch-icon-152x152.png', 'branding/apple-touch-icon-152.png'],
  ['apple-touch-icon-180x180.png', 'apple-touch-icon.png'],
  ['apple-touch-icon-precomposed.png', 'apple-touch-icon.png'],
]);

// Derive the exact list once, including non-cover animation and stamp frames.
export function runtimeAssetPaths(catalog) {
  const paths = new Set(['assets/grain-0.png', 'assets/grain-1.png']);
  for (const item of catalog) {
    const groups = (item.fairyGroups ?? []).flatMap(group => group.frames);
    for (const file of [item.src, item.thumbnail, ...(item.frames ?? []), ...groups]) {
      if (typeof file !== 'string' || !/^assets\/(?:[\w-]+\/)*[\w-]+\.(?:png|webp|svg|jpe?g|gif|bmp)$/i.test(file))
        throw new Error(`Invalid asset path in ${item.id}: ${file}`);
      paths.add(file);
    }
  }
  return paths;
}

export function includeAsset(relative, paths) {
  return !relative.startsWith('assets/') || paths.has(relative) ||
    relative === assetReadme || relative === 'assets/catalog.js' || relative === 'assets/catalog.json';
}

export async function copyWebIconAliases(output) {
  for (const [file, source] of webIconAliases) {
    await copyFile(path.join(output, source), path.join(output, file));
  }
}

export async function copyRuntimeAssets(publicRoot, output, catalog) {
  // Avoid walking source archives and silently omitting missing catalog files.
  // The two catalog files are generated separately from the same input.
  const files = [...runtimeAssetPaths(catalog), assetReadme];
  const directories = new Set(files.map(file => path.dirname(file)));
  for (const dir of directories) await mkdir(path.join(output, dir), { recursive: true });

  // Bound outstanding copies, including during two parallel client builds.
  for (let i = 0; i < files.length; i += 16) {
    const copies = files.slice(i, i + 16).map(file =>
      copyFile(path.join(publicRoot, file), path.join(output, file)));
    const failed = (await Promise.allSettled(copies)).find(result => result.status === 'rejected');
    if (failed) throw failed.reason;
  }
}
