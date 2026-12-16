import { link, mkdir, readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from './build.mjs';

async function filesIn(root) {
  const files = new Set();
  for (const entry of await readdir(root, { recursive: true, withFileTypes: true })) {
    if (entry.isDirectory()) continue;
    if (!entry.isFile()) throw new Error(`Unexpected non-file in static site: ${entry.name}`);
    files.add(path.relative(root, path.join(entry.parentPath, entry.name)));
  }
  return files;
}

// Work only on finished, immutable Docker outputs. Link individual files,
// never whole directories: online-only resources must stay out of /offline/.
export async function attachOfflineSite(site, offline) {
  const onlineFiles = await filesIn(site);
  const offlineFiles = await filesIn(offline);
  const destination = path.join(site, 'offline');
  await mkdir(destination);
  let shared = 0, bytes = 0;
  for (const file of offlineFiles) {
    const target = path.join(destination, file);
    let source = path.join(offline, file);
    if (onlineFiles.has(file)) {
      const online = path.join(site, file);
      const data = await readFile(online);
      if (data.equals(await readFile(source))) {
        source = online;
        shared++;
        bytes += data.length;
      }
    }
    await mkdir(path.dirname(target), { recursive: true });
    await link(source, target);
  }
  return { shared, bytes };
}

if (path.resolve(process.argv[1] || '') === fileURLToPath(import.meta.url)) {
  const site = await build({ distribution: 'store', output: 'build/client/docker' });
  const offline = await build({ distribution: 'store', offlineWeb: true, output: 'build/client/docker-offline' });
  const { shared, bytes } = await attachOfflineSite(site, offline);
  console.log(`Docker static site shares ${shared} files (${bytes} bytes).`);
}
