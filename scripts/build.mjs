import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cp, readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const dist = join(root, 'dist');
const compiler = join(root, 'node_modules', 'typescript', 'lib', 'tsc.js');
for (const project of ['tsconfig.json', 'tsconfig.worker.json']) {
  const result = spawnSync(process.execPath, [compiler, '-p', project], { cwd: root, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}
await cp(join(root, 'public'), dist, { recursive: true });

async function listFiles(directory, prefix = './') {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const path = prefix + entry.name;
    if (entry.isDirectory()) files.push(...await listFiles(join(directory, entry.name), path + '/'));
    else files.push(path);
  }
  return files;
}

const assets = (await listFiles(dist)).filter(path => path !== './sw.js').sort();
const hash = createHash('sha256');
for (const path of assets) hash.update(path).update(await readFile(join(dist, path)));
const workerPath = join(dist, 'sw.js');
const worker = await readFile(workerPath, 'utf8');
const version = hash.update(worker).digest('hex').slice(0, 20);
await writeFile(workerPath, 'const version = ' + JSON.stringify(version) + ';\n' +
  'const assets = ' + JSON.stringify(assets) + ';\n' + worker);
console.log('Static web app built in dist/');
