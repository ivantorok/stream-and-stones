import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');
const outDir = resolve(rootDir, 'dist', 'obsidian-plugin');

await mkdir(outDir, { recursive: true });

await build({
  entryPoints: [resolve(rootDir, 'src', 'obsidian', 'main.ts')],
  bundle: true,
  minify: true,
  treeShaking: true,
  format: 'cjs',
  target: 'es2022',
  platform: 'browser',
  external: ['obsidian'],
  outfile: resolve(outDir, 'main.js'),
  sourcemap: false,
  logLevel: 'info',
});

const manifestPath = resolve(rootDir, 'obsidian', 'manifest.json');
const rootManifestPath = resolve(rootDir, 'manifest.json');
const manifestRaw = await readFile(manifestPath, 'utf8');

await Promise.all([
  writeFile(rootManifestPath, manifestRaw, 'utf8'),
  copyFile(manifestPath, resolve(outDir, 'manifest.json')),
  copyFile(resolve(rootDir, 'obsidian', 'styles.css'), resolve(outDir, 'styles.css')),
]);

process.stdout.write(`Built Obsidian plugin bundle in ${outDir}\n`);
