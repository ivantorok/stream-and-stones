#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { readFile, stat, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');
const distPluginDir = resolve(rootDir, 'dist', 'obsidian-plugin');
const REQUIRED_BRAT_ASSETS = ['main.js', 'manifest.json', 'styles.css'];

export function bumpSemver(version, kind = 'patch') {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(String(version).trim());
  if (!match) {
    throw new Error(`Invalid semver version: "${version}"`);
  }
  const major = Number(match[1]);
  const minor = Number(match[2]);
  const patch = Number(match[3]);
  if (kind === 'major') {
    return `${major + 1}.0.0`;
  }
  if (kind === 'minor') {
    return `${major}.${minor + 1}.0`;
  }
  if (kind === 'patch') {
    return `${major}.${minor}.${patch + 1}`;
  }
  throw new Error(`Unknown bump kind: "${kind}"`);
}

export async function syncVersionManifests(targetRootDir, targetVersion) {
  if (!/^\d+\.\d+\.\d+$/.test(targetVersion)) {
    throw new Error(`Invalid target version "${targetVersion}" (expected X.Y.Z)`);
  }

  const pkgPath = resolve(targetRootDir, 'package.json');
  const obsManifestPath = resolve(targetRootDir, 'obsidian', 'manifest.json');
  const rootManifestPath = resolve(targetRootDir, 'manifest.json');
  const versionsPath = resolve(targetRootDir, 'versions.json');

  const pkg = JSON.parse(await readFile(pkgPath, 'utf8'));
  const obsManifest = JSON.parse(await readFile(obsManifestPath, 'utf8'));
  let versions = {};
  try {
    versions = JSON.parse(await readFile(versionsPath, 'utf8'));
  } catch {
    versions = {};
  }

  pkg.version = targetVersion;
  obsManifest.version = targetVersion;
  versions[targetVersion] = obsManifest.minAppVersion;

  const pkgJson = JSON.stringify(pkg, null, 2) + '\n';
  const manifestJson = JSON.stringify(obsManifest, null, 2) + '\n';
  const versionsJson = JSON.stringify(versions, null, 2) + '\n';

  await Promise.all([
    writeFile(pkgPath, pkgJson, 'utf8'),
    writeFile(obsManifestPath, manifestJson, 'utf8'),
    writeFile(rootManifestPath, manifestJson, 'utf8'),
    writeFile(versionsPath, versionsJson, 'utf8'),
  ]);

  return {
    version: targetVersion,
    minAppVersion: obsManifest.minAppVersion,
    id: obsManifest.id,
  };
}

export async function validateBratReleaseAssets(pluginBundleDir, expectedVersion) {
  const assetPaths = [];
  for (const name of REQUIRED_BRAT_ASSETS) {
    const fullPath = resolve(pluginBundleDir, name);
    const info = await stat(fullPath).catch(() => null);
    if (!info || !info.isFile() || info.size === 0) {
      throw new Error(`Missing or empty required BRAT release asset: ${fullPath}`);
    }
    assetPaths.push(fullPath);
  }

  const manifestRaw = await readFile(resolve(pluginBundleDir, 'manifest.json'), 'utf8');
  const manifest = JSON.parse(manifestRaw);
  if (manifest.id !== 'stream-and-stones') {
    throw new Error(`Unexpected manifest.id "${manifest.id}" (expected "stream-and-stones")`);
  }
  if (manifest.isDesktopOnly !== false) {
    throw new Error('BRAT mobile release requires manifest.isDesktopOnly === false');
  }
  if (expectedVersion && manifest.version !== expectedVersion) {
    throw new Error(
      `Bundle manifest.version "${manifest.version}" does not match expected "${expectedVersion}"`,
    );
  }
  return { manifest, assetPaths };
}

