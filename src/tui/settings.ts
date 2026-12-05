import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import {
  DEFAULT_CORE_SETTINGS,
  extractKeybindingOverrides,
  sanitizeCoreSettings,
  type CoreSettings,
} from '../core/index.js';
import {
  expandHomePath,
  getDefaultUserSettingsPaths,
  type PlatformContext,
} from './platform.js';

export const TUI_SETTINGS_FILENAME = '.stream-and-stones-settings.json';

export function getDefaultUserSettingsPath(options?: PlatformContext): string {
  return getDefaultUserSettingsPaths(options)[0]!;
}

async function tryReadJsonFile(filePath: string): Promise<unknown | null> {
  try {
    const raw = await readFile(filePath, 'utf8');
    return JSON.parse(raw);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
      return null;
    }
    throw err;
  }
}

export interface LoadTuiSettingsResult {
  readonly settings: CoreSettings;
  readonly sourcePath: string | null;
}

/**
 * Loads TUI settings with precedence:
 * 1. Explicit `--config <path>` (if provided)
 * 2. Workspace-local `.stream-and-stones-settings.json` (if present in `workspaceDir`)
 * 3. User-level config (`$XDG_CONFIG_HOME`, `%APPDATA%` on Windows, or `~/.config` / macOS fallback)
 * 4. Built-in `DEFAULT_CORE_SETTINGS`
 */
export async function loadTuiSettings(options: {
  readonly configPath?: string;
  readonly workspaceDir?: string;
} = {}): Promise<LoadTuiSettingsResult> {
  if (options.configPath) {
    const resolved = resolve(expandHomePath(options.configPath));
    const raw = await tryReadJsonFile(resolved);
    if (raw === null) {
      throw new Error(`Settings file not found: ${resolved}`);
    }
    return {
      settings: sanitizeCoreSettings(raw, DEFAULT_CORE_SETTINGS),
      sourcePath: resolved,
    };
  }

  if (options.workspaceDir) {
    const localPath = join(resolve(expandHomePath(options.workspaceDir)), TUI_SETTINGS_FILENAME);
    const localRaw = await tryReadJsonFile(localPath);
    if (localRaw !== null) {
      return {
        settings: sanitizeCoreSettings(localRaw, DEFAULT_CORE_SETTINGS),
        sourcePath: localPath,
      };
    }
  }

  for (const userPath of getDefaultUserSettingsPaths()) {
    const userRaw = await tryReadJsonFile(userPath);
    if (userRaw !== null) {
      return {
        settings: sanitizeCoreSettings(userRaw, DEFAULT_CORE_SETTINGS),
        sourcePath: userPath,
      };
    }
  }

  return {
    settings: sanitizeCoreSettings(null, DEFAULT_CORE_SETTINGS),
    sourcePath: null,
  };
}

/**
 * Writes a readable TUI settings JSON file (including full defaults or compact keybinding overrides).
 */
export async function saveTuiSettings(
  filePath: string,
  settings: CoreSettings = DEFAULT_CORE_SETTINGS,
  options: { readonly includeAllKeybindings?: boolean } = {},
): Promise<string> {
  const resolved = resolve(expandHomePath(filePath));
  await mkdir(dirname(resolved), { recursive: true });
  const payload = {
    homeFolder: settings.homeFolder,
    exportFolder: settings.exportFolder,
    locale: settings.locale,
    timeZone: settings.timeZone,
    tickIntervalMs: settings.tickIntervalMs,
    defaultDurationMinutes: settings.defaultDurationMinutes,
    recordAgendaHistory: settings.recordAgendaHistory,
    keybindings: options.includeAllKeybindings
      ? settings.keybindings
      : extractKeybindingOverrides(settings.keybindings),
    mouse: settings.mouse,
    mobile: settings.mobile,
  };
  await writeFile(resolved, JSON.stringify(payload, null, 2) + '\n', 'utf8');
  return resolved;
}
