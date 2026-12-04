import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import readline from 'node:readline';
import { PassThrough } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FsTaskRepository, PersistentEngine } from '../../src/adapters/index.js';
import {
  DEFAULT_CORE_SETTINGS,
  DEFAULT_KEYBINDINGS,
  splitPathPrefixQuery,
} from '../../src/core/index.js';
import {
  canonicalizeTuiKeyEvent,
  expandHomePath,
  formatCrossPlatformDirLabel,
  getDefaultUserSettingsPath,
  getDefaultUserSettingsPaths,
  getProcessShutdownSignals,
  isCrossPlatformAbsolutePath,
  isWindowsDrivePath,
  normalizeTuiKeyEvent,
  normalizeWatchFilename,
  parseEditorCommand,
  quoteWindowsCmdArg,
  resolveExternalEditorInvocation,
  shouldIgnoreWatchFilename,
  TuiController,
  type KeyEvent,
} from '../../src/tui/index.js';

function captureReadlineEvents(rawSequence: string): KeyEvent[] {
  const stream = new PassThrough();
  const events: KeyEvent[] = [];
  readline.emitKeypressEvents(stream);
  stream.on('keypress', (str: string, key: readline.Key) => {
    events.push({
      name: key?.name,
      sequence: key?.sequence ?? str,
      ctrl: key?.ctrl,
      shift: key?.shift,
      meta: key?.meta,
    });
  });
  stream.write(rawSequence);
  stream.end();
  return events;
}

