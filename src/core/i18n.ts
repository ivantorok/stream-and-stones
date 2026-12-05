/**
 * Internationalization (i18n) foundation for Stream & Stones.
 *
 * Ships with English (`en`, default) plus Hungarian (`hu`) and German (`de`)
 * catalogs. All UI/core formatting hooks accept a `Translator` or
 * `Partial<MessageCatalog>` override so additional locales can be plugged in
 * cleanly without modifying core or UI logic.
 */

export const SUPPORTED_LOCALES = ['en', 'hu', 'de'] as const;
export type SupportedLocale = (typeof SUPPORTED_LOCALES)[number];
export type LocaleCode = SupportedLocale | (string & {});

export const DEFAULT_LOCALE: LocaleCode = 'en';

export const LOCALE_LABELS: Readonly<Record<SupportedLocale, string>> = {
  en: 'English',
  hu: 'Magyar',
  de: 'Deutsch',
};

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

export const HU_MESSAGES: MessageCatalog = {
  'app.name': 'Stream & Stones',
  'phase.dump': 'Agyszüret',
  'phase.dumpShort': 'Gyűjtés',
  'phase.triage': 'Szűrés',
  'phase.agenda': 'Napirend',
  'phase.later': 'Később',
  'timeline.taskTag': '[FELADAT]',
  'timeline.doneTag': '[KÉSZ]',
  'timeline.stoneTag': '[KŐ]',
  'timeline.ghostTag': '[SZELLEM]',
  'timeline.ghostLabel': 'Szellem',
  'timeline.ghostGap': 'Szellemrés',
  'badge.stoneTitle': 'Rögzített kő',
  'quickAdd.laterBelow.label': 'Hozzáadás alulra (Később)',
  'quickAdd.laterBelow.placeholder': 'Feladat hozzáadása a kijelölt alá (Később)…',
  'quickAdd.later.label': 'Hozzáadás a Később listához',
  'quickAdd.later.placeholder': 'Feladat hozzáadása a Később listához…',
  'quickAdd.triageNext.label': 'Hozzáadás következőként (Szűrés)',
  'quickAdd.triageNext.placeholder': 'Következő feladat hozzáadása a Szűrésben…',
  'quickAdd.belowCursor.label': 'Hozzáadás a kurzor alá',
  'quickAdd.belowCursor.placeholder': 'Feladat hozzáadása a kurzor alá…',
  'quickAdd.agenda.label': 'Hozzáadás a Napirendhez',
  'quickAdd.agenda.placeholder': 'Feladat hozzáadása a Napirendhez…',
  'quickAdd.subAgenda.label': 'Alfeladat hozzáadása',
  'quickAdd.subAgenda.placeholder': 'Alfeladat hozzáadása az al-napirendhez…',
  'status.addedAgenda': '"{title}" hozzáadva a Napirendhez.',
  'status.addedLater': '"{title}" hozzáadva a Később listához.',
  'status.addedTriageNext': '"{title}" hozzáadva következőként a Szűrésben.',
  'status.appendedTriage': '"{title}" hozzáfűzve a Szűréshez.',
  'status.addedSubtask': 'Alfeladat hozzáadva: "{title}".',
  'status.switchedPhase': 'Átváltva: {label}.',
  'status.nothingToUndo': 'Nincs visszavonható művelet.',
  'status.nothingToRedo': 'Nincs megismételhető művelet.',
  'status.undid': 'Utolsó művelet visszavonva.',
  'status.redid': 'Művelet megismételve.',
  'status.exportedAgenda': 'Napirend exportálva ({count} feladat) → {path}',
  'status.clearedDone': '{count} kész feladat eltávolítva a Napirendből.',
  'status.removedFromAgenda': '"{title}" eltávolítva a Napirendből.',
  'status.noDoneToClear': 'Nincs eltávolítható kész feladat a Napirendben.',
  'status.loadedFile': '{count} feladat betöltve innen: "{source}" → {phase}.',
  'status.loadedFileEmpty': 'Nincs betölthető feladat itt: "{source}" — {phase} változatlan.',
  'status.loadedFile.unresolved': '{count} feloldatlan hivatkozás',
  'status.loadedFile.unresolvedHint': '{count} feloldatlan hivatkozás — ellenőrizd a Feladatok mappa beállítását',
  'status.loadedFile.skippedDone': '{count} kész feladat kihagyva',
  'status.openedSubAgenda': 'Al-napirend megnyitva: {title}',
  'status.closedSubAgenda': 'Visszatérve ide: {target}.',
  'error.emptyDue': 'A határidő nem lehet üres. Használj ÓÓ:PP (pl. 18:00, 1800) vagy ISO formátumot.',
  'error.invalidTime': 'Érvénytelen időpont: "{input}". Az óra 00-23, a perc 00-59 lehet.',
  'error.invalidDue': 'Érvénytelen határidő: "{input}". Használj ÓÓ:PP (pl. 18:00, 1800) vagy ISO formátumot.',
};

