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

    const handleFileEvent = (file: ObsidianTAbstractFile): void => {
      if (this.repository.isSelfWrite(file.path)) {
        return;
      }
      if (!this.repository.isManagedMarkdownPath(file.path)) {
        return;
      }
      this.scheduleReload();
    };

    this.eventRefs.push(
      this.vault.on('create', handleFileEvent),
      this.vault.on('modify', handleFileEvent),
      this.vault.on('delete', handleFileEvent),
      this.vault.on('rename', (file, oldPath) => {
        if (this.repository.isSelfWrite(file.path) || this.repository.isSelfWrite(oldPath)) {
          return;
        }
        if (
          this.repository.isManagedMarkdownPath(file.path) ||
          this.repository.isManagedMarkdownPath(oldPath)
        ) {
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
      if (!this.disposed) {
        void this.viewModel.reloadFromVault({ silentIfUnchanged: true });
      }
    }, this.debounceMs);
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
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
