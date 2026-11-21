import { copyFile, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');
const outDir = resolve(rootDir, 'demo');

await mkdir(outDir, { recursive: true });

await build({
  entryPoints: [resolve(rootDir, 'src', 'demo', 'app.ts')],
  bundle: true,
  format: 'iife',
  target: 'es2022',
  platform: 'browser',
  outfile: resolve(outDir, 'demo.js'),
  sourcemap: false,
  logLevel: 'info',
});

await copyFile(resolve(rootDir, 'obsidian', 'styles.css'), resolve(outDir, 'styles.css'));

process.stdout.write(`Built standalone browser demo in ${outDir}\n`);