export const DE_MESSAGES: MessageCatalog = {
  'app.name': 'Stream & Stones',
  'phase.dump': 'Gedankensammlung',
  'phase.dumpShort': 'Sammeln',
  'phase.triage': 'Triage',
  'phase.agenda': 'Agenda',
  'phase.later': 'Später',
  'timeline.taskTag': '[AUFGABE]',
  'timeline.doneTag': '[ERLEDIGT]',
  'timeline.stoneTag': '[STEIN]',
  'timeline.ghostTag': '[GEIST]',
  'timeline.ghostLabel': 'Geist',
  'timeline.ghostGap': 'Geisterlücke',
  'badge.stoneTitle': 'Verankerter Stein',
  'quickAdd.laterBelow.label': 'Darunter hinzufügen (Später)',
  'quickAdd.laterBelow.placeholder': 'Aufgabe unter Auswahl hinzufügen (Später)…',
  'quickAdd.later.label': 'Zu Später hinzufügen',
  'quickAdd.later.placeholder': 'Aufgabe zu Später hinzufügen…',
  'quickAdd.triageNext.label': 'Als Nächstes hinzufügen (Triage)',
  'quickAdd.triageNext.placeholder': 'Nächste Aufgabe in Triage hinzufügen…',
  'quickAdd.belowCursor.label': 'Unter Cursor hinzufügen',
  'quickAdd.belowCursor.placeholder': 'Aufgabe unter Cursor hinzufügen…',
  'quickAdd.agenda.label': 'Zur Agenda hinzufügen',
  'quickAdd.agenda.placeholder': 'Aufgabe zur Agenda hinzufügen…',
  'quickAdd.subAgenda.label': 'Unteraufgabe hinzufügen',
  'quickAdd.subAgenda.placeholder': 'Unteraufgabe zur Sub-Agenda hinzufügen…',
  'status.addedAgenda': '"{title}" zur Agenda hinzugefügt.',
  'status.addedLater': '"{title}" zu Später hinzugefügt.',
  'status.addedTriageNext': '"{title}" als Nächstes in Triage hinzugefügt.',
  'status.appendedTriage': '"{title}" an Triage angehängt.',
  'status.addedSubtask': 'Unteraufgabe "{title}" hinzugefügt.',
  'status.switchedPhase': 'Gewechselt zu {label}.',
  'status.nothingToUndo': 'Nichts zum Rückgängigmachen.',
  'status.nothingToRedo': 'Nichts zum Wiederherstellen.',
  'status.undid': 'Letzte Aktion rückgängig gemacht.',
  'status.redid': 'Aktion wiederhergestellt.',
  'status.exportedAgenda': 'Agenda exportiert ({count} Aufgabe(n)) → {path}',
  'status.clearedDone': '{count} erledigte Aufgabe(n) aus der Agenda entfernt.',
  'status.removedFromAgenda': '"{title}" aus der Agenda entfernt.',
  'status.noDoneToClear': 'Keine erledigten Aufgaben in der Agenda zum Entfernen.',
  'status.loadedFile': '{count} Aufgabe(n) aus "{source}" in {phase} geladen.',
  'status.loadedFileEmpty': 'Keine ladbaren Aufgaben in "{source}" — {phase} unverändert.',
  'status.loadedFile.unresolved': '{count} unaufgelöste Verknüpfung(en)',
  'status.loadedFile.unresolvedHint': '{count} unaufgelöste Verknüpfung(en) — Aufgaben-Ordner prüfen',
  'status.loadedFile.skippedDone': '{count} erledigte Aufgabe(n) übersprungen',
  'status.openedSubAgenda': 'Sub-Agenda geöffnet: {title}',
  'status.closedSubAgenda': 'Zurück zu {target}.',
  'error.emptyDue': 'Fälligkeitszeit darf nicht leer sein. Verwende HH:MM (z. B. 18:00, 1800) oder ISO-Format.',
  'error.invalidTime': 'Ungültige Zeit "{input}". Stunden müssen 00-23 und Minuten 00-59 sein.',
  'error.invalidDue': 'Ungültiger Zeitstempel "{input}". Verwende HH:MM (z. B. 18:00, 1800) oder ISO-Format.',
};

const MESSAGE_CATALOGS: Readonly<Record<string, MessageCatalog>> = {
  en: EN_MESSAGES,
  hu: HU_MESSAGES,
  de: DE_MESSAGES,
};

const hasOwn = Object.prototype.hasOwnProperty;

/**
 * Resolves a message catalog for the given locale (falling back to English).
 */
export function getMessageCatalog(locale: LocaleCode = DEFAULT_LOCALE): MessageCatalog {
  const normalized = String(locale).trim().toLowerCase().split(/[-_]/)[0] ?? 'en';
  return hasOwn.call(MESSAGE_CATALOGS, normalized) ? MESSAGE_CATALOGS[normalized]! : EN_MESSAGES;
}

export type Translator = (key: MessageKey, params?: TranslationParams) => string;

/**
 * Interpolates `{placeholder}` tokens in a localized message template.
 */
export function formatMessage(template: string, params?: TranslationParams): string {
  if (!params) {
    return template;
  }
  return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (match, name: string) => {
    const value = hasOwn.call(params, name) ? params[name] : undefined;
    return value !== undefined ? String(value) : match;
  });
}

/**
 * Creates a translator backed by the resolved locale catalog plus optional overrides.
 */
export function createTranslator(
  overrides?: Partial<MessageCatalog>,
  locale: LocaleCode = DEFAULT_LOCALE,
): Translator {
  const base = getMessageCatalog(locale);
  if (!overrides && base === EN_MESSAGES) {
    return t;
  }
  return (key: MessageKey, params?: TranslationParams): string => {
    const override = overrides && hasOwn.call(overrides, key) ? overrides[key] : undefined;
    const baseMsg = hasOwn.call(base, key) ? base[key] : undefined;
    const template = override ?? baseMsg ?? EN_MESSAGES[key];
    return formatMessage(template, params);
  };
}

/**
 * Default English translator.
 */
export function t(key: MessageKey, params?: TranslationParams): string {
  return formatMessage(EN_MESSAGES[key], params);
}
