import { homedir } from 'node:os';
import { posix as posixPath, win32 as win32Path } from 'node:path';
import { AGENDA_HISTORY_FILENAME, LEGACY_WORKSPACE_META_FILENAME } from '../core/index.js';

export interface PlatformContext {
  readonly platform?: NodeJS.Platform;
  readonly env?: NodeJS.ProcessEnv;
  readonly homeDir?: string;
}

export interface ExternalEditorInvocation {
  readonly command: string;
  readonly args: readonly string[];
  readonly displayCommand: string;
  readonly viaCmdShell: boolean;
  readonly windowsFallback?: {
    readonly command: string;
    readonly args: readonly string[];
  };
}

function getPathModule(platform: NodeJS.Platform): typeof posixPath | typeof win32Path {
  return platform === 'win32' ? win32Path : posixPath;
}

/**
 * Returns true if `rawPath` starts with a Windows drive designator (`C:\`, `C:/`, or `C:`).
 */
export function isWindowsDrivePath(rawPath: string): boolean {
  return /^[a-zA-Z]:/.test(rawPath);
}

/**
 * Returns true if `rawPath` is absolute on either POSIX (`/foo`) or Windows (`C:\foo`, `C:/foo`, `\\server\share`).
 */
export function isCrossPlatformAbsolutePath(rawPath: string): boolean {
  return (
    rawPath.startsWith('/') ||
    rawPath.startsWith('\\\\') ||
    /^[a-zA-Z]:[\\/]/.test(rawPath)
  );
}

/**
 * Expands leading `~`, `~/`, or `~\` to the user's home directory without corrupting
 * filenames that merely start with a tilde (such as `~backup.md`).
 */
export function expandHomePath(
  rawPath: string,
  options: { readonly homeDir?: string; readonly platform?: NodeJS.Platform } = {},
): string {
  const platform = options.platform ?? process.platform;
  const home = options.homeDir ?? homedir();
  const pathApi = getPathModule(platform);

  if (rawPath === '~') {
    return home;
  }
  if (rawPath.startsWith('~/') || rawPath.startsWith('~\\')) {
    return pathApi.join(home, rawPath.slice(2));
  }
  return rawPath;
}

/**
 * Returns the ordered candidate user-level settings paths for the active OS:
 * - Explicit `$XDG_CONFIG_HOME` (honored first on all platforms when set)
 * - Windows (`win32`): `%APPDATA%\stream-and-stones\settings.json`, falling back to
 *   `%USERPROFILE%\AppData\Roaming\...` and `~/.config/stream-and-stones/settings.json`
 * - macOS (`darwin`): `~/.config/stream-and-stones/settings.json`, falling back to
 *   `~/Library/Application Support/stream-and-stones/settings.json`
 * - Linux / POSIX: `~/.config/stream-and-stones/settings.json`
 */
export function getDefaultUserSettingsPaths(options: PlatformContext = {}): readonly string[] {
  const platform = options.platform ?? process.platform;
  const env = options.env ?? process.env;
  const home = options.homeDir ?? homedir();
  const pathApi = getPathModule(platform);

  const xdgConfig = env.XDG_CONFIG_HOME?.trim();
  if (xdgConfig && xdgConfig.length > 0) {
    return [pathApi.join(xdgConfig, 'stream-and-stones', 'settings.json')];
  }

  const dotConfigPath = pathApi.join(home, '.config', 'stream-and-stones', 'settings.json');

  if (platform === 'win32') {
    const appData = env.APPDATA?.trim();
    const roamingBase =
      appData && appData.length > 0 ? appData : win32Path.join(home, 'AppData', 'Roaming');
    const primary = win32Path.join(roamingBase, 'stream-and-stones', 'settings.json');
    return primary.toLowerCase() === dotConfigPath.toLowerCase()
      ? [primary]
      : [primary, dotConfigPath];
  }

  if (platform === 'darwin') {
    const macAppSupport = posixPath.join(
      home,
      'Library',
      'Application Support',
      'stream-and-stones',
      'settings.json',
    );
    return [dotConfigPath, macAppSupport];
  }

  return [dotConfigPath];
}

/**
 * Tokenizes an editor command string (`$VISUAL` / `$EDITOR`) respecting single/double quotes
 * and OS-appropriate backslash rules:
 * - POSIX (`linux`, `darwin`): backslash escapes outside single quotes (`My\ Editor`).
 * - Windows (`win32`): preserves literal path backslashes (`C:\Program Files\...\code.cmd`)
 *   and unescapes `\"` / `\\"` matching Windows argv conventions.
 */
