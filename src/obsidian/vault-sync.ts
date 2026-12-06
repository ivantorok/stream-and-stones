import type { ObsidianEventRef, ObsidianTAbstractFile, ObsidianVault } from './types.js';
import type { ObsidianVaultRepository } from './vault-repository.js';
import type { ObsidianViewModel } from './view-model.js';

export interface VaultSyncOptions {
  /** Debounce window in milliseconds for coalescing bursts of external Vault changes. */
  readonly debounceMs?: number;
}

/**
 * Watches an Obsidian Vault for external `.md` edits inside the managed flat task folder,
 * ignores self-initiated writes from `ObsidianVaultRepository`, and triggers debounced
 * reconciliation on the `ObsidianViewModel`.
 */
export class VaultSyncController {
  private readonly eventRefs: ObsidianEventRef[] = [];
  private readonly debounceMs: number;
  private readonly pendingPaths = new Set<string>();
  private requiresFullReload = false;
  private isReloading = false;
  private rerunRequested = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private disposed = false;

  constructor(
    private readonly vault: ObsidianVault,
    private readonly repository: ObsidianVaultRepository,
    private readonly viewModel: ObsidianViewModel,
    options: VaultSyncOptions = {},
  ) {
    const rawDebounce = options.debounceMs;
    this.debounceMs =
      typeof rawDebounce === 'number' && Number.isFinite(rawDebounce) && rawDebounce >= 0
        ? Math.min(60_000, Math.floor(rawDebounce))
        : 150;
  }

  start(): void {
    if (this.eventRefs.length > 0 || this.disposed) {
      return;
    }

    const isHistoryPath = (path: string): boolean => {
      const clean = path.replace(/^\/+/, '').toLowerCase();
      return clean === this.repository.getHistoryPath().toLowerCase();
    };

    const handleWriteEvent = (file: ObsidianTAbstractFile): void => {
      if (!file || typeof file.path !== 'string') {
        return;
      }
      if (this.repository.isSelfWrite(file.path)) {
        return;
      }
      if (isHistoryPath(file.path)) {
        this.viewModel.engine.invalidateHistoryCache();
        return;
      }
      if (!this.repository.isManagedMarkdownPath(file.path)) {
        return;
      }
      this.pendingPaths.add(file.path.replace(/^\/+/, ''));
      this.scheduleReload();
    };

    const handleDeleteEvent = (file: ObsidianTAbstractFile): void => {
      if (!file || typeof file.path !== 'string') {
        return;
      }
      if (this.repository.isSelfWrite(file.path)) {
        return;
      }
      if (isHistoryPath(file.path)) {
        this.viewModel.engine.invalidateHistoryCache();
        return;
      }
      if (!this.repository.isManagedMarkdownPath(file.path)) {
        return;
      }
      if (this.repository.consumeRecentSelfDelete(file.path)) {
        return;
      }
      this.requiresFullReload = true;
      this.scheduleReload();
    };

    this.eventRefs.push(
      this.vault.on('create', handleWriteEvent),
      this.vault.on('modify', handleWriteEvent),
      this.vault.on('delete', handleDeleteEvent),
      this.vault.on('rename', (file, oldPath) => {
        if (!file || typeof file.path !== 'string' || typeof oldPath !== 'string') {
          return;
        }
        if (this.repository.isSelfWrite(file.path) || this.repository.isSelfWrite(oldPath)) {
          return;
        }
        if (isHistoryPath(file.path) || isHistoryPath(oldPath)) {
          this.viewModel.engine.invalidateHistoryCache();
          if (isHistoryPath(file.path) && isHistoryPath(oldPath)) {
            return;
          }
        }
        const nextIsTask = !isHistoryPath(file.path) && this.repository.isManagedMarkdownPath(file.path);
        const oldIsTask = !isHistoryPath(oldPath) && this.repository.isManagedMarkdownPath(oldPath);
        if (nextIsTask || oldIsTask) {
          this.requiresFullReload = true;
          this.scheduleReload();
        }
      }),
    );
  }

  private scheduleReload(): void {
    if (this.disposed) {
      return;
    }
    if (this.timer !== null) {
      clearTimeout(this.timer);
    }
    this.timer = setTimeout(() => {
      this.timer = null;
      if (this.disposed) {
        return;
      }
      if (this.isReloading) {
        this.rerunRequested = true;
        return;
      }
      void this.drainReloadQueue();
    }, this.debounceMs);
  }

  private async drainReloadQueue(): Promise<void> {
    if (this.isReloading || this.disposed) {
      return;
    }
    this.isReloading = true;
    try {
      do {
        this.rerunRequested = false;
        const dirtyPaths = Array.from(this.pendingPaths);
        const forceFull = this.requiresFullReload;
        this.pendingPaths.clear();
        this.requiresFullReload = false;

        if (!forceFull && dirtyPaths.length === 0) {
          break;
        }
        if (!forceFull && dirtyPaths.length > 0) {
          const unchanged = await this.repository.hasUnchangedCachedFiles(dirtyPaths);
          if (unchanged || this.disposed) {
            continue;
          }
        }
        if (!this.disposed) {
          await this.viewModel.reloadFromVault({ silentIfUnchanged: true });
        }
      } while (!this.disposed && (this.rerunRequested || this.requiresFullReload || this.pendingPaths.size > 0));
    } catch {
      // Silent background sync guard
    } finally {
      this.isReloading = false;
      if (
        !this.disposed &&
        (this.rerunRequested || this.requiresFullReload || this.pendingPaths.size > 0) &&
        this.timer === null
      ) {
        this.scheduleReload();
      }
    }
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.pendingPaths.clear();
    this.requiresFullReload = false;
    this.rerunRequested = false;
    if (this.timer !== null) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    for (const ref of this.eventRefs) {
      this.vault.offref(ref);
    }
    this.eventRefs.length = 0;
  }
}
