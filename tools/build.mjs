import { mkdir, cp, writeFile, rm, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { bundle, root } from './bundle.mjs';
import { canvasAssets } from './canvas-assets.mjs';
import { renderTabletShell } from './tablet-shell.mjs';
import { copyRuntimeAssets, copyWebIconAliases } from './assets/runtime-assets.mjs';
import { readAssetCatalog, renderRuntimeAssetCatalog } from './assets/asset-distribution.mjs';
import { addOfflineWebShell, finalizeOfflineWeb, offlineWebFiles } from './offline-web.mjs';
import { Script } from 'node:vm';
import { createHash } from 'node:crypto';

const TRACKER_ORIGIN = 'https://yebuluo.com.cn';
const TRACKER_SCRIPT = /<script\b[^>]*\bsrc=["']https:\/\/yebuluo\.com\.cn\/stats\/tracker\.js["'][^>]*><\/script>/gi;

export function stripRemoteTracker(html) {
  return html.replace(TRACKER_SCRIPT, '').replaceAll(` ${TRACKER_ORIGIN}`, '');
}

export function buildIndex(html, { client = false, distribution = 'community', showProjectLink = distribution !== 'store', showDonationLink = distribution !== 'store', privacyPolicy = '' } = {}) {
  const output = client ? stripRemoteTracker(html) : html;
  if (!['community', 'store'].includes(distribution)) throw new Error('Unknown distribution: '+distribution);
  const index = output.replace('<html', `<html data-project-link="${showProjectLink}" data-donation-link="${showDonationLink}"`);
  return privacyPolicy ? index.replace(/<body\b[^>]*>/, body => `${body}\n<template id="bundled-privacy-policy">${privacyPolicy}</template>`) : index;
}

export async function build({ client = false, distribution = 'community', showProjectLink, showDonationLink, offlineWeb = false, privacyPolicy = '',
  output = path.join(root, offlineWeb ? 'build/offline' : 'dist') } = {}) {
  output = path.resolve(root, output);
  const relative = path.relative(root, output);
  const clientDirectories = [path.join('build', 'client'), path.join('android', 'app', 'build', 'generated', 'luoyeWebAssets')];
  if (relative !== 'dist' && relative !== path.join('build', 'offline') &&
      !clientDirectories.some(dir => relative.startsWith(dir + path.sep))) {
    throw new Error(`资源输出必须位于 dist 或构建目录中：${output}`);
  }
  const lock = path.join(root, 'build/resource-locks', createHash('sha256').update(output).digest('hex'));
  await mkdir(path.dirname(lock), { recursive: true });
  try {
    await mkdir(lock);
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    throw new Error(`另一个构建正在使用资源目录 ${output}，请等它完成后重试。`, { cause: error });
  }

  try {
    const script = await bundle();
    new Script(script, { filename: 'app.js' });
    // Remove generated output so old or rejected assets cannot survive a rebuild.
    await rm(output, { recursive: true, force: true });
    await mkdir(output, { recursive: true });
    const publicRoot = path.join(root, 'public');
    const catalog = await readAssetCatalog(root);
    await copyRuntimeAssets(publicRoot, output, catalog);
    await cp(publicRoot, output, { recursive: true, filter: source => {
      const relative = path.relative(publicRoot, source).split(path.sep).join('/');
      if (relative === 'assets') return false;
      if (offlineWebFiles.has(relative)) return offlineWeb;
      if (offlineWeb && /^(?:tablet(?:-shell\.(?:js|css)|\.html)|branding\/.+\.(?:ico|icns))$/.test(relative)) return false;
      return true;
    } });
    await copyWebIconAliases(output);
    await writeFile(path.join(output,'assets/catalog.json'),JSON.stringify(catalog,null,2)+'\n');
    await writeFile(path.join(output,'assets/catalog.js'),renderRuntimeAssetCatalog(catalog));
    const indexPath = path.join(output, 'index.html');
    const index = await readFile(indexPath, 'utf8');
    const outputIndex = buildIndex(index, { client: client || offlineWeb, distribution, showProjectLink, showDonationLink, privacyPolicy });
    await writeFile(indexPath, offlineWeb ? addOfflineWebShell(outputIndex) : outputIndex, 'utf8');
    await cp(path.join(root,'LICENSE'),path.join(output,'LICENSE.txt'));
    await writeFile(path.join(output,'SOURCE.txt'),'Corresponding source: https://github.com/zxxf18/luoye-artboard\nLicense: GNU AGPL version 3.\n');
    if (!offlineWeb) {
      const tabletPath = path.join(output, 'tablet.html');
      const tablet = await readFile(tabletPath, 'utf8');
      await writeFile(tabletPath, renderTabletShell(tablet, outputIndex), 'utf8');
    }
    await writeFile(path.join(output, 'app.js'), script);
    await writeFile(path.join(output, 'canvas-assets.js'), await canvasAssets(path.join(root,'public')));
    if (offlineWeb) {
      const { bytes } = await finalizeOfflineWeb(output);
      console.log(`离线 Web App：${catalog.length} 项素材，下载约 ${Math.ceil(bytes / 1024 ** 2)} MiB。`);
    }
    console.log(`Desktop interface resources built: ${output}${client ? ' (client)' : ''}`);
    return output;
  } finally {
    await rm(lock, { recursive: true, force: true });
  }
}

if (path.resolve(process.argv[1] || '') === fileURLToPath(import.meta.url)) {
  await build({ distribution: process.argv.includes('--store') ? 'store' : 'community', offlineWeb: process.argv.includes('--offline-web') });
}