export function parseEditorCommand(
  command: string,
  platform: NodeJS.Platform = process.platform,
): string[] {
  const tokens: string[] = [];
  let current = '';
  let inSingle = false;
  let inDouble = false;
  let hasToken = false;

  const isWin = platform === 'win32';

  for (let i = 0; i < command.length; i++) {
    const ch = command[i]!;

    if (inSingle) {
      if (ch === "'") {
        inSingle = false;
      } else {
        current += ch;
      }
      continue;
    }

    if (inDouble) {
      if (ch === '"') {
        inDouble = false;
        continue;
      }
      if (ch === '\\') {
        const next = command[i + 1];
        if (next === '"') {
          current += '"';
          i++;
          continue;
        }
        if (!isWin && (next === '\\' || next === '$' || next === '`')) {
          current += next;
          i++;
          continue;
        }
        if (isWin && next === '\\') {
          // On Windows, consecutive backslashes only escape if immediately followed by a quote.
          let slashCount = 1;
          while (command[i + slashCount] === '\\') {
            slashCount++;
          }
          if (command[i + slashCount] === '"') {
            current += '\\'.repeat(Math.floor(slashCount / 2));
            if (slashCount % 2 === 1) {
              current += '"';
              i += slashCount;
            } else {
              i += slashCount - 1;
            }
            continue;
          }
        }
      }
      current += ch;
      continue;
    }

    if (/\s/.test(ch)) {
      if (hasToken) {
        tokens.push(current);
        current = '';
        hasToken = false;
      }
      continue;
    }

    hasToken = true;
    if (ch === '"') {
      inDouble = true;
      continue;
    }
    if (ch === "'") {
      inSingle = true;
      continue;
    }
    if (!isWin && ch === '\\' && i + 1 < command.length) {
      current += command[++i]!;
      continue;
    }
    current += ch;
  }

  if (hasToken) {
    tokens.push(current);
  }
  return tokens;
}

/**
 * Quotes a single command/argument safely for Windows `cmd.exe /d /s /c "..."`.
 */
