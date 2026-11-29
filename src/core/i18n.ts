/**
 * Internationalization (i18n) foundation for Stream & Stones.
 *
 * Currently ships with English (`en`) only. All UI/core formatting hooks accept
 * a `Translator` or `Partial<MessageCatalog>` override so additional locales can
 * be plugged in cleanly later without modifying core or UI logic.
 */

export type LocaleCode = 'en' | (string & {});

export const DEFAULT_LOCALE: LocaleCode = 'en';

export type TranslationParams = Readonly<Record<string, string | number>>;

export const EN_MESSAGES = {
  'app.name': 'Stream & Stones',
  'phase.dump': 'Brain Dump',
  'phase.dumpShort': 'Dump',
  'phase.triage': 'Triage',
  'phase.agenda': 'Agenda',
  'phase.later': 'Later',
  'timeline.taskTag': '[TASK]',
  'timeline.doneTag': '[DONE]',
  'timeline.stoneTag': '[STONE]',
  'timeline.ghostTag': '[GHOST]',
  'timeline.ghostLabel': 'Ghost',
  'timeline.ghostGap': 'Ghost gap',
  'badge.stoneTitle': 'Anchored Stone',
  'quickAdd.laterBelow.label': 'Add below (Later)',
  'quickAdd.laterBelow.placeholder': 'Add task below selected (Later)…',
  'quickAdd.later.label': 'Add to Later',
  'quickAdd.later.placeholder': 'Add task to Later…',
  'quickAdd.triageNext.label': 'Add next (Triage)',
  'quickAdd.triageNext.placeholder': 'Add next in Triage…',
  'quickAdd.belowCursor.label': 'Add below cursor',
  'quickAdd.belowCursor.placeholder': 'Add task below cursor…',
  'quickAdd.agenda.label': 'Add to Agenda',
  'quickAdd.agenda.placeholder': 'Add task to Agenda…',
  'quickAdd.subAgenda.label': 'Add subtask',
  'quickAdd.subAgenda.placeholder': 'Add subtask to sub-agenda…',
  'status.addedAgenda': 'Added "{title}" to Agenda.',
  'status.addedLater': 'Added "{title}" to Later.',
  'status.addedTriageNext': 'Added "{title}" next in Triage.',
  'status.appendedTriage': 'Appended "{title}" to Triage.',
  'status.addedSubtask': 'Added subtask "{title}".',
  'status.switchedPhase': 'Switched to {label}.',
  'status.nothingToUndo': 'Nothing to undo.',
  'status.nothingToRedo': 'Nothing to redo.',
  'status.undid': 'Undid last action.',
  'status.redid': 'Redid action.',
  'status.exportedAgenda': 'Exported Agenda ({count} task(s)) → {path}',
  'status.clearedDone': 'Cleared {count} completed task(s) from Agenda.',
  'status.removedFromAgenda': 'Removed "{title}" from Agenda.',
  'status.noDoneToClear': 'No completed tasks in Agenda to clear.',
  'status.loadedFile': 'Loaded {count} task(s) from "{source}" into {phase}.',
  'status.loadedFileEmpty': 'No loadable tasks in "{source}" — {phase} left unchanged.',
  'status.loadedFile.unresolved': '{count} unresolved link(s)',
  'status.loadedFile.unresolvedHint': '{count} unresolved link(s) — check the Tasks folder setting',
  'status.loadedFile.skippedDone': '{count} done task(s) skipped',
  'status.openedSubAgenda': 'Opened sub-agenda: {title}',
  'status.closedSubAgenda': 'Returned to {target}.',
  'error.emptyDue': 'Due time cannot be empty. Use HH:MM (e.g. 18:00, 1800) or ISO format.',
  'error.invalidTime': 'Invalid time "{input}". Hours must be 00-23 and minutes 00-59.',
  'error.invalidDue': 'Invalid due timestamp "{input}". Use HH:MM (e.g. 18:00, 1800) or ISO format.',
} as const;

export type MessageKey = keyof typeof EN_MESSAGES;
export type MessageCatalog = Readonly<Record<MessageKey, string>>;

export type Translator = (key: MessageKey, params?: TranslationParams) => string;

/**
 * Interpolates `{placeholder}` tokens in a localized message template.
 */
export function formatMessage(template: string, params?: TranslationParams): string {
  if (!params) {
    return template;
  }
  return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (match, name: string) => {
    const value = params[name];
    return value !== undefined ? String(value) : match;
  });
}

/**
 * Creates a translator backed by the default English catalog plus optional overrides.
 * Ready for future locale packs without bundling additional translations yet.
 */
export function createTranslator(
  overrides?: Partial<MessageCatalog>,
  _locale: LocaleCode = DEFAULT_LOCALE,
): Translator {
  if (!overrides) {
    return t;
  }
  return (key: MessageKey, params?: TranslationParams): string => {
    const template = overrides[key] ?? EN_MESSAGES[key];
    return formatMessage(template, params);
  };
}

/**
 * Default English translator.
 */
export function t(key: MessageKey, params?: TranslationParams): string {
  return formatMessage(EN_MESSAGES[key], params);
}
