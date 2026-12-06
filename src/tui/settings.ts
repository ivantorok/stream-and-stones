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

type ReadJsonResult =
  | { readonly found: true; readonly value: unknown }
  | { readonly found: false };

async function tryReadJsonFile(filePath: string): Promise<ReadJsonResult> {
  try {
    const raw = await readFile(filePath, 'utf8');
    return { found: true, value: JSON.parse(raw) };
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
      return { found: false };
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
    const result = await tryReadJsonFile(resolved);
    if (!result.found) {
      throw new Error(`Settings file not found: ${resolved}`);
    }
    return {
      settings: sanitizeCoreSettings(result.value, DEFAULT_CORE_SETTINGS),
      sourcePath: resolved,
    };
  }

  if (options.workspaceDir) {
    const localPath = join(resolve(expandHomePath(options.workspaceDir)), TUI_SETTINGS_FILENAME);
    const localResult = await tryReadJsonFile(localPath);
    if (localResult.found) {
      return {
        settings: sanitizeCoreSettings(localResult.value, DEFAULT_CORE_SETTINGS),
        sourcePath: localPath,
      };
    }
  }

  for (const userPath of getDefaultUserSettingsPaths()) {
    const userResult = await tryReadJsonFile(userPath);
    if (userResult.found) {
      return {
        settings: sanitizeCoreSettings(userResult.value, DEFAULT_CORE_SETTINGS),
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
    quickAddScope: settings.quickAddScope,
    quickAddFolders: settings.quickAddFolders,
    quickAddExcludeFolders: settings.quickAddExcludeFolders,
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