function parseArgs(argv) {
  const opts = {
    bump: 'patch',
    explicitVersion: null,
    noBump: false,
    dryRun: false,
    skipPush: false,
    notes: null,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--no-bump') {
      opts.noBump = true;
    } else if (arg === '--patch') {
      opts.bump = 'patch';
    } else if (arg === '--minor') {
      opts.bump = 'minor';
    } else if (arg === '--major') {
      opts.bump = 'major';
    } else if (arg === '--version' && argv[i + 1]) {
      opts.explicitVersion = argv[++i];
    } else if (arg === '--notes' && argv[i + 1]) {
      opts.notes = argv[++i];
    } else if (arg === '--dry-run') {
      opts.dryRun = true;
    } else if (arg === '--no-push') {
      opts.skipPush = true;
    } else if (arg === '--help' || arg === '-h') {
      process.stdout.write(
        [
          'Usage: node scripts/release-brat.mjs [options]',
          '',
          'Synchronizes version metadata, builds the Obsidian plugin bundle, validates BRAT',
          'assets (main.js, manifest.json, styles.css), tags, pushes, and publishes a GitHub',
          'Release ready for Obsidian BRAT on mobile phones and desktop.',
          '',
          'Options:',
          '  --patch              Bump patch version (default)',
          '  --minor              Bump minor version',
          '  --major              Bump major version',
          '  --version <X.Y.Z>    Set an explicit semver version',
          '  --no-bump            Keep current version in manifest.json',
          '  --notes <text>       Custom release notes',
          '  --dry-run            Build and validate BRAT assets without committing/pushing',
          '  --no-push            Update manifests and build without git push / gh release',
          '',
        ].join('\n'),
      );
      process.exit(0);
    }
  }
  return opts;
}

function runCmd(cmd, args, options = {}) {
  return execFileSync(cmd, args, {
    cwd: rootDir,
    encoding: 'utf8',
    stdio: options.inherit ? 'inherit' : ['ignore', 'pipe', 'pipe'],
  });
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const currentManifest = JSON.parse(
    await readFile(resolve(rootDir, 'obsidian', 'manifest.json'), 'utf8'),
  );
  const currentVersion = currentManifest.version;
  const targetVersion = opts.explicitVersion
    ? opts.explicitVersion
    : opts.noBump || opts.dryRun
      ? currentVersion
      : bumpSemver(currentVersion, opts.bump);

  if (!opts.dryRun) {
    await syncVersionManifests(rootDir, targetVersion);
  }

  runCmd(process.execPath, [resolve(rootDir, 'scripts', 'build-obsidian.mjs')], { inherit: true });

  const { manifest, assetPaths } = await validateBratReleaseAssets(distPluginDir, targetVersion);
  process.stdout.write(
    `Validated BRAT release bundle v${manifest.version} (${assetPaths.map((p) => p.split('/').pop()).join(', ')})\n`,
  );

  if (opts.dryRun || opts.skipPush) {
    process.stdout.write(
      opts.dryRun
        ? 'Dry run complete — skipped git commit, tag, push, and GitHub Release.\n'
        : `Manifests synced to v${targetVersion} and bundle validated (--no-push).\n`,
    );
    return;
  }

  // Commit synced manifest files if modified
  const dirtyFiles = runCmd('git', [
    'status',
    '--porcelain',
    'package.json',
    'manifest.json',
    'obsidian/manifest.json',
    'versions.json',
  ]).trim();

  if (dirtyFiles.length > 0) {
    runCmd('git', ['add', 'package.json', 'manifest.json', 'obsidian/manifest.json', 'versions.json']);
    runCmd('git', ['commit', '-m', `chore(release): bump BRAT plugin version to ${targetVersion}`], {
      inherit: true,
    });
  }

  // Create or update tag matching manifest.version (BRAT compares release tag with manifest.version)
  const existingTags = runCmd('git', ['tag', '-l', targetVersion]).trim();
  if (!existingTags) {
    runCmd('git', ['tag', '-a', targetVersion, '-m', `Stream & Stones ${targetVersion}`]);
  }

  const branch = runCmd('git', ['rev-parse', '--abbrev-ref', 'HEAD']).trim();
  runCmd('git', ['push', 'origin', branch], { inherit: true });
  runCmd('git', ['push', 'origin', targetVersion], { inherit: true });

  const releaseNotes =
    opts.notes ??
    `Stream & Stones v${targetVersion} — automated BRAT release with main.js, manifest.json, and styles.css.`;

  // Check if release already exists
  let releaseExists = false;
  try {
    runCmd('gh', ['release', 'view', targetVersion]);
    releaseExists = true;
  } catch {
    releaseExists = false;
  }

  if (releaseExists) {
    runCmd('gh', ['release', 'upload', targetVersion, '--clobber', ...assetPaths], {
      inherit: true,
    });
  } else {
    runCmd(
      'gh',
      [
        'release',
        'create',
        targetVersion,
        ...assetPaths,
        '--title',
        targetVersion,
        '--notes',
        releaseNotes,
      ],
      { inherit: true },
    );
  }

  process.stdout.write(`\nPublished BRAT GitHub Release: ${targetVersion}\n`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
