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
  private timer: ReturnType<typeof setTimeout> | null = null;
  private disposed = false;

  constructor(
    private readonly vault: ObsidianVault,
    private readonly repository: ObsidianVaultRepository,
    private readonly viewModel: ObsidianViewModel,
    options: VaultSyncOptions = {},
  ) {
    this.debounceMs = options.debounceMs ?? 150;
  }

  start(): void {
    if (this.eventRefs.length > 0 || this.disposed) {
      return;
    }

    const handleWriteEvent = (file: ObsidianTAbstractFile): void => {
      if (this.repository.isSelfWrite(file.path)) {
        return;
      }
      if (!this.repository.isManagedMarkdownPath(file.path)) {
        return;
      }
      this.pendingPaths.add(file.path.replace(/^\/+/, ''));
      this.scheduleReload();
    };

    const handleDeleteEvent = (file: ObsidianTAbstractFile): void => {
      if (this.repository.isSelfWrite(file.path)) {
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
        if (this.repository.isSelfWrite(file.path) || this.repository.isSelfWrite(oldPath)) {
          return;
        }
        if (
          this.repository.isManagedMarkdownPath(file.path) ||
          this.repository.isManagedMarkdownPath(oldPath)
        ) {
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
      const dirtyPaths = Array.from(this.pendingPaths);
      const forceFull = this.requiresFullReload;
      this.pendingPaths.clear();
      this.requiresFullReload = false;

      void (async () => {
        if (!forceFull && dirtyPaths.length > 0) {
          const unchanged = await this.repository.hasUnchangedCachedFiles(dirtyPaths);
          if (unchanged || this.disposed) {
            return;
          }
        }
        if (!this.disposed) {
          await this.viewModel.reloadFromVault({ silentIfUnchanged: true });
        }
      })().catch(() => {
        // Silent background sync guard
      });
    }, this.debounceMs);
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.pendingPaths.clear();
    this.requiresFullReload = false;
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
