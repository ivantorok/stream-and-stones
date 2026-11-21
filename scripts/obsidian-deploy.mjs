import { execFileSync } from 'node:child_process';
import { copyFile, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');
const distDir = resolve(rootDir, 'dist', 'obsidian-plugin');
const PLUGIN_ID = 'stream-and-stones';
const PLUGIN_FILES = ['main.js', 'manifest.json', 'styles.css'];

function parseArgs(argv) {
  const opts = {
    vault: process.env.OBSIDIAN_VAULT || null,
    vaultPath: null,
    open: false,
    skipBuild: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--vault' && argv[i + 1]) {
      opts.vault = argv[++i];
    } else if (arg === '--vault-path' && argv[i + 1]) {
      opts.vaultPath = argv[++i];
    } else if (arg === '--open') {
      opts.open = true;
    } else if (arg === '--no-build') {
      opts.skipBuild = true;
    } else if (arg === '--help' || arg === '-h') {
      process.stdout.write(
        [
          'Usage: node scripts/obsidian-deploy.mjs [options]',
          '',
          'Builds and installs Stream & Stones into an active Obsidian vault via Obsidian CLI,',
          'then enables and reloads the plugin live.',
          '',
          'Options:',
          '  --vault <name>       Target a specific Obsidian vault by name (default: active vault)',
          '  --vault-path <path>  Explicit filesystem path to the vault root',
          '  --open               Also open the Stream & Stones view after reloading',
          '  --no-build           Skip running build-obsidian.mjs before copying',
          '',
        ].join('\n'),
      );
      process.exit(0);
    }
  }
  return opts;
}

function runObsidian(args, vault) {
  const fullArgs = vault ? [`vault=${vault}`, ...args] : args;
  const stdout = execFileSync('obsidian', fullArgs, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return stdout.trim();
}

const opts = parseArgs(process.argv.slice(2));

if (!opts.skipBuild) {
  execFileSync(process.execPath, [resolve(rootDir, 'scripts', 'build-obsidian.mjs')], {
    stdio: 'inherit',
  });
}

const vaultPath = opts.vaultPath ?? runObsidian(['vault', 'info=path'], opts.vault);
if (!vaultPath || vaultPath.startsWith('Error:')) {
  throw new Error(`Could not resolve Obsidian vault path via Obsidian CLI: "${vaultPath}"`);
}

const vaultName = opts.vault ?? runObsidian(['vault', 'info=name'], opts.vault);
const targetPluginDir = resolve(vaultPath, '.obsidian', 'plugins', PLUGIN_ID);
await mkdir(targetPluginDir, { recursive: true });

await Promise.all(
  PLUGIN_FILES.map((file) => copyFile(resolve(distDir, file), resolve(targetPluginDir, file))),
);

// Ensure Obsidian discovers newly copied manifests before enabling/reloading
runObsidian(['eval', 'code=await app.plugins.loadManifests()'], opts.vault);

const enabledPlugins = runObsidian(['plugins:enabled'], opts.vault)
  .split(/\r?\n/)
  .map((line) => line.trim())
  .filter(Boolean);

const actionOut = enabledPlugins.includes(PLUGIN_ID)
  ? runObsidian(['plugin:reload', `id=${PLUGIN_ID}`], opts.vault)
  : runObsidian(['plugin:enable', `id=${PLUGIN_ID}`], opts.vault);

if (opts.open) {
  runObsidian(['command', `id=${PLUGIN_ID}:open-stream-and-stones-view`], opts.vault);
}

const commandsOut = runObsidian(['commands', `filter=${PLUGIN_ID}`], opts.vault);
const commands = commandsOut
  .split(/\r?\n/)
  .map((line) => line.trim())
  .filter(Boolean);

process.stdout.write(
  [
    `Deployed ${PLUGIN_ID} → ${targetPluginDir} (vault: "${vaultName}")`,
    `  ${actionOut}`,
    `  Registered commands (${commands.length}): ${commands.join(', ')}`,
    '',
  ].join('\n'),
);