describe('TUI Cross-Platform Support (Linux, macOS, Windows)', () => {
  describe('Terminal raw-mode key sequences (Alt/Option, Ctrl+Backspace, Shift+Tab, F1-F12, Home/End/Delete)', () => {
    it('normalizes Shift+Tab across xterm/macOS/Windows Terminal (\\x1b[Z) and CSI u (\\x1b[9;2u)', () => {
      const legacyEvents = captureReadlineEvents('\x1b[Z');
      expect(legacyEvents).toHaveLength(1);
      expect(normalizeTuiKeyEvent(legacyEvents[0]!)).toEqual({ key: 'Tab', shift: true });

      const csiUEvents = captureReadlineEvents('\x1b[9;2u');
      expect(csiUEvents).toHaveLength(1);
      expect(normalizeTuiKeyEvent(csiUEvents[0]!)).toEqual({
        key: 'Tab',
        ctrl: false,
        alt: false,
        meta: false,
        shift: true,
      });
    });

    it('decodes Ctrl+Backspace and Alt/Option+Backspace across Linux, macOS, Windows Terminal, and CSI u', () => {
      // Unix/macOS Option+Backspace (\x1b\x7f) and Windows Terminal Alt+Backspace (\x1b\x08)
      for (const seq of ['\x1b\x7f', '\x1b\x08', '\x1b[127;3u', '\x1b[8;3u']) {
        const [ev] = captureReadlineEvents(seq);
        const canonical = canonicalizeTuiKeyEvent(ev!);
        expect(canonical.name, `seq ${JSON.stringify(seq)}`).toBe('backspace');
        expect(canonical.meta, `seq ${JSON.stringify(seq)}`).toBe(true);
        expect(normalizeTuiKeyEvent(ev!)).toEqual({
          key: 'Backspace',
          ctrl: false,
          alt: true,
          meta: false,
          shift: false,
        });
      }

      // CSI u Ctrl+Backspace (\x1b[127;5u and \x1b[8;5u)
      for (const seq of ['\x1b[127;5u', '\x1b[8;5u']) {
        const [ev] = captureReadlineEvents(seq);
        const canonical = canonicalizeTuiKeyEvent(ev!);
        expect(canonical.name, `seq ${JSON.stringify(seq)}`).toBe('backspace');
        expect(canonical.ctrl, `seq ${JSON.stringify(seq)}`).toBe(true);
        expect(normalizeTuiKeyEvent(ev!)).toEqual({
          key: 'Backspace',
          ctrl: true,
          alt: false,
          meta: false,
          shift: false,
        });
      }

      // Plain Backspace (\x7f Unix/WT and \x08 Windows conhost/cmd.exe) stay plain Backspace
      for (const seq of ['\x7f', '\x08']) {
        const [ev] = captureReadlineEvents(seq);
        expect(normalizeTuiKeyEvent(ev!)).toEqual({
          key: 'Backspace',
          ctrl: false,
          alt: false,
          meta: false,
          shift: false,
        });
      }
    });

    it('decodes macOS Terminal.app / tmux double-ESC Option+Arrow & Option+Delete sequences', () => {
      const [optLeft] = captureReadlineEvents('\x1b\x1b[D');
      expect(normalizeTuiKeyEvent(optLeft!)).toEqual({
        key: 'ArrowLeft',
        ctrl: false,
        alt: true,
        meta: false,
        shift: false,
      });

      const [optRight] = captureReadlineEvents('\x1b\x1b[C');
      expect(normalizeTuiKeyEvent(optRight!)).toEqual({
        key: 'ArrowRight',
        ctrl: false,
        alt: true,
        meta: false,
        shift: false,
      });

      const optDel = canonicalizeTuiKeyEvent({ sequence: '\x1b\x1b[3~', name: 'delete' });
      expect(optDel.name).toBe('delete');
      expect(optDel.meta).toBe(true);

      // macOS Option+Left/Right mod=9 and mod=3
      const [mod9Left] = captureReadlineEvents('\x1b[1;9D');
      expect(normalizeTuiKeyEvent(mod9Left!)).toEqual({
        key: 'ArrowLeft',
        ctrl: false,
        alt: true,
        meta: false,
        shift: false,
      });
    });

    it('decodes Home, End, Delete, and F1-F12 variants across Linux, macOS, and Windows terminals', () => {
      const homeVariants = ['\x1b[H', '\x1bOH', '\x1b[1~', '\x1b[7~'];
      for (const seq of homeVariants) {
        const [ev] = captureReadlineEvents(seq);
        expect(normalizeTuiKeyEvent(ev!).key, `Home ${JSON.stringify(seq)}`).toBe('Home');
      }

      const endVariants = ['\x1b[F', '\x1bOF', '\x1b[4~', '\x1b[8~'];
      for (const seq of endVariants) {
        const [ev] = captureReadlineEvents(seq);
        expect(normalizeTuiKeyEvent(ev!).key, `End ${JSON.stringify(seq)}`).toBe('End');
      }

      const [del] = captureReadlineEvents('\x1b[3~');
      expect(normalizeTuiKeyEvent(del!).key).toBe('Delete');
      const [ctrlDel] = captureReadlineEvents('\x1b[3;5~');
      expect(normalizeTuiKeyEvent(ctrlDel!)).toEqual({
        key: 'Delete',
        ctrl: true,
        alt: false,
        meta: false,
        shift: false,
      });
      const [altDel] = captureReadlineEvents('\x1b[3;3~');
      expect(normalizeTuiKeyEvent(altDel!)).toEqual({
        key: 'Delete',
        ctrl: false,
        alt: true,
        meta: false,
        shift: false,
      });

      // F1-F12 across xterm SS3, Linux console, VT/rxvt, and Windows/VT
      const fKeyCases: Array<[string, string]> = [
        ['\x1bOP', 'F1'],
        ['\x1bOQ', 'F2'],
        ['\x1bOR', 'F3'],
        ['\x1bOS', 'F4'],
        ['\x1b[[A', 'F1'],
        ['\x1b[[E', 'F5'],
        ['\x1b[P', 'F1'],
        ['\x1b[S', 'F4'],
        ['\x1b[11~', 'F1'],
        ['\x1b[15~', 'F5'],
        ['\x1b[17~', 'F6'],
        ['\x1b[18~', 'F7'],
        ['\x1b[19~', 'F8'],
        ['\x1b[20~', 'F9'],
        ['\x1b[21~', 'F10'],
        ['\x1b[23~', 'F11'],
        ['\x1b[24~', 'F12'],
      ];
      for (const [seq, expectedKey] of fKeyCases) {
        const [ev] = captureReadlineEvents(seq);
        expect(normalizeTuiKeyEvent(ev!).key, `F-key ${JSON.stringify(seq)}`).toBe(expectedKey);
      }

      // Modified F-keys
      expect(normalizeTuiKeyEvent({ sequence: '\x1b[1;3P' })).toEqual({
        key: 'F1',
        ctrl: false,
        alt: true,
        meta: false,
        shift: false,
      });
      expect(normalizeTuiKeyEvent({ sequence: '\x1b[24;2~' })).toEqual({
        key: 'F12',
        ctrl: false,
        alt: false,
        meta: false,
        shift: true,
      });
    });

    it('decodes CSI u Alt+1/2/3, Enter, Escape, Space, and ignores CSI u key-release events', () => {
      expect(normalizeTuiKeyEvent({ sequence: '\x1b[49;3u', name: 'undefined' })).toEqual({
        key: '1',
        ctrl: false,
        alt: true,
        meta: false,
        shift: false,
      });
      expect(normalizeTuiKeyEvent({ sequence: '\x1b[13u', name: 'undefined' }).key).toBe('Enter');
      expect(normalizeTuiKeyEvent({ sequence: '\x1b[27u', name: 'undefined' }).key).toBe('Escape');
      expect(normalizeTuiKeyEvent({ sequence: '\x1b[32u', name: 'undefined' }).key).toBe('Space');

      // CSI u release event (:3) produces an empty no-op event
      const release = canonicalizeTuiKeyEvent({ sequence: '\x1b[13;1:3u', name: 'undefined' });
      expect(release.name).toBeUndefined();
      expect(release.sequence).toBeUndefined();
    });

    describe('End-to-end TuiController handling of cross-platform raw sequences', () => {
      let tempDir: string;

      beforeEach(async () => {
        tempDir = await mkdtemp(join(tmpdir(), 'sns-xplat-keys-'));
      });

      afterEach(async () => {
        await rm(tempDir, { recursive: true, force: true });
      });

      it('executes word editing, Home/End/Delete, Shift+Tab, Alt+1/2/3, and F-key bindings through TuiController', async () => {
        const repo = new FsTaskRepository(tempDir);
        const { engine } = await PersistentEngine.open(repo);
        const controller = new TuiController(engine, tempDir, () => new Date(2026, 11, 4, 10, 0), {
          settings: {
            ...DEFAULT_CORE_SETTINGS,
            keybindings: {
              ...DEFAULT_KEYBINDINGS,
              'overlay.help': ['?', 'F1'],
            },
          },
        });

        // Type in Brain Dump, test CSI u Ctrl+Backspace (\x1b[127;5u), double-ESC Option+Left (\x1b\x1b[D),
        // rxvt Home (\x1b[1~), Delete (\x1b[3~), and End (\x1b[4~)
        for (const ch of 'alpha beta gamma') {
          await controller.handleKey({ sequence: ch });
        }
        // CSI u Ctrl+Backspace deletes " gamma"
        const [ctrlBksp] = captureReadlineEvents('\x1b[127;5u');
        await controller.handleKey(ctrlBksp!);
        expect(controller.ui.dumpBuffer).toBe('alpha beta');

        // Windows Terminal Alt+Backspace (\x1b\x08) deletes " beta"
        const [altBksp] = captureReadlineEvents('\x1b\x08');
        await controller.handleKey(altBksp!);
        expect(controller.ui.dumpBuffer).toBe('alpha');

        // Windows conhost plain Backspace (\x08) deletes only a single character ('a')
        const [plainBs] = captureReadlineEvents('\x08');
        await controller.handleKey(plainBs!);
        expect(controller.ui.dumpBuffer).toBe('alph');

        // Type more, jump left by word via macOS Terminal.app double-ESC Option+Left (\x1b\x1b[D)
        for (const ch of 'a omega') {
          await controller.handleKey({ sequence: ch });
        }
        const [optLeft] = captureReadlineEvents('\x1b\x1b[D');
        await controller.handleKey(optLeft!);
        // Forward-delete "omega" with Alt+Delete (\x1b[3;3~)
        const [altDel] = captureReadlineEvents('\x1b[3;3~');
        await controller.handleKey(altDel!);
        expect(controller.ui.dumpBuffer).toBe('alpha ');

        // Jump to Home (\x1b[1~), Delete first char ('a'), jump to End (\x1b[4~)
        const [homeEv] = captureReadlineEvents('\x1b[1~');
        await controller.handleKey(homeEv!);
        const [delEv] = captureReadlineEvents('\x1b[3~');
        await controller.handleKey(delEv!);
        expect(controller.ui.dumpBuffer).toBe('lpha ');
        const [endEv] = captureReadlineEvents('\x1b[4~');
        await controller.handleKey(endEv!);
        expect(controller.ui.dumpBuffer.length).toBe(controller.ui.dumpCursor);

        // CSI u Alt+3 (\x1b[51;3u) jumps straight to Agenda even while typing in Brain Dump
        const [alt3] = captureReadlineEvents('\x1b[51;3u');
        await controller.handleKey(alt3!);
        expect(engine.state.phase).toBe('agenda');

        // CSI u Shift+Tab (\x1b[9;2u) cycles backwards from Agenda -> Triage
        const [shiftTab] = captureReadlineEvents('\x1b[9;2u');
        await controller.handleKey(shiftTab!);
        expect(engine.state.phase).toBe('triage');

        // Custom F1 binding works with xterm SS3 (\x1bOP) and VT (\x1b[11~)
        const [f1] = captureReadlineEvents('\x1bOP');
        await controller.handleKey(f1!);
        expect(controller.ui.showHelp).toBe(true);
        const [csiEsc] = captureReadlineEvents('\x1b[27u');
        await controller.handleKey(csiEsc!);
        expect(controller.ui.showHelp).toBe(false);
      });
    });
  });

  describe('External editor launching (Linux, macOS, Windows, quoted paths with spaces)', () => {
    it('parses POSIX editor commands with quotes and backslash-escaped spaces', () => {
      expect(
        parseEditorCommand(
          '"/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code" --wait',
          'darwin',
        ),
      ).toEqual([
        '/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code',
        '--wait',
      ]);

      expect(parseEditorCommand("/opt/My\\ Editor/bin/edit -u '/my config/init.vim'", 'linux')).toEqual([
        '/opt/My Editor/bin/edit',
        '-u',
        '/my config/init.vim',
      ]);

      expect(parseEditorCommand('open -W -t', 'darwin')).toEqual(['open', '-W', '-t']);
    });

    it('parses Windows editor commands preserving backslashes inside quoted paths with spaces', () => {
      expect(
        parseEditorCommand(
          '"C:\\Program Files\\Microsoft VS Code\\bin\\code.cmd" --wait --reuse-window',
          'win32',
        ),
      ).toEqual([
        'C:\\Program Files\\Microsoft VS Code\\bin\\code.cmd',
        '--wait',
        '--reuse-window',
      ]);

      expect(
        parseEditorCommand(
          '"C:\\Program Files\\Notepad++\\notepad++.exe" -multiInst -nosession',
          'win32',
        ),
      ).toEqual([
        'C:\\Program Files\\Notepad++\\notepad++.exe',
        '-multiInst',
        '-nosession',
      ]);
    });

    it('uses platform-appropriate defaults (vi on Unix, notepad on Windows) and prioritizes VISUAL over EDITOR', () => {
      const linuxDefault = resolveExternalEditorInvocation('/tmp/My Tasks/task 1.md', {
        platform: 'linux',
        env: {},
      });
      expect(linuxDefault.command).toBe('vi');
      expect(linuxDefault.args).toEqual(['/tmp/My Tasks/task 1.md']);
      expect(linuxDefault.viaCmdShell).toBe(false);
      expect(linuxDefault.windowsFallback).toBeUndefined();

      const macVisual = resolveExternalEditorInvocation('/Users/ivan/My Vault/task.md', {
        platform: 'darwin',
        env: { VISUAL: 'nvim -u NONE', EDITOR: 'nano' },
      });
      expect(macVisual.command).toBe('nvim');
      expect(macVisual.args).toEqual(['-u', 'NONE', '/Users/ivan/My Vault/task.md']);

      const winDefault = resolveExternalEditorInvocation('C:\\Users\\Ivan\\My Tasks\\task 1.md', {
        platform: 'win32',
        env: {},
      });
      expect(winDefault.command).toBe('notepad');
      expect(winDefault.args).toEqual(['C:\\Users\\Ivan\\My Tasks\\task 1.md']);
      expect(winDefault.viaCmdShell).toBe(false);
      expect(winDefault.windowsFallback?.command).toBe('cmd.exe');
    });

    it('routes Windows .cmd/.bat editor wrappers through ComSpec safely and spawns .exe directly', () => {
      const vsCodeWin = resolveExternalEditorInvocation('C:\\Users\\Ivan\\My Vault\\Plan & Tasks.md', {
        platform: 'win32',
        env: {
          VISUAL: '"C:\\Program Files\\Microsoft VS Code\\bin\\code.cmd" --wait',
          ComSpec: 'C:\\Windows\\System32\\cmd.exe',
        },
      });
      expect(vsCodeWin.viaCmdShell).toBe(true);
      expect(vsCodeWin.displayCommand).toBe('C:\\Program Files\\Microsoft VS Code\\bin\\code.cmd');
      expect(vsCodeWin.command).toBe('C:\\Windows\\System32\\cmd.exe');
      expect(vsCodeWin.args.slice(0, 3)).toEqual(['/d', '/s', '/c']);
      expect(vsCodeWin.args[3]).toBe(
        '""C:\\Program Files\\Microsoft VS Code\\bin\\code.cmd" --wait "C:\\Users\\Ivan\\My Vault\\Plan & Tasks.md""',
      );

      // Direct .exe binary on Windows needs no cmd.exe shell or fallback
      const notepadPlus = resolveExternalEditorInvocation('C:\\Users\\Ivan\\task.md', {
        platform: 'win32',
        env: {
          EDITOR: '"C:\\Program Files\\Notepad++\\notepad++.exe" -multiInst',
        },
      });
      expect(notepadPlus.viaCmdShell).toBe(false);
      expect(notepadPlus.command).toBe('C:\\Program Files\\Notepad++\\notepad++.exe');
      expect(notepadPlus.args).toEqual(['-multiInst', 'C:\\Users\\Ivan\\task.md']);
      expect(notepadPlus.windowsFallback).toBeUndefined();

      // Bare command name like "code --wait" tries direct spawn first and offers cmd.exe fallback for code.cmd
      const bareCode = resolveExternalEditorInvocation('C:\\Users\\Ivan\\My Tasks\\a.md', {
        platform: 'win32',
        env: { EDITOR: 'code --wait' },
      });
      expect(bareCode.viaCmdShell).toBe(false);
      expect(bareCode.command).toBe('code');
      expect(bareCode.args).toEqual(['--wait', 'C:\\Users\\Ivan\\My Tasks\\a.md']);
      expect(bareCode.windowsFallback).toEqual({
        command: 'cmd.exe',
        args: ['/d', '/s', '/c', '"code --wait "C:\\Users\\Ivan\\My Tasks\\a.md""'],
      });
    });

    it('quotes Windows cmd arguments safely for spaces, quotes, trailing backslashes, and empty strings', () => {
      expect(quoteWindowsCmdArg('plain')).toBe('plain');
      expect(quoteWindowsCmdArg('')).toBe('""');
      expect(quoteWindowsCmdArg('C:\\Program Files\\App\\')).toBe('"C:\\Program Files\\App\\\\"');
      expect(quoteWindowsCmdArg('a & b')).toBe('"a & b"');
      expect(quoteWindowsCmdArg('say "hi"')).toBe('"say \\"hi\\""');
    });
  });

  describe('Home-folder config paths (%APPDATA% / ~/.config / macOS), path separators, drive roots, and fs.watch', () => {
    it('resolves user settings paths appropriately on Linux, macOS, and Windows', () => {
      // Linux: ~/.config by default, XDG_CONFIG_HOME when set
      expect(
        getDefaultUserSettingsPaths({ platform: 'linux', env: {}, homeDir: '/home/ivan' }),
      ).toEqual(['/home/ivan/.config/stream-and-stones/settings.json']);

      expect(
        getDefaultUserSettingsPath({
          platform: 'linux',
          env: { XDG_CONFIG_HOME: '/home/ivan/.xdg' },
          homeDir: '/home/ivan',
        }),
      ).toBe('/home/ivan/.xdg/stream-and-stones/settings.json');

      // macOS: ~/.config primary + ~/Library/Application Support fallback
      expect(
        getDefaultUserSettingsPaths({ platform: 'darwin', env: {}, homeDir: '/Users/ivan' }),
      ).toEqual([
        '/Users/ivan/.config/stream-and-stones/settings.json',
        '/Users/ivan/Library/Application Support/stream-and-stones/settings.json',
      ]);

      // Windows: %APPDATA% primary + ~/.config fallback
      expect(
        getDefaultUserSettingsPaths({
          platform: 'win32',
          env: { APPDATA: 'C:\\Users\\Ivan\\AppData\\Roaming' },
          homeDir: 'C:\\Users\\Ivan',
        }),
      ).toEqual([
        'C:\\Users\\Ivan\\AppData\\Roaming\\stream-and-stones\\settings.json',
        'C:\\Users\\Ivan\\.config\\stream-and-stones\\settings.json',
      ]);

      // Windows without APPDATA falls back to <home>\AppData\Roaming
      expect(
        getDefaultUserSettingsPath({
          platform: 'win32',
          env: {},
          homeDir: 'C:\\Users\\Ivan',
        }),
      ).toBe('C:\\Users\\Ivan\\AppData\\Roaming\\stream-and-stones\\settings.json');

      // Windows with explicit XDG_CONFIG_HOME (Git Bash / MSYS2) honors XDG_CONFIG_HOME
      expect(
        getDefaultUserSettingsPaths({
          platform: 'win32',
          env: {
            XDG_CONFIG_HOME: 'C:\\Users\\Ivan\\.xdg',
            APPDATA: 'C:\\Users\\Ivan\\AppData\\Roaming',
          },
          homeDir: 'C:\\Users\\Ivan',
        }),
      ).toEqual(['C:\\Users\\Ivan\\.xdg\\stream-and-stones\\settings.json']);
    });

    it('expands ~/ and ~\\ paths without corrupting filenames starting with ~', () => {
      expect(expandHomePath('~', { platform: 'linux', homeDir: '/home/ivan' })).toBe('/home/ivan');
      expect(expandHomePath('~/tasks/plan.md', { platform: 'linux', homeDir: '/home/ivan' })).toBe(
        '/home/ivan/tasks/plan.md',
      );
      expect(
        expandHomePath('~\\Documents\\tasks', { platform: 'win32', homeDir: 'C:\\Users\\Ivan' }),
      ).toBe('C:\\Users\\Ivan\\Documents\\tasks');
      expect(
        expandHomePath('~/Documents/tasks', { platform: 'win32', homeDir: 'C:\\Users\\Ivan' }),
      ).toBe('C:\\Users\\Ivan\\Documents\\tasks');
      // Literal filename beginning with '~' must NOT be rewritten
      expect(expandHomePath('~backup.md', { platform: 'linux', homeDir: '/home/ivan' })).toBe(
        '~backup.md',
      );
    });

    it('handles Windows drive roots, UNC paths, backslash separators, and cross-drive labels cleanly', () => {
      expect(isWindowsDrivePath('C:\\')).toBe(true);
      expect(isWindowsDrivePath('d:/notes')).toBe(true);
      expect(isWindowsDrivePath('/Users/ivan')).toBe(false);

      expect(isCrossPlatformAbsolutePath('C:\\Users\\Ivan')).toBe(true);
      expect(isCrossPlatformAbsolutePath('C:/Users/Ivan')).toBe(true);
      expect(isCrossPlatformAbsolutePath('\\\\server\\share\\vault')).toBe(true);
      expect(isCrossPlatformAbsolutePath('/home/ivan/tasks')).toBe(true);
      expect(isCrossPlatformAbsolutePath('relative\\path.md')).toBe(false);

      // splitPathPrefixQuery across Windows drive roots, UNC, backslashes, and POSIX
      expect(splitPathPrefixQuery('C:\\')).toEqual({
        dirPrefix: 'C:/',
        nameQuery: '',
        isExternalOrRoot: true,
      });
      expect(splitPathPrefixQuery('C:\\Users\\Ivan\\plan')).toEqual({
        dirPrefix: 'C:/Users/Ivan/',
        nameQuery: 'plan',
        isExternalOrRoot: true,
      });
      expect(splitPathPrefixQuery('\\\\fileserver\\vault\\sprint')).toEqual({
        dirPrefix: '//fileserver/vault/',
        nameQuery: 'sprint',
        isExternalOrRoot: true,
      });
      expect(splitPathPrefixQuery('~\\notes\\ag')).toEqual({
        dirPrefix: '~/notes/',
        nameQuery: 'ag',
        isExternalOrRoot: true,
      });

      // Directory breadcrumb labels on Windows (same drive, drive root, case-insensitive home, cross-drive)
      expect(
        formatCrossPlatformDirLabel('c:\\users\\ivan\\tasks', 'C:\\Users\\Ivan\\tasks', {
          platform: 'win32',
          homeDir: 'C:\\Users\\Ivan',
        }),
      ).toBe('.');
      expect(
        formatCrossPlatformDirLabel('C:\\Users\\Ivan\\tasks\\notes', 'C:\\Users\\Ivan\\tasks', {
          platform: 'win32',
          homeDir: 'C:\\Users\\Ivan',
        }),
      ).toBe('notes');
      expect(
        formatCrossPlatformDirLabel('c:\\users\\ivan\\vault\\sub', 'D:\\Work\\VeryDeep\\Folder\\Tasks', {
          platform: 'win32',
          homeDir: 'C:\\Users\\Ivan',
        }),
      ).toBe('~/vault/sub');
      expect(
        formatCrossPlatformDirLabel('D:\\Archive\\2026', 'C:\\Users\\Ivan\\tasks', {
          platform: 'win32',
          homeDir: 'C:\\Users\\Ivan',
        }),
      ).toBe('D:/Archive/2026');
      expect(
        formatCrossPlatformDirLabel('C:\\', 'D:\\tasks', {
          platform: 'win32',
          homeDir: 'C:\\Users\\Ivan',
        }),
      ).toBe('C:/');
    });

    it('normalizes and filters fs.watch events across Linux, macOS (NFD/null), and Windows (backslashes/.MD)', () => {
      expect(normalizeWatchFilename(null)).toBeNull();
      expect(normalizeWatchFilename(undefined)).toBeNull();
      expect(normalizeWatchFilename('')).toBeNull();
      expect(normalizeWatchFilename('.\\task-1.md')).toBe('task-1.md');
      expect(normalizeWatchFilename('sub\\nested.md')).toBe('sub/nested.md');
      expect(normalizeWatchFilename(Buffer.from('agenda.md', 'utf8'))).toBe('agenda.md');

      // macOS HFS+/APFS NFD decomposed accent normalizes to NFC
      const nfdName = 'cafe\u0301.md';
      expect(normalizeWatchFilename(nfdName)).toBe('caf\u00e9.md');

      expect(shouldIgnoreWatchFilename('.tmp-123-1')).toBe(true);
      expect(shouldIgnoreWatchFilename('sub/nested.md')).toBe(true);
      expect(shouldIgnoreWatchFilename('agenda-history.md')).toBe(true);
      expect(shouldIgnoreWatchFilename('AGENDA-HISTORY.MD')).toBe(true);
      expect(shouldIgnoreWatchFilename('notes.txt')).toBe(true);
      expect(shouldIgnoreWatchFilename('task-1.md')).toBe(false);
      expect(shouldIgnoreWatchFilename('TASK-1.MD')).toBe(false);
      expect(shouldIgnoreWatchFilename('.stream-and-stones.json')).toBe(false);
    });

    it('includes SIGBREAK on Windows alongside POSIX shutdown signals', () => {
      expect(getProcessShutdownSignals('win32')).toContain('SIGBREAK');
      expect(getProcessShutdownSignals('win32')).toContain('SIGINT');
      expect(getProcessShutdownSignals('linux')).toEqual(['SIGINT', 'SIGTERM', 'SIGHUP']);
      expect(getProcessShutdownSignals('darwin')).toEqual(['SIGINT', 'SIGTERM', 'SIGHUP']);
    });

    it('handles case-insensitive .MD files and normalized watch keys in FsTaskRepository', async () => {
      const tempDir = await mkdtemp(join(tmpdir(), 'sns-xplat-repo-'));
      try {
        const repo = new FsTaskRepository(tempDir);
        expect(repo.isManagedMarkdownPath('task.md')).toBe(true);
        expect(repo.isManagedMarkdownPath('TASK.MD')).toBe(true);
        expect(repo.isManagedMarkdownPath('STREAM-AND-STONES.MD')).toBe(false);
        expect(repo.isManagedMarkdownPath('AGENDA-HISTORY.MD')).toBe(false);
        expect(repo.isManagedMarkdownPath('sub/task.md')).toBe(false);
        expect(repo.isManagedMarkdownPath('../outside.md')).toBe(false);

        // Save a task with uppercase .MD on disk and verify loadTasks discovers it
        const upperTask = [
          '---',
          'id: "2026-12-04-1000-up01-upper-case"',
          'title: "Upper Case Extension"',
          'status: todo',
          'anchored: false',
          'duration: 15',
          'links: []',
          '---',
          '',
          '# Upper Case Extension',
          '',
        ].join('\r\n');
        await writeFile(join(tempDir, '2026-12-04-1000-up01-upper-case.MD'), upperTask, 'utf8');

        const { tasks, warnings } = await repo.loadTasks();
        expect(warnings).toEqual([]);
        expect(tasks).toHaveLength(1);
        expect(tasks[0]?.title).toBe('Upper Case Extension');

        // Self-delete echo guard matches Windows backslash/prefix variants
        await repo.deleteTask('2026-12-04-1000-up01-upper-case');
        expect(repo.consumeRecentSelfDelete('.\\2026-12-04-1000-up01-upper-case.MD')).toBe(true);

        // Agenda history write is cached and ignored by loadTasks
        await repo.saveAgendaHistory('# Agenda History\n');
        const reloaded = await repo.loadTasks();
        expect(reloaded.warnings).toEqual([]);
        expect(await readFile(join(tempDir, 'agenda-history.md'), 'utf8')).toContain('Agenda History');
      } finally {
        await rm(tempDir, { recursive: true, force: true });
      }
    });
  });
});
