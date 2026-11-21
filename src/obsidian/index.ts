export {
  DEFAULT_OBSIDIAN_SETTINGS,
  OBSIDIAN_META_FILENAME,
  STREAM_AND_STONES_VIEW_TYPE,
  type ObsidianDataAdapter,
  type ObsidianEventRef,
  type ObsidianPluginSettings,
  type ObsidianTAbstractFile,
  type ObsidianTFile,
  type ObsidianVault,
  type ObsidianVaultEventName,
} from './types.js';
export {
  isDirectChildInFolder,
  joinVaultPath,
  normalizeVaultFolder,
  ObsidianVaultRepository,
} from './vault-repository.js';
export {
  ObsidianViewModel,
  resolveSwipeDecision,
  type ObsidianGhostSlotView,
  type ObsidianSnapshotListener,
  type ObsidianTaskSlotView,
  type ObsidianTimelineSlotView,
  type ObsidianViewSnapshot,
} from './view-model.js';
export { VaultSyncController, type VaultSyncOptions } from './vault-sync.js';