export function quoteWindowsCmdArg(rawArg: string): string {
  const sanitized = rawArg.replace(/[\r\n\0]/g, '');
  if (sanitized.length === 0) {
    return '""';
  }
  if (!/[\s"&|<>^()%!]/.test(sanitized)) {
    return sanitized;
  }
  // Double trailing backslashes before the closing quote so Windows argv parsing preserves them.
  const escaped = sanitized
    .replace(/(\\*)"/g, '$1$1\\"')
    .replace(/(\\+)$/, '$1$1');
  return `"${escaped}"`;
}

function buildWindowsCmdInvocation(
  bin: string,
  args: readonly string[],
  env: NodeJS.ProcessEnv,
): { readonly command: string; readonly args: readonly string[] } {
  const comspec = env.ComSpec?.trim() || env.COMSPEC?.trim() || 'cmd.exe';
  const cmdLine = [bin, ...args].map(quoteWindowsCmdArg).join(' ');
  return {
    command: comspec,
    args: ['/d', '/s', '/c', `"${cmdLine}"`],
  };
}

/**
 * Resolves the external editor command, arguments, and Windows `.cmd`/`.bat` fallback
 * from `$VISUAL` / `$EDITOR` (defaulting to `notepad` on Windows and `vi` on Linux/macOS).
 */
export function resolveExternalEditorInvocation(
  filePath: string,
  options: { readonly env?: NodeJS.ProcessEnv; readonly platform?: NodeJS.Platform } = {},
): ExternalEditorInvocation {
  const platform = options.platform ?? process.platform;
  const env = options.env ?? process.env;
  const defaultEditor = platform === 'win32' ? 'notepad' : 'vi';
  const rawCmd = (env.VISUAL?.trim() || env.EDITOR?.trim() || defaultEditor).trim();
  const parsed = parseEditorCommand(rawCmd, platform);
  const hasParsedBin = Boolean(parsed[0] && parsed[0].trim().length > 0);
  const bin = hasParsedBin ? parsed[0]! : defaultEditor;
  const editorArgs = hasParsedBin ? [...parsed.slice(1), filePath] : [filePath];

  if (platform === 'win32') {
    const isBatchWrapper = /\.(?:cmd|bat)$/i.test(bin);
    if (isBatchWrapper) {
      const cmdExec = buildWindowsCmdInvocation(bin, editorArgs, env);
      return {
        command: cmdExec.command,
        args: cmdExec.args,
        displayCommand: bin,
        viaCmdShell: true,
      };
    }

    const hasExplicitExecutableExt = /\.(?:exe|com)$/i.test(bin);
    return {
      command: bin,
      args: editorArgs,
      displayCommand: bin,
      viaCmdShell: false,
      ...(!hasExplicitExecutableExt
        ? { windowsFallback: buildWindowsCmdInvocation(bin, editorArgs, env) }
        : {}),
    };
  }

  return {
    command: bin,
    args: editorArgs,
    displayCommand: bin,
    viaCmdShell: false,
  };
}

/**
 * Formats a compact, cross-platform directory breadcrumb label for the TUI Load-File overlay.
 * Handles Windows drive roots (`C:\`), cross-drive paths (`D:\notes`), and case-insensitive
 * home directory prefixes (`C:\Users\Ivan\notes` → `~/notes`).
 */
export function formatCrossPlatformDirLabel(
  dirPath: string,
  workspaceDir: string,
  options: { readonly platform?: NodeJS.Platform; readonly homeDir?: string } = {},
): string {
  const platform = options.platform ?? process.platform;
  const home = options.homeDir ?? homedir();
  const pathApi = getPathModule(platform);
  const isWin = platform === 'win32';

  const resolvedDir = pathApi.resolve(dirPath);
  const resolvedWs = pathApi.resolve(workspaceDir);

  if (isWin ? resolvedDir.toLowerCase() === resolvedWs.toLowerCase() : resolvedDir === resolvedWs) {
    return '.';
  }

  const relRaw = pathApi.relative(resolvedWs, resolvedDir);
  const rel = relRaw.replace(/\\/g, '/');
  const isCrossDriveRel = isWin && isCrossPlatformAbsolutePath(relRaw);
  if (!isCrossDriveRel && rel.length > 0 && !rel.startsWith('../../..') && rel.length <= 40) {
    return rel;
  }

  const normalizedDir = resolvedDir.replace(/\\/g, '/');
  const normalizedHome = pathApi.resolve(home).replace(/\\/g, '/');
  if (isWin ? normalizedDir.toLowerCase() === normalizedHome.toLowerCase() : normalizedDir === normalizedHome) {
    return '~';
  }
  const normalizedHomePrefix = normalizedHome.endsWith('/') ? normalizedHome : `${normalizedHome}/`;
  const matchesHomePrefix = isWin
    ? normalizedDir.toLowerCase().startsWith(normalizedHomePrefix.toLowerCase())
    : normalizedDir.startsWith(normalizedHomePrefix);
  if (matchesHomePrefix) {
    return `~/${normalizedDir.slice(normalizedHomePrefix.length)}`;
  }

  return normalizedDir;
}

/**
 * Normalizes filenames emitted by Node's `fs.watch` across Linux (`inotify`), macOS (`FSEvents`
 * NFD/null quirks), and Windows (`ReadDirectoryChangesW` backslash separators).
 * Returns `null` when the OS did not supply a filename (requiring a full reload).
 */
export function normalizeWatchFilename(
  filename: string | Buffer | null | undefined,
): string | null {
  if (filename === null || filename === undefined) {
    return null;
  }
  const raw = typeof filename === 'string' ? filename : filename.toString('utf8');
  if (raw.length === 0) {
    return null;
  }
  const normalized = raw.normalize('NFC').replace(/\\/g, '/').replace(/^(?:\.\/)+/, '');
  return normalized.length > 0 ? normalized : null;
}

/**
 * Returns true if a normalized `fs.watch` filename should be ignored (atomic temp files,
 * nested paths, audit history log, or non-Markdown files other than legacy workspace metadata).
 */
export function shouldIgnoreWatchFilename(normalizedName: string): boolean {
  if (normalizedName.startsWith('.tmp-')) {
    return true;
  }
  if (normalizedName.includes('/')) {
    return true;
  }
  const lower = normalizedName.toLowerCase();
  if (lower === AGENDA_HISTORY_FILENAME) {
    return true;
  }
  return !lower.endsWith('.md') && lower !== LEGACY_WORKSPACE_META_FILENAME;
}

/**
 * Returns the OS-appropriate process termination signals for graceful TUI shutdown.
 * Includes `SIGBREAK` on Windows (Ctrl+Break) alongside `SIGINT`, `SIGHUP`, and `SIGTERM`.
 */
export function getProcessShutdownSignals(
  platform: NodeJS.Platform = process.platform,
): readonly NodeJS.Signals[] {
  if (platform === 'win32') {
    return ['SIGINT', 'SIGBREAK', 'SIGHUP', 'SIGTERM'];
  }
  return ['SIGINT', 'SIGTERM', 'SIGHUP'];
}
