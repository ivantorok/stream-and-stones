"use strict";
(() => {
  // src/core/i18n.ts
  var DEFAULT_LOCALE = "en";
  var EN_MESSAGES = {
    "app.name": "Stream & Stones",
    "phase.dump": "Brain Dump",
    "phase.dumpShort": "Dump",
    "phase.triage": "Triage",
    "phase.agenda": "Agenda",
    "phase.later": "Later",
    "timeline.taskTag": "[TASK]",
    "timeline.doneTag": "[DONE]",
    "timeline.stoneTag": "[STONE]",
    "timeline.ghostTag": "[GHOST]",
    "timeline.ghostLabel": "Ghost",
    "timeline.ghostGap": "Ghost gap",
    "badge.stoneTitle": "Anchored Stone",
    "quickAdd.laterBelow.label": "Add below (Later)",
    "quickAdd.laterBelow.placeholder": "Add task below selected (Later)\u2026",
    "quickAdd.later.label": "Add to Later",
    "quickAdd.later.placeholder": "Add task to Later\u2026",
    "quickAdd.triageNext.label": "Add next (Triage)",
    "quickAdd.triageNext.placeholder": "Add next in Triage\u2026",
    "quickAdd.belowCursor.label": "Add below cursor",
    "quickAdd.belowCursor.placeholder": "Add task below cursor\u2026",
    "quickAdd.agenda.label": "Add to Agenda",
    "quickAdd.agenda.placeholder": "Add task to Agenda\u2026",
    "quickAdd.subAgenda.label": "Add subtask",
    "quickAdd.subAgenda.placeholder": "Add subtask to sub-agenda\u2026",
    "status.addedAgenda": 'Added "{title}" to Agenda.',
    "status.addedLater": 'Added "{title}" to Later.',
    "status.addedTriageNext": 'Added "{title}" next in Triage.',
    "status.appendedTriage": 'Appended "{title}" to Triage.',
    "status.addedSubtask": 'Added subtask "{title}".',
    "status.switchedPhase": "Switched to {label}.",
    "status.nothingToUndo": "Nothing to undo.",
    "status.nothingToRedo": "Nothing to redo.",
    "status.undid": "Undid last action.",
    "status.redid": "Redid action.",
    "status.exportedAgenda": "Exported Agenda ({count} task(s)) \u2192 {path}",
    "status.clearedDone": "Cleared {count} completed task(s) from Agenda.",
    "status.removedFromAgenda": 'Removed "{title}" from Agenda.',
    "status.noDoneToClear": "No completed tasks in Agenda to clear.",
    "status.loadedFile": 'Loaded {count} task(s) from "{source}" into {phase}.',
    "status.loadedFileEmpty": 'No loadable tasks in "{source}" \u2014 {phase} left unchanged.',
    "status.loadedFile.unresolved": "{count} unresolved link(s)",
    "status.loadedFile.unresolvedHint": "{count} unresolved link(s) \u2014 check the Tasks folder setting",
    "status.loadedFile.skippedDone": "{count} done task(s) skipped",
    "status.openedSubAgenda": "Opened sub-agenda: {title}",
    "status.closedSubAgenda": "Returned to {target}.",
    "error.emptyDue": "Due time cannot be empty. Use HH:MM (e.g. 18:00, 1800) or ISO format.",
    "error.invalidTime": 'Invalid time "{input}". Hours must be 00-23 and minutes 00-59.',
    "error.invalidDue": 'Invalid due timestamp "{input}". Use HH:MM (e.g. 18:00, 1800) or ISO format.'
  };
  var HU_MESSAGES = {
    "app.name": "Stream & Stones",
    "phase.dump": "Agysz\xFCret",
    "phase.dumpShort": "Gy\u0171jt\xE9s",
    "phase.triage": "Sz\u0171r\xE9s",
    "phase.agenda": "Napirend",
    "phase.later": "K\xE9s\u0151bb",
    "timeline.taskTag": "[FELADAT]",
    "timeline.doneTag": "[K\xC9SZ]",
    "timeline.stoneTag": "[K\u0150]",
    "timeline.ghostTag": "[SZELLEM]",
    "timeline.ghostLabel": "Szellem",
    "timeline.ghostGap": "Szellemr\xE9s",
    "badge.stoneTitle": "R\xF6gz\xEDtett k\u0151",
    "quickAdd.laterBelow.label": "Hozz\xE1ad\xE1s alulra (K\xE9s\u0151bb)",
    "quickAdd.laterBelow.placeholder": "Feladat hozz\xE1ad\xE1sa a kijel\xF6lt al\xE1 (K\xE9s\u0151bb)\u2026",
    "quickAdd.later.label": "Hozz\xE1ad\xE1s a K\xE9s\u0151bb list\xE1hoz",
    "quickAdd.later.placeholder": "Feladat hozz\xE1ad\xE1sa a K\xE9s\u0151bb list\xE1hoz\u2026",
    "quickAdd.triageNext.label": "Hozz\xE1ad\xE1s k\xF6vetkez\u0151k\xE9nt (Sz\u0171r\xE9s)",
    "quickAdd.triageNext.placeholder": "K\xF6vetkez\u0151 feladat hozz\xE1ad\xE1sa a Sz\u0171r\xE9sben\u2026",
    "quickAdd.belowCursor.label": "Hozz\xE1ad\xE1s a kurzor al\xE1",
    "quickAdd.belowCursor.placeholder": "Feladat hozz\xE1ad\xE1sa a kurzor al\xE1\u2026",
    "quickAdd.agenda.label": "Hozz\xE1ad\xE1s a Napirendhez",
    "quickAdd.agenda.placeholder": "Feladat hozz\xE1ad\xE1sa a Napirendhez\u2026",
    "quickAdd.subAgenda.label": "Alfeladat hozz\xE1ad\xE1sa",
    "quickAdd.subAgenda.placeholder": "Alfeladat hozz\xE1ad\xE1sa az al-napirendhez\u2026",
    "status.addedAgenda": '"{title}" hozz\xE1adva a Napirendhez.',
    "status.addedLater": '"{title}" hozz\xE1adva a K\xE9s\u0151bb list\xE1hoz.',
    "status.addedTriageNext": '"{title}" hozz\xE1adva k\xF6vetkez\u0151k\xE9nt a Sz\u0171r\xE9sben.',
    "status.appendedTriage": '"{title}" hozz\xE1f\u0171zve a Sz\u0171r\xE9shez.',
    "status.addedSubtask": 'Alfeladat hozz\xE1adva: "{title}".',
    "status.switchedPhase": "\xC1tv\xE1ltva: {label}.",
    "status.nothingToUndo": "Nincs visszavonhat\xF3 m\u0171velet.",
    "status.nothingToRedo": "Nincs megism\xE9telhet\u0151 m\u0171velet.",
    "status.undid": "Utols\xF3 m\u0171velet visszavonva.",
    "status.redid": "M\u0171velet megism\xE9telve.",
    "status.exportedAgenda": "Napirend export\xE1lva ({count} feladat) \u2192 {path}",
    "status.clearedDone": "{count} k\xE9sz feladat elt\xE1vol\xEDtva a Napirendb\u0151l.",
    "status.removedFromAgenda": '"{title}" elt\xE1vol\xEDtva a Napirendb\u0151l.',
    "status.noDoneToClear": "Nincs elt\xE1vol\xEDthat\xF3 k\xE9sz feladat a Napirendben.",
    "status.loadedFile": '{count} feladat bet\xF6ltve innen: "{source}" \u2192 {phase}.',
    "status.loadedFileEmpty": 'Nincs bet\xF6lthet\u0151 feladat itt: "{source}" \u2014 {phase} v\xE1ltozatlan.',
    "status.loadedFile.unresolved": "{count} feloldatlan hivatkoz\xE1s",
    "status.loadedFile.unresolvedHint": "{count} feloldatlan hivatkoz\xE1s \u2014 ellen\u0151rizd a Feladatok mappa be\xE1ll\xEDt\xE1s\xE1t",
    "status.loadedFile.skippedDone": "{count} k\xE9sz feladat kihagyva",
    "status.openedSubAgenda": "Al-napirend megnyitva: {title}",
    "status.closedSubAgenda": "Visszat\xE9rve ide: {target}.",
    "error.emptyDue": "A hat\xE1rid\u0151 nem lehet \xFCres. Haszn\xE1lj \xD3\xD3:PP (pl. 18:00, 1800) vagy ISO form\xE1tumot.",
    "error.invalidTime": '\xC9rv\xE9nytelen id\u0151pont: "{input}". Az \xF3ra 00-23, a perc 00-59 lehet.',
    "error.invalidDue": '\xC9rv\xE9nytelen hat\xE1rid\u0151: "{input}". Haszn\xE1lj \xD3\xD3:PP (pl. 18:00, 1800) vagy ISO form\xE1tumot.'
  };
  var DE_MESSAGES = {
    "app.name": "Stream & Stones",
    "phase.dump": "Gedankensammlung",
    "phase.dumpShort": "Sammeln",
    "phase.triage": "Triage",
    "phase.agenda": "Agenda",
    "phase.later": "Sp\xE4ter",
    "timeline.taskTag": "[AUFGABE]",
    "timeline.doneTag": "[ERLEDIGT]",
    "timeline.stoneTag": "[STEIN]",
    "timeline.ghostTag": "[GEIST]",
    "timeline.ghostLabel": "Geist",
    "timeline.ghostGap": "Geisterl\xFCcke",
    "badge.stoneTitle": "Verankerter Stein",
    "quickAdd.laterBelow.label": "Darunter hinzuf\xFCgen (Sp\xE4ter)",
    "quickAdd.laterBelow.placeholder": "Aufgabe unter Auswahl hinzuf\xFCgen (Sp\xE4ter)\u2026",
    "quickAdd.later.label": "Zu Sp\xE4ter hinzuf\xFCgen",
    "quickAdd.later.placeholder": "Aufgabe zu Sp\xE4ter hinzuf\xFCgen\u2026",
    "quickAdd.triageNext.label": "Als N\xE4chstes hinzuf\xFCgen (Triage)",
    "quickAdd.triageNext.placeholder": "N\xE4chste Aufgabe in Triage hinzuf\xFCgen\u2026",
    "quickAdd.belowCursor.label": "Unter Cursor hinzuf\xFCgen",
    "quickAdd.belowCursor.placeholder": "Aufgabe unter Cursor hinzuf\xFCgen\u2026",
    "quickAdd.agenda.label": "Zur Agenda hinzuf\xFCgen",
    "quickAdd.agenda.placeholder": "Aufgabe zur Agenda hinzuf\xFCgen\u2026",
    "quickAdd.subAgenda.label": "Unteraufgabe hinzuf\xFCgen",
    "quickAdd.subAgenda.placeholder": "Unteraufgabe zur Sub-Agenda hinzuf\xFCgen\u2026",
    "status.addedAgenda": '"{title}" zur Agenda hinzugef\xFCgt.',
    "status.addedLater": '"{title}" zu Sp\xE4ter hinzugef\xFCgt.',
    "status.addedTriageNext": '"{title}" als N\xE4chstes in Triage hinzugef\xFCgt.',
    "status.appendedTriage": '"{title}" an Triage angeh\xE4ngt.',
    "status.addedSubtask": 'Unteraufgabe "{title}" hinzugef\xFCgt.',
    "status.switchedPhase": "Gewechselt zu {label}.",
    "status.nothingToUndo": "Nichts zum R\xFCckg\xE4ngigmachen.",
    "status.nothingToRedo": "Nichts zum Wiederherstellen.",
    "status.undid": "Letzte Aktion r\xFCckg\xE4ngig gemacht.",
    "status.redid": "Aktion wiederhergestellt.",
    "status.exportedAgenda": "Agenda exportiert ({count} Aufgabe(n)) \u2192 {path}",
    "status.clearedDone": "{count} erledigte Aufgabe(n) aus der Agenda entfernt.",
    "status.removedFromAgenda": '"{title}" aus der Agenda entfernt.',
    "status.noDoneToClear": "Keine erledigten Aufgaben in der Agenda zum Entfernen.",
    "status.loadedFile": '{count} Aufgabe(n) aus "{source}" in {phase} geladen.',
    "status.loadedFileEmpty": 'Keine ladbaren Aufgaben in "{source}" \u2014 {phase} unver\xE4ndert.',
    "status.loadedFile.unresolved": "{count} unaufgel\xF6ste Verkn\xFCpfung(en)",
    "status.loadedFile.unresolvedHint": "{count} unaufgel\xF6ste Verkn\xFCpfung(en) \u2014 Aufgaben-Ordner pr\xFCfen",
    "status.loadedFile.skippedDone": "{count} erledigte Aufgabe(n) \xFCbersprungen",
    "status.openedSubAgenda": "Sub-Agenda ge\xF6ffnet: {title}",
    "status.closedSubAgenda": "Zur\xFCck zu {target}.",
    "error.emptyDue": "F\xE4lligkeitszeit darf nicht leer sein. Verwende HH:MM (z. B. 18:00, 1800) oder ISO-Format.",
    "error.invalidTime": 'Ung\xFCltige Zeit "{input}". Stunden m\xFCssen 00-23 und Minuten 00-59 sein.',
    "error.invalidDue": 'Ung\xFCltiger Zeitstempel "{input}". Verwende HH:MM (z. B. 18:00, 1800) oder ISO-Format.'
  };
  var MESSAGE_CATALOGS = {
    en: EN_MESSAGES,
    hu: HU_MESSAGES,
    de: DE_MESSAGES
  };
  var hasOwn = Object.prototype.hasOwnProperty;
  function getMessageCatalog(locale = DEFAULT_LOCALE) {
    const normalized = String(locale).trim().toLowerCase().split(/[-_]/)[0] ?? "en";
    return hasOwn.call(MESSAGE_CATALOGS, normalized) ? MESSAGE_CATALOGS[normalized] : EN_MESSAGES;
  }
  function formatMessage(template, params) {
    if (!params) {
      return template;
    }
    return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (match, name) => {
      const value = hasOwn.call(params, name) ? params[name] : void 0;
      return value !== void 0 ? String(value) : match;
    });
  }
  function createTranslator(overrides, locale = DEFAULT_LOCALE) {
    const base = getMessageCatalog(locale);
    if (!overrides && base === EN_MESSAGES) {
      return t;
    }
    return (key, params) => {
      const override = overrides && hasOwn.call(overrides, key) ? overrides[key] : void 0;
      const baseMsg = hasOwn.call(base, key) ? base[key] : void 0;
      const template = override ?? baseMsg ?? EN_MESSAGES[key];
      return formatMessage(template, params);
    };
  }
  function t(key, params) {
    return formatMessage(EN_MESSAGES[key], params);
  }

  // src/core/time.ts
  var DEFAULT_TIME_ZONE = "local";
  function pad2(value) {
    return String(value).padStart(2, "0");
  }
  var ianaFormatterCache = /* @__PURE__ */ new Map();
  function getIanaFormatter(tz) {
    let fmt = ianaFormatterCache.get(tz);
    if (!fmt) {
      fmt = new Intl.DateTimeFormat("en-US", {
        timeZone: tz,
        year: "numeric",
        month: "numeric",
        day: "numeric",
        hour: "numeric",
        minute: "numeric",
        second: "numeric",
        hour12: false
      });
      ianaFormatterCache.set(tz, fmt);
    }
    return fmt;
  }
  function isValidTimeZone(timeZone) {
    const trimmed = timeZone.trim();
    if (trimmed.length === 0) {
      return false;
    }
    if (trimmed === DEFAULT_TIME_ZONE) {
      return true;
    }
    try {
      getIanaFormatter(trimmed);
      return true;
    } catch {
      return false;
    }
  }
  function getDateTimeParts(date, options) {
    const tz = options?.timeZone?.trim();
    if (!tz || tz === DEFAULT_TIME_ZONE) {
      return {
        year: date.getFullYear(),
        month: date.getMonth() + 1,
        day: date.getDate(),
        hours: date.getHours(),
        minutes: date.getMinutes(),
        seconds: date.getSeconds()
      };
    }
    const fmt = getIanaFormatter(tz);
    const partsArr = fmt.formatToParts(date);
    let year = 0;
    let month = 0;
    let day = 0;
    let hours = 0;
    let minutes = 0;
    let seconds = 0;
    for (const p of partsArr) {
      switch (p.type) {
        case "year":
          year = Number(p.value);
          break;
        case "month":
          month = Number(p.value);
          break;
        case "day":
          day = Number(p.value);
          break;
        case "hour":
          hours = Number(p.value) % 24;
          break;
        case "minute":
          minutes = Number(p.value);
          break;
        case "second":
          seconds = Number(p.value);
          break;
      }
    }
    return { year, month, day, hours, minutes, seconds };
  }
  function getDateParts(date, options) {
    const { year, month, day, hours, minutes } = getDateTimeParts(date, options);
    return { year, month, day, hours, minutes };
  }
  function floorToMinute(date, _options) {
    const ms = date.getTime();
    return new Date(Math.floor(ms / 6e4) * 6e4);
  }
  function formatHHMM(date, options) {
    const parts = getDateParts(date, options);
    return `${pad2(parts.hours)}:${pad2(parts.minutes)}`;
  }
  function formatHHMMSS(date, options) {
    const parts = getDateTimeParts(date, options);
    return `${pad2(parts.hours)}:${pad2(parts.minutes)}:${pad2(parts.seconds)}`;
  }
  function formatLocalIsoDate(date, options) {
    const parts = getDateParts(date, options);
    return `${parts.year}-${pad2(parts.month)}-${pad2(parts.day)}`;
  }
  function formatLocalIsoDateTime(date, options) {
    return `${formatLocalIsoDate(date, options)}T${formatHHMM(date, options)}:00`;
  }
  function isValidCalendarDate(year, month, day) {
    if (month < 1 || month > 12 || day < 1 || day > 31) {
      return false;
    }
    const verify = new Date(Date.UTC(year, month - 1, day));
    return verify.getUTCFullYear() === year && verify.getUTCMonth() === month - 1 && verify.getUTCDate() === day;
  }
  var ISO_TIMESTAMP_REGEX = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(?:[Zz]|([+-])(\d{2}):?(\d{2}))?)?$/;
  function isValidIsoTimestamp(raw) {
    const trimmed = raw.trim();
    const match = ISO_TIMESTAMP_REGEX.exec(trimmed);
    if (!match) {
      return false;
    }
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    if (!isValidCalendarDate(year, month, day)) {
      return false;
    }
    if (match[4] !== void 0 && match[5] !== void 0) {
      const hours = Number(match[4]);
      const minutes = Number(match[5]);
      const seconds = match[6] !== void 0 ? Number(match[6]) : 0;
      if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59 || seconds < 0 || seconds > 59) {
        return false;
      }
    }
    if (match[8] !== void 0 && match[9] !== void 0) {
      const offsetHours = Number(match[8]);
      const offsetMinutes = Number(match[9]);
      if (offsetHours > 23 || offsetMinutes > 59) {
        return false;
      }
    }
    return !Number.isNaN(Date.parse(trimmed));
  }
  function parseDueInput(raw, referenceDate, options) {
    const tr = options?.locale ? createTranslator(void 0, options.locale) : t;
    const trimmed = raw.trim();
    if (trimmed.length === 0) {
      throw new Error(tr("error.emptyDue"));
    }
    const ampmMatch = trimmed.match(/^(\d{1,2})(?:[:.,hH](\d{2}))?\s*([ap]m)$/i);
    if (ampmMatch && ampmMatch[1] && ampmMatch[3]) {
      const rawHours = Number(ampmMatch[1]);
      const minutes2 = ampmMatch[2] !== void 0 ? Number(ampmMatch[2]) : 0;
      const meridiem = ampmMatch[3].toLowerCase();
      if (rawHours < 1 || rawHours > 12 || minutes2 < 0 || minutes2 > 59) {
        throw new Error(tr("error.invalidTime", { input: trimmed }));
      }
      const hours2 = rawHours % 12 + (meridiem === "pm" ? 12 : 0);
      return `${formatLocalIsoDate(referenceDate, options)}T${pad2(hours2)}:${pad2(minutes2)}:00`;
    }
    const delimitedMatch = trimmed.match(/^(\d{1,2})[:.,hH](\d{2})$/);
    if (delimitedMatch && delimitedMatch[1] && delimitedMatch[2]) {
      const hours2 = Number(delimitedMatch[1]);
      const minutes2 = Number(delimitedMatch[2]);
      if (hours2 < 0 || hours2 > 23 || minutes2 < 0 || minutes2 > 59) {
        throw new Error(tr("error.invalidTime", { input: trimmed }));
      }
      return `${formatLocalIsoDate(referenceDate, options)}T${pad2(hours2)}:${pad2(minutes2)}:00`;
    }
    const compactMatch = trimmed.match(/^(\d{3,4})$/);
    if (compactMatch && compactMatch[1]) {
      const digits = compactMatch[1];
      const hours2 = digits.length === 4 ? Number(digits.slice(0, 2)) : Number(digits.slice(0, 1));
      const minutes2 = digits.length === 4 ? Number(digits.slice(2, 4)) : Number(digits.slice(1, 3));
      if (hours2 < 0 || hours2 > 23 || minutes2 < 0 || minutes2 > 59) {
        throw new Error(tr("error.invalidTime", { input: trimmed }));
      }
      return `${formatLocalIsoDate(referenceDate, options)}T${pad2(hours2)}:${pad2(minutes2)}:00`;
    }
    const hourSuffixMatch = trimmed.match(/^(\d{1,2})[hH]$/);
    if (hourSuffixMatch && hourSuffixMatch[1]) {
      const hours2 = Number(hourSuffixMatch[1]);
      if (hours2 < 0 || hours2 > 23) {
        throw new Error(tr("error.invalidTime", { input: trimmed }));
      }
      return `${formatLocalIsoDate(referenceDate, options)}T${pad2(hours2)}:00:00`;
    }
    const isoDateTimeMatch = trimmed.match(
      /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(?:[Zz]|([+-])(\d{2}):?(\d{2}))?$/
    );
    if (!isoDateTimeMatch || !isoDateTimeMatch[1] || !isoDateTimeMatch[2] || !isoDateTimeMatch[3] || !isoDateTimeMatch[4] || !isoDateTimeMatch[5] || Number.isNaN(Date.parse(trimmed))) {
      throw new Error(tr("error.invalidDue", { input: trimmed }));
    }
    const year = Number(isoDateTimeMatch[1]);
    const month = Number(isoDateTimeMatch[2]);
    const day = Number(isoDateTimeMatch[3]);
    const hours = Number(isoDateTimeMatch[4]);
    const minutes = Number(isoDateTimeMatch[5]);
    const seconds = isoDateTimeMatch[6] !== void 0 ? Number(isoDateTimeMatch[6]) : 0;
    const offsetHours = isoDateTimeMatch[8] !== void 0 ? Number(isoDateTimeMatch[8]) : 0;
    const offsetMinutes = isoDateTimeMatch[9] !== void 0 ? Number(isoDateTimeMatch[9]) : 0;
    if (!isValidCalendarDate(year, month, day) || hours < 0 || hours > 23 || minutes < 0 || minutes > 59 || seconds < 0 || seconds > 59 || offsetHours > 23 || offsetMinutes > 59) {
      throw new Error(tr("error.invalidDue", { input: trimmed }));
    }
    return trimmed;
  }
  function parseTimestampInTimeZone(raw, options) {
    const trimmed = raw.trim();
    if (!isValidIsoTimestamp(trimmed)) {
      return Number.NaN;
    }
    const tz = options?.timeZone?.trim();
    if (!tz || tz === DEFAULT_TIME_ZONE) {
      return Date.parse(trimmed);
    }
    if (/(?:Z|[+-]\d{2}:?\d{2})$/i.test(trimmed)) {
      return Date.parse(trimmed);
    }
    const match = trimmed.match(
      /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?$/
    );
    if (!match) {
      return Date.parse(trimmed);
    }
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const hours = Number(match[4]);
    const minutes = Number(match[5]);
    const seconds = match[6] !== void 0 ? Number(match[6]) : 0;
    const ms = match[7] !== void 0 ? Number(match[7].slice(0, 3).padEnd(3, "0")) : 0;
    if (!isValidCalendarDate(year, month, day) || hours < 0 || hours > 23 || minutes < 0 || minutes > 59 || seconds < 0 || seconds > 59) {
      return Number.NaN;
    }
    const normalizedOptions = { ...options, timeZone: tz };
    const targetWallUtc = Date.UTC(year, month - 1, day, hours, minutes, seconds, ms);
    let instantMs = targetWallUtc;
    const seen = /* @__PURE__ */ new Set();
    for (let i = 0; i < 4; i++) {
      seen.add(instantMs);
      const parts = getDateParts(new Date(instantMs), normalizedOptions);
      const actualWallUtc = Date.UTC(
        parts.year,
        parts.month - 1,
        parts.day,
        parts.hours,
        parts.minutes,
        seconds,
        ms
      );
      const diff = targetWallUtc - actualWallUtc;
      if (diff === 0) {
        break;
      }
      const nextMs = instantMs + diff;
      if (seen.has(nextMs)) {
        instantMs = Math.max(instantMs, nextMs);
        break;
      }
      instantMs = nextMs;
    }
    return instantMs;
  }

  // src/core/types.ts
  function isExternalTask(task) {
    return Boolean(task.readOnly || task.externalPath !== void 0);
  }
  function normalizeExternalNotePath(externalPath) {
    return externalPath.trim().replace(/\\/g, "/").replace(/^\/+/, "");
  }
  function getExternalNoteLinkTarget(task) {
    if (!isExternalTask(task) || !task.externalPath) {
      return void 0;
    }
    const clean = normalizeExternalNotePath(task.externalPath).replace(/\.md$/i, "");
    if (!clean || /[|\[\]#\r\n]/.test(clean)) {
      return void 0;
    }
    return clean;
  }
  function getTaskLinkTarget(task) {
    return getExternalNoteLinkTarget(task) ?? task.id;
  }
  function buildExternalTaskId(externalPath) {
    const normalized = externalPath.replace(/\\/g, "/").replace(/^[\s/]+/, "").trimEnd();
    let hash = 2166136261;
    for (let i = 0; i < normalized.length; i++) {
      hash ^= normalized.charCodeAt(i);
      hash = Math.imul(hash, 16777619) >>> 0;
    }
    const hashHex = hash.toString(16).padStart(8, "0");
    const baseName = normalized.split("/").pop()?.replace(/\.md$/i, "") ?? "note";
    const slug = sanitizeSlug(baseName) || "note";
    return `ext-${hashHex}-${slug}`;
  }
  function cloneTaskNode(task) {
    const cloned = {
      ...task,
      links: [...task.links]
    };
    if (task.extraFrontmatter && task.extraFrontmatter.length > 0) {
      cloned.extraFrontmatter = [...task.extraFrontmatter];
    } else {
      delete cloned.extraFrontmatter;
    }
    return cloned;
  }
  var DEFAULT_DURATION_MINUTES = 30;
  var DURATION_STEPS_MINUTES = [
    0,
    1,
    2,
    5,
    10,
    15,
    20,
    25,
    30,
    45,
    50,
    60,
    90,
    120,
    180,
    240,
    300
  ];
  var DURATION_OVERFLOW_STEP = 60;
  var MAX_DURATION_MINUTES = 1440;
  function stepDurationUp(currentMinutes) {
    if (Number.isNaN(currentMinutes)) {
      return DURATION_STEPS_MINUTES[0];
    }
    for (const step of DURATION_STEPS_MINUTES) {
      if (step > currentMinutes) {
        return step;
      }
    }
    const last = DURATION_STEPS_MINUTES[DURATION_STEPS_MINUTES.length - 1];
    const next = currentMinutes >= last ? currentMinutes + DURATION_OVERFLOW_STEP : last + DURATION_OVERFLOW_STEP;
    return Math.min(next, MAX_DURATION_MINUTES);
  }
  function stepDurationDown(currentMinutes) {
    if (Number.isNaN(currentMinutes)) {
      return DURATION_STEPS_MINUTES[0];
    }
    const last = DURATION_STEPS_MINUTES[DURATION_STEPS_MINUTES.length - 1];
    if (currentMinutes > last + DURATION_OVERFLOW_STEP) {
      return Math.min(currentMinutes - DURATION_OVERFLOW_STEP, MAX_DURATION_MINUTES);
    }
    for (let i = DURATION_STEPS_MINUTES.length - 1; i >= 0; i--) {
      const step = DURATION_STEPS_MINUTES[i];
      if (step < currentMinutes) {
        return step;
      }
    }
    return DURATION_STEPS_MINUTES[0];
  }
  var SLUG_MAX_LENGTH = 60;
  var RANDOM_ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";
  function sanitizeSlug(rawText) {
    const normalized = rawText.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, SLUG_MAX_LENGTH).replace(/-+$/g, "");
    return normalized.length > 0 ? normalized : "untitled";
  }
  function pad22(value) {
    return String(value).padStart(2, "0");
  }
  function generateRandomSuffix(length = 4, randomFn = Math.random) {
    let result = "";
    for (let i = 0; i < length; i++) {
      const idx = Math.floor(randomFn() * RANDOM_ALPHABET.length) % RANDOM_ALPHABET.length;
      result += RANDOM_ALPHABET[idx];
    }
    return result;
  }
  function generateTaskId(rawText, timestamp, suffix, timeOptions) {
    const parts = getDateParts(timestamp, timeOptions);
    const yyyy = String(parts.year);
    const mm = pad22(parts.month);
    const dd = pad22(parts.day);
    const hh = pad22(parts.hours);
    const min = pad22(parts.minutes);
    const code = suffix ?? generateRandomSuffix(4);
    const slug = sanitizeSlug(rawText);
    return `${yyyy}-${mm}-${dd}-${hh}${min}-${code}-${slug}`;
  }
  var RESERVED_MANAGED_FILENAMES = /* @__PURE__ */ new Set([
    "stream-and-stones.md",
    ".stream-and-stones.json",
    "agenda-history.md"
  ]);
  function isSafeManagedTaskId(id) {
    if (typeof id !== "string") {
      return false;
    }
    const trimmed = id.trim();
    if (trimmed.length === 0 || trimmed !== id) {
      return false;
    }
    if (trimmed.startsWith(".") || /[/\\\x00-\x1f\x7f[\]|#]/.test(trimmed)) {
      return false;
    }
    return !RESERVED_MANAGED_FILENAMES.has(toFilename(trimmed).toLowerCase());
  }
  function toFilename(taskId) {
    return taskId.endsWith(".md") ? taskId : `${taskId}.md`;
  }
  function normalizeDuration(duration) {
    if (duration === void 0 || !Number.isFinite(duration) || duration < 0) {
      return DEFAULT_DURATION_MINUTES;
    }
    return duration;
  }

  // src/core/graph.ts
  function toTaskMap(tasks) {
    if (tasks instanceof Map) {
      return tasks;
    }
    const map = /* @__PURE__ */ new Map();
    for (const task of tasks) {
      map.set(task.id, task);
    }
    return map;
  }
  function normalizeExternalLinkKey(raw) {
    return normalizeExternalNotePath(raw).replace(/\.md$/i, "");
  }
  function upsertIndexedTaskEntry(map, key, task, order) {
    const existing = map.get(key);
    if (!existing || existing.task.status !== "todo" && task.status === "todo") {
      map.set(key, { task, order });
    }
  }
  function indexSingleTask(task, order, byExactExternalPath, byLowerExternalPath, byExactTitle, byLowerTitle) {
    if (isExternalTask(task) && task.externalPath) {
      const extKey = normalizeExternalLinkKey(task.externalPath);
      if (extKey.length > 0) {
        upsertIndexedTaskEntry(byExactExternalPath, extKey, task, order);
        upsertIndexedTaskEntry(byLowerExternalPath, extKey.toLowerCase(), task, order);
      }
    }
    upsertIndexedTaskEntry(byExactTitle, task.title, task, order);
    upsertIndexedTaskEntry(byLowerTitle, task.title.toLowerCase(), task, order);
  }
  function createIncrementalTaskLinkIndex(taskMap) {
    const byExactExternalPath = /* @__PURE__ */ new Map();
    const byLowerExternalPath = /* @__PURE__ */ new Map();
    const byExactTitle = /* @__PURE__ */ new Map();
    const byLowerTitle = /* @__PURE__ */ new Map();
    let order = 0;
    for (const task of taskMap.values()) {
      indexSingleTask(
        task,
        order++,
        byExactExternalPath,
        byLowerExternalPath,
        byExactTitle,
        byLowerTitle
      );
    }
    const index = {
      byId: taskMap,
      byExactExternalPath,
      byLowerExternalPath,
      byExactTitle,
      byLowerTitle
    };
    return {
      index,
      add(task) {
        indexSingleTask(
          task,
          order++,
          byExactExternalPath,
          byLowerExternalPath,
          byExactTitle,
          byLowerTitle
        );
      }
    };
  }
  function buildTaskLinkIndex(taskMap) {
    return createIncrementalTaskLinkIndex(taskMap).index;
  }
  function pickHigherScoredCandidate(a, b) {
    if (!a) return b?.task;
    if (!b) return a.task;
    const aTodo = a.task.status === "todo" ? 1 : 0;
    const bTodo = b.task.status === "todo" ? 1 : 0;
    if (aTodo !== bTodo) {
      return aTodo > bTodo ? a.task : b.task;
    }
    return a.order <= b.order ? a.task : b.task;
  }
  function scoreFallbackMatch(exactMatch, status) {
    return (exactMatch ? 2 : 0) + (status === "todo" ? 1 : 0) + 1;
  }
  function resolveLinkedTask(link, taskMap, linkIndex) {
    const direct = taskMap.get(link);
    if (direct) {
      return direct;
    }
    let candidate = link.trim();
    const slashIdx = candidate.lastIndexOf("/");
    if (slashIdx !== -1) {
      candidate = candidate.slice(slashIdx + 1);
    }
    if (candidate.toLowerCase().endsWith(".md")) {
      candidate = candidate.slice(0, -3);
    }
    if (candidate.length > 0 && candidate !== link) {
      const byStrippedId = taskMap.get(candidate);
      if (byStrippedId) {
        return byStrippedId;
      }
    }
    const normalizedExtQuery = normalizeExternalLinkKey(link);
    const lowerExtQuery = normalizedExtQuery.toLowerCase();
    const trimmedLink = link.trim();
    const trimmedCandidate = candidate.trim();
    const lowerLink = trimmedLink.toLowerCase();
    const lowerCandidate = trimmedCandidate.toLowerCase();
    if (linkIndex) {
      if (normalizedExtQuery.length > 0) {
        const exactExt = linkIndex.byExactExternalPath.get(normalizedExtQuery);
        if (exactExt) {
          return exactExt.task;
        }
        const ciExt = linkIndex.byLowerExternalPath.get(lowerExtQuery);
        if (ciExt) {
          return ciExt.task;
        }
      }
      const exactA = trimmedLink.length > 0 ? linkIndex.byExactTitle.get(trimmedLink) : void 0;
      const exactB = trimmedCandidate.length > 0 && trimmedCandidate !== trimmedLink ? linkIndex.byExactTitle.get(trimmedCandidate) : void 0;
      const exactMatch = pickHigherScoredCandidate(exactA, exactB);
      if (exactMatch) {
        return exactMatch;
      }
      const ciA = lowerLink.length > 0 ? linkIndex.byLowerTitle.get(lowerLink) : void 0;
      const ciB = lowerCandidate.length > 0 && lowerCandidate !== lowerLink ? linkIndex.byLowerTitle.get(lowerCandidate) : void 0;
      return pickHigherScoredCandidate(ciA, ciB);
    }
    if (normalizedExtQuery.length > 0 || lowerLink.length > 0 || lowerCandidate.length > 0) {
      let bestExtTask;
      let bestExtScore = 0;
      let bestTitleTask;
      let bestTitleScore = 0;
      for (const task of taskMap.values()) {
        if (normalizedExtQuery.length > 0 && isExternalTask(task) && task.externalPath) {
          const extKey = normalizeExternalLinkKey(task.externalPath);
          if (extKey.length > 0) {
            const exactExtMatch = extKey === normalizedExtQuery;
            const ciExtMatch = extKey.toLowerCase() === lowerExtQuery;
            if (exactExtMatch || ciExtMatch) {
              const extScore = scoreFallbackMatch(exactExtMatch, task.status);
              if (extScore > bestExtScore) {
                bestExtScore = extScore;
                bestExtTask = task;
                if (bestExtScore === 4) {
                  return bestExtTask;
                }
              }
            }
          }
        }
        const exactMatch = task.title === trimmedLink || trimmedCandidate.length > 0 && task.title === trimmedCandidate;
        const lowerTitle = task.title.toLowerCase();
        const ciMatch = lowerTitle === lowerLink || lowerCandidate.length > 0 && lowerTitle === lowerCandidate;
        if (!exactMatch && !ciMatch) {
          continue;
        }
        const score = scoreFallbackMatch(exactMatch, task.status);
        if (score > bestTitleScore) {
          bestTitleScore = score;
          bestTitleTask = task;
        }
      }
      if (bestExtTask) {
        return bestExtTask;
      }
      if (bestTitleTask) {
        return bestTitleTask;
      }
    }
    return void 0;
  }
  function calculateRollupSummary(rootId, tasks, linkIndex, excludeIds) {
    const taskMap = toTaskMap(tasks);
    const root = taskMap.get(rootId);
    if (!root) {
      return { rollupMinutes: 0, linkedTodoCount: 0, descendants: [] };
    }
    let total = normalizeDuration(root.duration);
    const visited = /* @__PURE__ */ new Set([root.id]);
    if (excludeIds) {
      for (const excludedId of excludeIds) {
        visited.add(excludedId);
      }
    }
    const descendants = [];
    const queue = [...root.links];
    let activeIndex = linkIndex;
    let head = 0;
    while (head < queue.length) {
      const rawLink = queue[head++];
      if (!activeIndex && !taskMap.has(rawLink)) {
        activeIndex = buildTaskLinkIndex(taskMap);
      }
      const node = resolveLinkedTask(rawLink, taskMap, activeIndex);
      if (!node) {
        continue;
      }
      if (visited.has(node.id)) {
        continue;
      }
      visited.add(node.id);
      if (node.status !== "todo") {
        continue;
      }
      total += normalizeDuration(node.duration);
      descendants.push(node.id);
      for (const nextLink of node.links) {
        queue.push(nextLink);
      }
    }
    return {
      rollupMinutes: total,
      linkedTodoCount: descendants.length,
      descendants
    };
  }
  function collectReachableTaskIds(startIds, tasks, linkIndex) {
    const taskMap = toTaskMap(tasks);
    const visited = /* @__PURE__ */ new Set();
    const queue = [];
    for (const startId of startIds) {
      if (visited.has(startId)) {
        continue;
      }
      visited.add(startId);
      const startTask = taskMap.get(startId);
      if (startTask && startTask.links.length > 0) {
        for (const link of startTask.links) {
          queue.push(link);
        }
      }
    }
    let activeIndex = linkIndex;
    let head = 0;
    while (head < queue.length) {
      const rawLink = queue[head++];
      if (!activeIndex && !taskMap.has(rawLink)) {
        activeIndex = buildTaskLinkIndex(taskMap);
      }
      const node = resolveLinkedTask(rawLink, taskMap, activeIndex);
      if (!node || visited.has(node.id)) {
        continue;
      }
      visited.add(node.id);
      for (const nextLink of node.links) {
        queue.push(nextLink);
      }
    }
    return visited;
  }

  // src/core/parser.ts
  var CODE_FENCE_REGEX = /^[ \t]*(`{3,}|~{3,})(.*)$/;
  function findWikilinks(text) {
    const matches = [];
    let i = 0;
    while (i < text.length) {
      const open = text.indexOf("[[", i);
      if (open === -1) {
        break;
      }
      let j = open + 2;
      let bracketDepth = 0;
      let closedAt = -1;
      let nestedOpen = -1;
      while (j < text.length) {
        const ch = text[j];
        if (ch === "\r" || ch === "\n") {
          break;
        }
        if (ch === "[" && text[j + 1] === "[") {
          nestedOpen = j;
          break;
        }
        if (ch === "[") {
          bracketDepth++;
          j++;
          continue;
        }
        if (ch === "]") {
          if (bracketDepth > 0) {
            if (text[j + 1] === "]" && text[j + 2] !== "]") {
              closedAt = j;
              break;
            }
            bracketDepth--;
            j++;
            continue;
          }
          if (text[j + 1] === "]") {
            closedAt = j;
            break;
          }
        }
        j++;
      }
      if (nestedOpen !== -1) {
        i = nestedOpen;
        continue;
      }
      if (closedAt !== -1 && closedAt > open + 2) {
        const end = closedAt + 2;
        matches.push({
          start: open,
          end,
          full: text.slice(open, end),
          inner: text.slice(open + 2, closedAt)
        });
        i = end;
      } else {
        i = open + 2;
      }
    }
    return matches;
  }
  function hasWikilink(text) {
    return text.includes("[[") && findWikilinks(text).length > 0;
  }
  function replaceWikilinks(text, replacer) {
    if (!text.includes("[[")) {
      return text;
    }
    const matches = findWikilinks(text);
    if (matches.length === 0) {
      return text;
    }
    let out = "";
    let cursor = 0;
    for (const m of matches) {
      out += text.slice(cursor, m.start);
      out += replacer(m.full, m.inner);
      cursor = m.end;
    }
    out += text.slice(cursor);
    return out;
  }
  function sanitizeWikilinkAlias(alias) {
    let clean = alias.replace(/[\r\n]+/g, " ").trim();
    while (clean.includes("[[")) {
      clean = clean.replace(/\[\[/g, "[");
    }
    while (clean.includes("]]")) {
      clean = clean.replace(/\]\]/g, "]");
    }
    if (clean.endsWith("]")) {
      let depth = 0;
      for (let i = 0; i < clean.length - 1; i++) {
        const ch = clean[i];
        if (ch === "[") {
          depth++;
        } else if (ch === "]" && depth > 0) {
          depth--;
        }
      }
      if (depth === 0) {
        clean = `${clean.slice(0, -1)})`;
      }
    }
    return clean;
  }
  function extractWikilinks(markdownBody) {
    const seen = /* @__PURE__ */ new Set();
    const links = [];
    let openFenceChar = null;
    let openFenceLen = 0;
    for (const line of markdownBody.split(/\r?\n/)) {
      const fenceMatch = CODE_FENCE_REGEX.exec(line);
      if (fenceMatch) {
        const marker = fenceMatch[1];
        const rest = (fenceMatch[2] ?? "").trim();
        const ch = marker[0];
        if (openFenceChar === null) {
          if (ch === "`" && rest.includes("`")) {
          } else {
            openFenceChar = ch;
            openFenceLen = marker.length;
            continue;
          }
        } else if (ch === openFenceChar && marker.length >= openFenceLen && rest.length === 0) {
          openFenceChar = null;
          openFenceLen = 0;
          continue;
        }
      }
      if (openFenceChar !== null || !line.includes("[[")) {
        continue;
      }
      for (const match of findWikilinks(line)) {
        const raw = match.inner;
        if (!raw) {
          continue;
        }
        const withoutAlias = raw.split("|")[0] ?? "";
        const target = (withoutAlias.split("#")[0] ?? "").trim();
        if (target.length > 0 && !seen.has(target)) {
          seen.add(target);
          links.push(target);
        }
      }
    }
    return links;
  }
  function normalizeLinkTarget(raw) {
    const trimmed = raw.trim();
    const inner = trimmed.startsWith("[[") && trimmed.endsWith("]]") ? trimmed.slice(2, -2) : trimmed;
    const withoutAlias = inner.split("|")[0] ?? "";
    return (withoutAlias.split("#")[0] ?? "").trim();
  }
  function deduplicate(items) {
    const seen = /* @__PURE__ */ new Set();
    const result = [];
    for (const item of items) {
      const target = normalizeLinkTarget(item);
      if (target.length > 0 && !seen.has(target)) {
        seen.add(target);
        result.push(target);
      }
    }
    return result;
  }
  function unquoteYamlString(raw) {
    const trimmed = raw.trim();
    if (trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2) {
      return trimmed.slice(1, -1).replace(/\\([\\nrt"])/g, (_match, ch) => {
        if (ch === "n") return "\n";
        if (ch === "r") return "\r";
        if (ch === "t") return "	";
        return ch;
      });
    }
    if (trimmed.startsWith("'") && trimmed.endsWith("'") && trimmed.length >= 2) {
      return trimmed.slice(1, -1).replace(/''/g, "'");
    }
    return trimmed;
  }
  function stripInlineComment(raw) {
    let inDouble = false;
    let inSingle = false;
    let tokenStart = true;
    for (let i = 0; i < raw.length; i++) {
      const ch = raw[i];
      if (inDouble) {
        if (ch === "\\" && i + 1 < raw.length) {
          i++;
          continue;
        }
        if (ch === '"') {
          inDouble = false;
          tokenStart = false;
        }
        continue;
      }
      if (inSingle) {
        if (ch === "'" && raw[i + 1] === "'") {
          i++;
          continue;
        }
        if (ch === "'") {
          inSingle = false;
          tokenStart = false;
        }
        continue;
      }
      if (ch === '"' && tokenStart) {
        inDouble = true;
        tokenStart = false;
      } else if (ch === "'" && tokenStart) {
        inSingle = true;
        tokenStart = false;
      } else if (ch === "#" && (i === 0 || raw[i - 1] === " " || raw[i - 1] === "	")) {
        return raw.slice(0, i).trim();
      } else if (ch === "[" || ch === ",") {
        tokenStart = true;
      } else if (ch !== " " && ch !== "	") {
        tokenStart = false;
      }
    }
    return raw.trim();
  }
  function parseInlineArray(raw) {
    const inner = raw.slice(1, -1).trim();
    if (inner.length === 0) {
      return [];
    }
    const items = [];
    let current = "";
    let inDouble = false;
    let inSingle = false;
    for (let i = 0; i < inner.length; i++) {
      const ch = inner[i];
      if (inDouble) {
        if (ch === "\\" && i + 1 < inner.length) {
          current += ch + inner[i + 1];
          i++;
          continue;
        }
        if (ch === '"') {
          inDouble = false;
        }
        current += ch;
        continue;
      }
      if (inSingle) {
        if (ch === "'" && inner[i + 1] === "'") {
          current += "''";
          i++;
          continue;
        }
        if (ch === "'") {
          inSingle = false;
        }
        current += ch;
        continue;
      }
      if (ch === '"' && current.trim().length === 0) {
        inDouble = true;
        current += ch;
      } else if (ch === "'" && current.trim().length === 0) {
        inSingle = true;
        current += ch;
      } else if (ch === ",") {
        const value = unquoteYamlString(current);
        if (value.length > 0) {
          items.push(value);
        }
        current = "";
      } else {
        current += ch;
      }
    }
    const tail = unquoteYamlString(current);
    if (tail.length > 0) {
      items.push(tail);
    }
    return items;
  }
  var CORE_FRONTMATTER_KEYS = /* @__PURE__ */ new Set([
    "id",
    "title",
    "status",
    "anchored",
    "due",
    "completedAt",
    "duration",
    "links"
  ]);
  function parseOptionalIsoTimestampField(rawField, fieldName, strict) {
    if (typeof rawField !== "string") {
      return void 0;
    }
    const unquoted = unquoteYamlString(rawField);
    const lower = unquoted.toLowerCase();
    if (unquoted.length === 0 || lower === "null" || lower === "~") {
      return void 0;
    }
    if (!isValidIsoTimestamp(unquoted)) {
      if (strict) {
        throw new Error(`Frontmatter field "${fieldName}" is not a valid ISO timestamp: "${unquoted}".`);
      }
      return void 0;
    }
    return unquoted;
  }
  function parseYamlBlock(yamlText) {
    const lines = yamlText.split(/\r?\n/);
    const fields = {};
    const extraLines = [];
    let currentKey = null;
    let currentListKey = null;
    let currentExtraList = false;
    for (let i = 0; i < lines.length; i++) {
      const rawLine = lines[i];
      const trimmed = rawLine.trim();
      const isIndented = /^[ \t]+/.test(rawLine);
      if (trimmed.length === 0) {
        if (currentKey !== null && !CORE_FRONTMATTER_KEYS.has(currentKey)) {
          let hasIndentedContinuation = false;
          for (let j = i + 1; j < lines.length; j++) {
            const lookahead = lines[j];
            if (lookahead.trim().length === 0) {
              continue;
            }
            hasIndentedContinuation = /^[ \t]+/.test(lookahead);
            break;
          }
          if (hasIndentedContinuation) {
            extraLines.push(rawLine);
            continue;
          }
        }
        currentKey = null;
        currentListKey = null;
        currentExtraList = false;
        continue;
      }
      if (!isIndented && trimmed.startsWith("#")) {
        continue;
      }
      if (isIndented) {
        if (currentKey !== null && !CORE_FRONTMATTER_KEYS.has(currentKey)) {
          extraLines.push(rawLine);
          continue;
        }
        if (trimmed.startsWith("#")) {
          continue;
        }
        if (currentListKey !== null && /^\s*-(?:\s+.*)?$/.test(rawLine)) {
          const afterDash = rawLine.replace(/^\s*-(?:\s+|$)/, "");
          const itemText = stripInlineComment(afterDash);
          const list = fields[currentListKey];
          if (Array.isArray(list) && itemText.length > 0) {
            list.push(unquoteYamlString(itemText));
          }
          continue;
        }
        throw new Error(`Invalid YAML frontmatter line: "${rawLine}"`);
      }
      if (/^\s*-(?:\s+.*)?$/.test(rawLine)) {
        if (currentListKey !== null) {
          const afterDash = rawLine.replace(/^\s*-(?:\s+|$)/, "");
          const itemText = stripInlineComment(afterDash);
          const list = fields[currentListKey];
          if (Array.isArray(list) && itemText.length > 0) {
            list.push(unquoteYamlString(itemText));
          }
          continue;
        }
        if (currentExtraList) {
          extraLines.push(rawLine);
          continue;
        }
      }
      currentListKey = null;
      currentExtraList = false;
      const colonIdx = rawLine.indexOf(":");
      if (colonIdx === -1) {
        throw new Error(`Invalid YAML frontmatter line: "${rawLine}"`);
      }
      const key = rawLine.slice(0, colonIdx).trim();
      currentKey = key;
      if (!CORE_FRONTMATTER_KEYS.has(key)) {
        extraLines.push(rawLine);
        currentExtraList = stripInlineComment(rawLine.slice(colonIdx + 1)) === "";
        continue;
      }
      const rawValue = stripInlineComment(rawLine.slice(colonIdx + 1));
      if (key === "links") {
        if (rawValue === "") {
          fields[key] = [];
          currentListKey = key;
        } else if (rawValue.startsWith("[") && rawValue.endsWith("]")) {
          fields[key] = parseInlineArray(rawValue);
        } else {
          fields[key] = rawValue;
        }
      } else {
        fields[key] = rawValue;
      }
    }
    return { fields, extraLines };
  }
  function parseBoolean(value, field) {
    if (Array.isArray(value) && value.length === 0) {
      return false;
    }
    if (typeof value !== "string") {
      throw new Error(`Frontmatter field "${field}" must be a boolean.`);
    }
    const unquoted = unquoteYamlString(value);
    const lower = unquoted.toLowerCase();
    if (lower === "" || lower === "null" || lower === "~") {
      return false;
    }
    if (lower === "true") {
      return true;
    }
    if (lower === "false") {
      return false;
    }
    throw new Error(`Frontmatter field "${field}" must be "true" or "false", got "${unquoted}".`);
  }
  function parseStatus(value) {
    if (typeof value !== "string") {
      throw new Error('Frontmatter field "status" is required.');
    }
    const unquoted = unquoteYamlString(value);
    const lower = unquoted.toLowerCase();
    if (lower === "todo" || lower === "done") {
      return lower;
    }
    throw new Error(`Frontmatter field "status" must be "todo" or "done", got "${unquoted}".`);
  }
  function parseTaskMarkdown(markdown) {
    const cleanMarkdown = markdown.charCodeAt(0) === 65279 ? markdown.slice(1) : markdown;
    const match = cleanMarkdown.match(
      /^---[ \t]*\r?\n(?:---[ \t]*(?:\r?\n|$)|([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$))([\s\S]*)$/
    );
    if (!match) {
      throw new Error('Markdown content is missing valid YAML frontmatter delimited by "---".');
    }
    const yamlText = match[1] ?? "";
    const body = (match[2] ?? "").replace(/^\r?\n/, "");
    const { fields, extraLines } = parseYamlBlock(yamlText);
    if (typeof fields.id !== "string" || unquoteYamlString(fields.id).length === 0) {
      throw new Error('Frontmatter field "id" is required.');
    }
    if (typeof fields.title !== "string" || unquoteYamlString(fields.title).length === 0) {
      throw new Error('Frontmatter field "title" is required.');
    }
    const id = unquoteYamlString(fields.id);
    const title = unquoteYamlString(fields.title);
    const status = parseStatus(fields.status);
    const anchored = fields.anchored === void 0 ? false : parseBoolean(fields.anchored, "anchored");
    const due = parseOptionalIsoTimestampField(fields.due, "due", true);
    if (anchored && !due) {
      throw new Error(`Frontmatter field "due" is required when "anchored" is true (task "${id}").`);
    }
    const completedAt = parseOptionalIsoTimestampField(fields.completedAt, "completedAt", true);
    let duration = DEFAULT_DURATION_MINUTES;
    if (typeof fields.duration === "string" && fields.duration.length > 0) {
      const rawDuration = unquoteYamlString(fields.duration).trim();
      const lowerDuration = rawDuration.toLowerCase();
      if (rawDuration.length > 0 && lowerDuration !== "null" && lowerDuration !== "~") {
        const parsedDuration = Number(rawDuration);
        if (!Number.isFinite(parsedDuration) || parsedDuration < 0) {
          throw new Error(`Frontmatter field "duration" must be a non-negative number (>= 0), got "${fields.duration}".`);
        }
        duration = parsedDuration;
      }
    }
    const bodyLinks = extractWikilinks(body);
    const frontmatterLinks = Array.isArray(fields.links) ? deduplicate(fields.links) : [];
    const links = deduplicate([...bodyLinks, ...frontmatterLinks]);
    const node = {
      id,
      title,
      status,
      anchored,
      duration,
      links,
      body
    };
    if (due !== void 0) {
      node.due = due;
    }
    if (completedAt !== void 0) {
      node.completedAt = completedAt;
    }
    if (extraLines.length > 0) {
      node.extraFrontmatter = extraLines;
    }
    return node;
  }
  function parseSemiPreparedTaskMarkdown(markdown, options) {
    try {
      const task = parseTaskMarkdown(markdown);
      return { task, upgraded: false };
    } catch {
    }
    const cleanMarkdown = markdown.charCodeAt(0) === 65279 ? markdown.slice(1) : markdown;
    const match = cleanMarkdown.match(
      /^---[ \t]*\r?\n(?:---[ \t]*(?:\r?\n|$)|([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$))([\s\S]*)$/
    );
    let fields = {};
    let extraLines = [];
    let rawBody = cleanMarkdown.replace(/^\r?\n/, "");
    if (match) {
      rawBody = (match[2] ?? "").replace(/^\r?\n/, "");
      if (match[1] !== void 0) {
        try {
          const parsedYaml = parseYamlBlock(match[1]);
          fields = parsedYaml.fields;
          extraLines = parsedYaml.extraLines;
        } catch {
          fields = {};
          extraLines = [];
        }
      }
    }
    let title = "";
    if (typeof fields.title === "string") {
      title = unquoteYamlString(fields.title).trim();
    }
    if (title.length === 0) {
      const headingMatch = rawBody.match(/^[ \t]*#[ \t]+(.+?)[ \t]*$/m);
      if (headingMatch?.[1]) {
        title = headingMatch[1].trim();
      }
    }
    if (title.length === 0) {
      title = options.fallbackTitle.trim() || "Untitled";
    }
    let id = "";
    if (typeof fields.id === "string") {
      const candidate = unquoteYamlString(fields.id).trim();
      if (isSafeManagedTaskId(candidate)) {
        id = candidate;
      }
    }
    if (id.length === 0 && options.preferredId) {
      const candidate = options.preferredId.trim();
      if (isSafeManagedTaskId(candidate)) {
        id = candidate;
      }
    }
    if (id.length === 0) {
      id = options.allocateId(title);
    }
    let status = options.defaultStatus ?? "todo";
    try {
      if (fields.status !== void 0) {
        status = parseStatus(fields.status);
      }
    } catch {
      status = options.defaultStatus ?? "todo";
    }
    let duration = options.defaultDurationMinutes !== void 0 && Number.isFinite(options.defaultDurationMinutes) && options.defaultDurationMinutes >= 0 ? Math.round(options.defaultDurationMinutes) : DEFAULT_DURATION_MINUTES;
    if (typeof fields.duration === "string" && fields.duration.length > 0) {
      const rawDuration = unquoteYamlString(fields.duration).trim();
      const lowerDuration = rawDuration.toLowerCase();
      if (rawDuration.length > 0 && lowerDuration !== "null" && lowerDuration !== "~") {
        const parsedDuration = Number(rawDuration);
        if (Number.isFinite(parsedDuration) && parsedDuration >= 0) {
          duration = Math.round(parsedDuration);
        }
      }
    }
    let anchored = false;
    let due;
    try {
      if (fields.anchored !== void 0) {
        anchored = parseBoolean(fields.anchored, "anchored");
      }
      due = parseOptionalIsoTimestampField(fields.due, "due", false);
      if (anchored && !due) {
        anchored = false;
      }
    } catch {
      anchored = false;
      due = void 0;
    }
    const completedAt = parseOptionalIsoTimestampField(fields.completedAt, "completedAt", false);
    const body = rawBody.trim().length > 0 ? rawBody : `# ${title}
`;
    const bodyLinks = extractWikilinks(body);
    const frontmatterLinks = Array.isArray(fields.links) ? deduplicate(fields.links) : [];
    const links = deduplicate([...bodyLinks, ...frontmatterLinks]);
    const node = {
      id,
      title,
      status,
      anchored,
      duration,
      links,
      body
    };
    if (due !== void 0) {
      node.due = due;
    }
    if (completedAt !== void 0) {
      node.completedAt = completedAt;
    }
    if (extraLines.length > 0) {
      node.extraFrontmatter = extraLines;
    }
    return { task: node, upgraded: true };
  }
  function escapeYamlString(value) {
    return value.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\r/g, "\\r").replace(/\n/g, "\\n").replace(/\t/g, "\\t");
  }
  function serializeTaskMarkdown(task) {
    if (task.anchored && !task.due) {
      throw new Error(`Cannot serialize anchored task "${task.id}" without a "due" timestamp.`);
    }
    if (task.status !== "todo" && task.status !== "done") {
      throw new Error(`Invalid status "${String(task.status)}" on task "${task.id}".`);
    }
    const body = task.body !== void 0 && task.body.length > 0 ? task.body : `# ${task.title}
`;
    const bodyLinks = extractWikilinks(body);
    const rawLinks = task.body === void 0 ? task.links.length > 0 ? task.links : bodyLinks : task.links;
    const effectiveLinks = deduplicate(rawLinks).filter((link) => link !== task.id);
    const lines = [
      "---",
      `id: "${escapeYamlString(task.id)}"`,
      `title: "${escapeYamlString(task.title)}"`,
      `status: ${task.status}`,
      `anchored: ${task.anchored}`
    ];
    if (task.due !== void 0) {
      lines.push(`due: "${escapeYamlString(task.due)}"`);
    }
    if (task.completedAt !== void 0) {
      lines.push(`completedAt: "${escapeYamlString(task.completedAt)}"`);
    }
    lines.push(`duration: ${task.duration}`);
    if (effectiveLinks.length === 0) {
      lines.push("links: []");
    } else {
      const serializedItems = effectiveLinks.map((link) => `"${escapeYamlString(link)}"`).join(", ");
      lines.push(`links: [${serializedItems}]`);
    }
    if (task.extraFrontmatter && task.extraFrontmatter.length > 0) {
      lines.push(...task.extraFrontmatter);
    }
    lines.push("---", "", body);
    return lines.join("\n");
  }

  // src/core/list-file.ts
  var AGENDA_EXPORT_FRONTMATTER_TYPE = "stream-and-stones-agenda";
  var LINK_LIST_FRONTMATTER_TYPE = "stream-and-stones-list";
  function buildAgendaExportFilename(date, subAgendaTitle, timeOptions) {
    const isoDate = formatLocalIsoDate(date, timeOptions);
    const trimmed = subAgendaTitle?.trim() ?? "";
    if (trimmed.length > 0) {
      return `agenda-${sanitizeSlug(trimmed)}-${isoDate}.md`;
    }
    return `agenda-${isoDate}.md`;
  }
  function buildAgendaSnapshotFilename(date, existingFilenames, timeOptions) {
    return buildAgendaTimestampedSnapshotFilename(date, existingFilenames, timeOptions);
  }
  function buildAgendaTimestampedSnapshotFilename(date, existingFilenames, timeOptions) {
    const isoDate = formatLocalIsoDate(date, timeOptions);
    const hhmmss = formatHHMMSS(date, timeOptions).replace(/:/g, "-");
    const base = `agenda-${isoDate}-${hhmmss}`;
    const existingSet = new Set(existingFilenames);
    if (!existingSet.has(`${base}.md`)) {
      return `${base}.md`;
    }
    let index = 1;
    while (existingSet.has(`${base}-${index}.md`)) {
      index++;
    }
    return `${base}-${index}.md`;
  }
  function formatLinkFileLoadStatus(result, params) {
    const translate = params.translate ?? t;
    const unresolved = result.unresolvedLinks.length;
    const skippedDone = result.skippedDoneIds?.length ?? 0;
    const empty = result.taskIds.length === 0;
    const notes = [];
    if (unresolved > 0) {
      notes.push(
        translate(empty ? "status.loadedFile.unresolvedHint" : "status.loadedFile.unresolved", {
          count: unresolved
        })
      );
    }
    if (skippedDone > 0) {
      notes.push(translate("status.loadedFile.skippedDone", { count: skippedDone }));
    }
    const suffix = notes.length > 0 ? ` (${notes.join("; ")})` : "";
    if (empty) {
      return {
        message: `${translate("status.loadedFileEmpty", { source: params.source, phase: params.phase })}${suffix}`,
        level: "warning"
      };
    }
    return {
      message: `${translate("status.loadedFile", {
        count: result.taskIds.length,
        source: params.source,
        phase: params.phase
      })}${suffix}`,
      level: "info"
    };
  }
  function unquoteScalar(raw) {
    const trimmed = raw.trim();
    if (trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2) {
      return trimmed.slice(1, -1).replace(/\\([\\nrt"])/g, (_match, ch) => {
        if (ch === "n") return "\n";
        if (ch === "r") return "\r";
        if (ch === "t") return "	";
        return ch;
      });
    }
    if (trimmed.startsWith("'") && trimmed.endsWith("'") && trimmed.length >= 2) {
      return trimmed.slice(1, -1).replace(/''/g, "'");
    }
    return trimmed;
  }
  function escapeYamlDoubleQuoted(value) {
    return value.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\r/g, "\\r").replace(/\n/g, "\\n").replace(/\t/g, "\\t");
  }
  function normalizeFrontmatterLink(raw) {
    const unquoted = unquoteScalar(raw).trim();
    const inner = unquoted.startsWith("[[") && unquoted.endsWith("]]") ? unquoted.slice(2, -2) : unquoted;
    const withoutAlias = inner.split("|")[0] ?? "";
    return (withoutAlias.split("#")[0] ?? "").trim();
  }
  var FRONTMATTER_REGEX = /^---[ \t]*\r?\n(?:---[ \t]*(?:\r?\n|$)|([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$))([\s\S]*)$/;
  function stripInlineYamlComment(raw) {
    let inDouble = false;
    let inSingle = false;
    let tokenStart = true;
    for (let i = 0; i < raw.length; i++) {
      const ch = raw[i];
      if (inDouble) {
        if (ch === "\\" && i + 1 < raw.length) {
          i++;
          continue;
        }
        if (ch === '"') {
          inDouble = false;
          tokenStart = false;
        }
        continue;
      }
      if (inSingle) {
        if (ch === "'" && raw[i + 1] === "'") {
          i++;
          continue;
        }
        if (ch === "'") {
          inSingle = false;
          tokenStart = false;
        }
        continue;
      }
      if (ch === '"' && tokenStart) {
        inDouble = true;
        tokenStart = false;
      } else if (ch === "'" && tokenStart) {
        inSingle = true;
        tokenStart = false;
      } else if (ch === "#" && (i === 0 || raw[i - 1] === " " || raw[i - 1] === "	")) {
        return raw.slice(0, i).trim();
      } else if (ch === "[" || ch === ",") {
        tokenStart = true;
      } else if (ch !== " " && ch !== "	") {
        tokenStart = false;
      }
    }
    return raw.trim();
  }
  function parseInlineYamlArray(raw) {
    const inner = raw.slice(1, -1).trim();
    if (inner.length === 0) {
      return [];
    }
    const items = [];
    let current = "";
    let inDouble = false;
    let inSingle = false;
    for (let i = 0; i < inner.length; i++) {
      const ch = inner[i];
      if (inDouble) {
        if (ch === "\\" && i + 1 < inner.length) {
          current += ch + inner[i + 1];
          i++;
          continue;
        }
        if (ch === '"') {
          inDouble = false;
        }
        current += ch;
        continue;
      }
      if (inSingle) {
        if (ch === "'" && inner[i + 1] === "'") {
          current += "''";
          i++;
          continue;
        }
        if (ch === "'") {
          inSingle = false;
        }
        current += ch;
        continue;
      }
      if (ch === '"' && current.trim().length === 0) {
        inDouble = true;
        current += ch;
      } else if (ch === "'" && current.trim().length === 0) {
        inSingle = true;
        current += ch;
      } else if (ch === ",") {
        const normalized = normalizeFrontmatterLink(current);
        if (normalized.length > 0) {
          items.push(normalized);
        }
        current = "";
      } else {
        current += ch;
      }
    }
    const tail = normalizeFrontmatterLink(current);
    if (tail.length > 0) {
      items.push(tail);
    }
    return items;
  }
  function parseFrontmatterMetadata(yamlText) {
    let type = null;
    let title = null;
    const links = [];
    let inLinksList = false;
    for (const rawLine of yamlText.split(/\r?\n/)) {
      const trimmed = rawLine.trim();
      if (trimmed.length === 0 || trimmed.startsWith("#")) {
        if (trimmed.length === 0) {
          inLinksList = false;
        }
        continue;
      }
      if (inLinksList && /^\s*-(?:\s+.*)?$/.test(rawLine)) {
        const itemRaw = stripInlineYamlComment(rawLine.replace(/^\s*-(?:\s+|$)/, ""));
        const item = normalizeFrontmatterLink(itemRaw);
        if (item.length > 0 && !links.includes(item)) {
          links.push(item);
        }
        continue;
      }
      if (/^[ \t]+/.test(rawLine)) {
        continue;
      }
      inLinksList = false;
      const colonIdx = rawLine.indexOf(":");
      if (colonIdx === -1) {
        continue;
      }
      const key = rawLine.slice(0, colonIdx).trim();
      const rawValue = stripInlineYamlComment(rawLine.slice(colonIdx + 1));
      if (key === "type") {
        type = unquoteScalar(rawValue);
      } else if (key === "title") {
        const parsed = unquoteScalar(rawValue);
        if (parsed.length > 0) {
          title = parsed;
        }
      } else if (key === "links") {
        if (rawValue === "") {
          inLinksList = true;
        } else if (rawValue.startsWith("[") && rawValue.endsWith("]")) {
          for (const normalized of parseInlineYamlArray(rawValue)) {
            if (normalized.length > 0 && !links.includes(normalized)) {
              links.push(normalized);
            }
          }
        }
      }
    }
    return { type, title, links };
  }
  function isAgendaExportMarkdown(markdown) {
    const clean = markdown.charCodeAt(0) === 65279 ? markdown.slice(1) : markdown;
    const match = clean.match(FRONTMATTER_REGEX);
    if (!match || match[1] === void 0) {
      return false;
    }
    const meta = parseFrontmatterMetadata(match[1]);
    return meta.type === AGENDA_EXPORT_FRONTMATTER_TYPE;
  }
  function isLinkListMarkdown(markdown) {
    const clean = markdown.charCodeAt(0) === 65279 ? markdown.slice(1) : markdown;
    const match = clean.match(FRONTMATTER_REGEX);
    if (!match || match[1] === void 0) {
      return false;
    }
    const meta = parseFrontmatterMetadata(match[1]);
    return meta.type === LINK_LIST_FRONTMATTER_TYPE;
  }
  function stripPathAndMdExtension(raw) {
    let candidate = raw.trim();
    const slashIdx = candidate.lastIndexOf("/");
    if (slashIdx !== -1) {
      candidate = candidate.slice(slashIdx + 1);
    }
    if (candidate.toLowerCase().endsWith(".md")) {
      candidate = candidate.slice(0, -3);
    }
    return candidate.trim();
  }
  function cleanPlainTodoText(raw) {
    return raw.replace(
      /\s+—\s+(?:\[[^\]]+\]\s+)*(?:\d{1,2}:\d{2}[–-]\d{1,2}:\d{2}\s+)?\(\d+m\)\s*$/,
      ""
    ).trim();
  }
  var PLAIN_CHECKBOX_LINE_REGEX = /^(\s*[-*+]\s+\[)([ xX])(\]\s+)(.+?)\s*$/;
  var BULLET_LINE_REGEX = /^\s*[-*+]\s+/;
  var CODE_FENCE_LINE_REGEX = /^[ \t]*(`{3,}|~{3,})(.*)$/;
  function advanceCodeFenceState(line, state) {
    const fenceMatch = CODE_FENCE_LINE_REGEX.exec(line);
    if (!fenceMatch) {
      return state.char !== null;
    }
    const marker = fenceMatch[1];
    const rest = (fenceMatch[2] ?? "").trim();
    const ch = marker[0];
    if (state.char === null) {
      if (ch === "`" && rest.includes("`")) {
        return false;
      }
      state.char = ch;
      state.len = marker.length;
      return true;
    }
    if (ch === state.char && marker.length >= state.len && rest.length === 0) {
      state.char = null;
      state.len = 0;
      return true;
    }
    return true;
  }
  function serializeYamlLinksInline(links) {
    if (links.length === 0) {
      return "links: []";
    }
    const items = links.map((link) => `"${escapeYamlDoubleQuoted(link)}"`).join(", ");
    return `links: [${items}]`;
  }
  function upsertMarkdownFrontmatterLinks(markdown, updatedBody, headLinks, fallbackTitle) {
    const clean = markdown.charCodeAt(0) === 65279 ? markdown.slice(1) : markdown;
    const fmMatch = clean.match(FRONTMATTER_REGEX);
    const linksLine = serializeYamlLinksInline(headLinks);
    if (fmMatch) {
      const rawLines = fmMatch[1] !== void 0 && fmMatch[1].length > 0 ? fmMatch[1].split(/\r?\n/) : [];
      const nextYamlLines = [];
      let replacedLinks = false;
      let skippingLinksList = false;
      for (const rawLine of rawLines) {
        const trimmed = rawLine.trim();
        if (skippingLinksList) {
          if (trimmed.length === 0) {
            skippingLinksList = false;
            nextYamlLines.push(rawLine);
            continue;
          }
          if (/^\s*-(?:\s+.*)?$/.test(rawLine) || /^[ \t]+/.test(rawLine) && trimmed.startsWith("#")) {
            continue;
          }
          skippingLinksList = false;
        }
        if (!/^[ \t]+/.test(rawLine)) {
          const colonIdx = rawLine.indexOf(":");
          if (colonIdx !== -1) {
            const key = rawLine.slice(0, colonIdx).trim();
            const rawVal = stripInlineYamlComment(rawLine.slice(colonIdx + 1));
            if (key === "links") {
              if (!replacedLinks) {
                nextYamlLines.push(linksLine);
                replacedLinks = true;
              }
              if (rawVal === "") {
                skippingLinksList = true;
              }
              continue;
            }
          }
        }
        nextYamlLines.push(rawLine);
      }
      if (!replacedLinks) {
        nextYamlLines.push(linksLine);
      }
      const cleanBody2 = updatedBody.replace(/^\r?\n/, "");
      return ["---", ...nextYamlLines, "---", "", cleanBody2].join("\n");
    }
    const title = (fallbackTitle ?? "").trim() || "Task List";
    const cleanBody = updatedBody.replace(/^\r?\n/, "");
    return [
      "---",
      `type: ${LINK_LIST_FRONTMATTER_TYPE}`,
      `title: "${escapeYamlDoubleQuoted(title)}"`,
      linksLine,
      "---",
      "",
      cleanBody
    ].join("\n");
  }
  function findSemiPreparedFile(rawTarget, semiPreparedFiles) {
    if (!semiPreparedFiles || semiPreparedFiles.size === 0) {
      return void 0;
    }
    const trimmed = rawTarget.trim();
    const stripped = stripPathAndMdExtension(trimmed);
    const candidates = [trimmed, stripped, trimmed.toLowerCase(), stripped.toLowerCase()];
    for (const key of candidates) {
      const match = semiPreparedFiles.get(key);
      if (match) {
        return match;
      }
    }
    return void 0;
  }
  function extractCleanStemFromPath(filePath) {
    if (!filePath) {
      return void 0;
    }
    const normalized = filePath.trim().replace(/\\/g, "/");
    const slashIdx = normalized.lastIndexOf("/");
    const filename = slashIdx === -1 ? normalized : normalized.slice(slashIdx + 1);
    if (filename.length === 0 || filename.startsWith(".")) {
      return void 0;
    }
    const stem = filename.toLowerCase().endsWith(".md") ? filename.slice(0, -3).trim() : filename.trim();
    if (!isSafeManagedTaskId(stem)) {
      return void 0;
    }
    return stem;
  }
  function digestMarkdownForTasks(markdown, options) {
    const clean = markdown.charCodeAt(0) === 65279 ? markdown.slice(1) : markdown;
    const fmMatch = clean.match(FRONTMATTER_REGEX);
    let sourceTitle = null;
    let frontmatterLinks = [];
    let body = clean;
    if (fmMatch) {
      const meta = fmMatch[1] !== void 0 ? parseFrontmatterMetadata(fmMatch[1]) : null;
      sourceTitle = meta?.title ?? null;
      frontmatterLinks = meta?.links ?? [];
      body = fmMatch[2] ?? "";
    }
    if (!sourceTitle) {
      const headingMatch = body.match(/^[ \t]*#[ \t]+(.+?)[ \t]*$/m);
      if (headingMatch?.[1]) {
        sourceTitle = headingMatch[1].trim();
      }
    }
    const mutableTasks = new Map(toTaskMap(options.tasks));
    let digestLinkIndex = null;
    const resolveInDigest = (rawTarget) => {
      const direct = mutableTasks.get(rawTarget);
      if (direct) {
        return direct;
      }
      if (!digestLinkIndex) {
        digestLinkIndex = createIncrementalTaskLinkIndex(mutableTasks);
      }
      return resolveLinkedTask(rawTarget, mutableTasks, digestLinkIndex.index);
    };
    const registerMutableTask = (task) => {
      mutableTasks.set(task.id, task);
      digestLinkIndex?.add(task);
    };
    const createdTasks = [];
    const adoptedTaskPaths = {};
    const orderedResolvedTasks = [];
    const seenTaskIds = /* @__PURE__ */ new Set();
    const headLinks = [];
    const seenHeadLinks = /* @__PURE__ */ new Set();
    const seenHeadTaskIds = /* @__PURE__ */ new Set();
    const skippedProseUnresolved = /* @__PURE__ */ new Set();
    const unresolvedLinks = [];
    const seenUnresolved = /* @__PURE__ */ new Set();
    const defaultDuration = options.defaultDurationMinutes !== void 0 && Number.isFinite(options.defaultDurationMinutes) && options.defaultDurationMinutes >= 0 ? Math.round(options.defaultDurationMinutes) : DEFAULT_DURATION_MINUTES;
    const addHeadLink = (rawLink, resolvedTaskId) => {
      if (resolvedTaskId) {
        if (options.excludeTaskId && resolvedTaskId === options.excludeTaskId) {
          return;
        }
        if (seenHeadTaskIds.has(resolvedTaskId)) {
          return;
        }
      }
      const target = normalizeFrontmatterLink(rawLink);
      if (target.length === 0 || seenHeadLinks.has(target)) {
        if (resolvedTaskId) {
          seenHeadTaskIds.add(resolvedTaskId);
        }
        return;
      }
      seenHeadLinks.add(target);
      if (resolvedTaskId) {
        seenHeadTaskIds.add(resolvedTaskId);
      }
      headLinks.push(target);
    };
    const recordResolvedTask = (task) => {
      if (options.excludeTaskId && task.id === options.excludeTaskId) {
        return;
      }
      if (!seenTaskIds.has(task.id)) {
        seenTaskIds.add(task.id);
        orderedResolvedTasks.push(task);
      }
    };
    const allocateNonCollidingId = (title) => {
      const base = options.allocateId(title);
      if (!mutableTasks.has(base) && base !== options.excludeTaskId) {
        return base;
      }
      let suffix = 2;
      while (mutableTasks.has(`${base}-${suffix}`) || `${base}-${suffix}` === options.excludeTaskId) {
        suffix++;
      }
      return `${base}-${suffix}`;
    };
    const materializeOrAdoptTask = (rawTarget, rawAlias, status) => {
      const semiFile = findSemiPreparedFile(rawTarget, options.semiPreparedFiles);
      const fallbackTitle = (rawAlias && rawAlias.trim().length > 0 ? rawAlias.trim() : stripPathAndMdExtension(rawTarget)) || "Untitled";
      if (semiFile) {
        if (options.hydrateExternalFilesAsReadOnly && semiFile.isInTasksFolder === false) {
          const rawExternalPath = (semiFile.externalPath ?? semiFile.path ?? "").trim();
          const isUnixAbs = rawExternalPath.startsWith("/");
          const cleanExternalPath = isUnixAbs ? rawExternalPath.replace(/\\/g, "/") : normalizeExternalNotePath(rawExternalPath);
          if (cleanExternalPath.length > 0) {
            const extId = buildExternalTaskId(cleanExternalPath);
            const existingExt = mutableTasks.get(extId) ?? Array.from(mutableTasks.values()).find((t2) => t2.externalPath === cleanExternalPath);
            if (existingExt) {
              return { task: existingExt, wasCreated: false, adoptedInPlace: true };
            }
            const parsed = parseSemiPreparedTaskMarkdown(semiFile.content, {
              fallbackTitle,
              allocateId: () => extId,
              preferredId: extId,
              defaultStatus: status,
              defaultDurationMinutes: defaultDuration
            });
            const extTitle = parsed.upgraded && rawAlias && rawAlias.trim().length > 0 ? rawAlias.trim() : parsed.task.title;
            const extStatus = parsed.upgraded ? status : parsed.task.status;
            const extTask = {
              id: extId,
              title: extTitle,
              status: extStatus,
              anchored: parsed.task.anchored,
              ...parsed.task.anchored && parsed.task.due !== void 0 ? { due: parsed.task.due } : {},
              ...extStatus === "done" && parsed.task.completedAt !== void 0 ? { completedAt: parsed.task.completedAt } : {},
              duration: Math.max(0, Math.round(parsed.task.duration)),
              links: [],
              externalPath: cleanExternalPath,
              readOnly: true
            };
            registerMutableTask(extTask);
            createdTasks.push(extTask);
            return { task: extTask, wasCreated: true, adoptedInPlace: true };
          }
        }
        const candidateStem = semiFile.isInTasksFolder !== false ? extractCleanStemFromPath(semiFile.path) : void 0;
        const preferredId = candidateStem && !mutableTasks.has(candidateStem) && candidateStem !== options.excludeTaskId ? candidateStem : void 0;
        const { task } = parseSemiPreparedTaskMarkdown(semiFile.content, {
          fallbackTitle,
          allocateId: allocateNonCollidingId,
          preferredId,
          defaultStatus: status,
          defaultDurationMinutes: defaultDuration
        });
        const existingById = mutableTasks.get(task.id);
        if (existingById) {
          return { task: existingById, wasCreated: false, adoptedInPlace: true };
        }
        registerMutableTask(task);
        createdTasks.push(task);
        const adoptedInPlace = Boolean(semiFile.path && semiFile.isInTasksFolder !== false);
        if (adoptedInPlace && semiFile.path) {
          adoptedTaskPaths[task.id] = semiFile.path;
        }
        return { task, wasCreated: true, adoptedInPlace };
      }
      const id = allocateNonCollidingId(fallbackTitle);
      const childBody = `# ${fallbackTitle}
`;
      const newTask = {
        id,
        title: fallbackTitle,
        status,
        anchored: false,
        duration: defaultDuration,
        links: [],
        body: childBody
      };
      registerMutableTask(newTask);
      createdTasks.push(newTask);
      return { task: newTask, wasCreated: true, adoptedInPlace: false };
    };
    const processWikilinkSegment = (text, config) => {
      let modified = false;
      const nextText = replaceWikilinks(text, (fullMatch, inner) => {
        const aliasParts = inner.split("|");
        const targetPart = aliasParts[0] ?? "";
        const aliasPart = aliasParts.length > 1 ? aliasParts.slice(1).join("|").trim() : null;
        const hashIdx = targetPart.indexOf("#");
        const target = (hashIdx === -1 ? targetPart : targetPart.slice(0, hashIdx)).trim();
        const headingPart = hashIdx === -1 ? "" : targetPart.slice(hashIdx);
        if (target.length === 0) {
          return fullMatch;
        }
        let resolved = resolveInDigest(target);
        if (!resolved && aliasPart && aliasPart.length > 0) {
          resolved = resolveInDigest(aliasPart);
        }
        if (!resolved && (config.canMaterialize || config.isListItem && Boolean(findSemiPreparedFile(target, options.semiPreparedFiles)))) {
          const outcome = materializeOrAdoptTask(target, aliasPart, config.materializeStatus);
          resolved = outcome.task;
          if (options.excludeTaskId && resolved.id === options.excludeTaskId) {
            return fullMatch;
          }
          config.lineTasks?.push(resolved);
          recordResolvedTask(resolved);
          const targetResolves = resolveInDigest(target)?.id === resolved.id;
          if (!outcome.adoptedInPlace || !targetResolves) {
            addHeadLink(resolved.id, resolved.id);
            const upgraded = `[[${resolved.id}${headingPart}|${sanitizeWikilinkAlias(resolved.title)}]]`;
            if (upgraded !== fullMatch) {
              modified = true;
            }
            return upgraded;
          }
          addHeadLink(target, resolved.id);
          return fullMatch;
        }
        if (resolved) {
          if (options.excludeTaskId && resolved.id === options.excludeTaskId) {
            return fullMatch;
          }
          config.lineTasks?.push(resolved);
          recordResolvedTask(resolved);
          const targetResolves = resolveInDigest(target)?.id === resolved.id;
          addHeadLink(targetResolves ? target : resolved.id, resolved.id);
          return fullMatch;
        }
        if (config.isListItem) {
          addHeadLink(target);
        } else {
          skippedProseUnresolved.add(normalizeFrontmatterLink(target));
        }
        if (!seenUnresolved.has(target)) {
          seenUnresolved.add(target);
          unresolvedLinks.push(target);
        }
        return fullMatch;
      });
      return { text: nextText, modified };
    };
    const parts = body.split(/(\r?\n)/);
    const fenceState = { char: null, len: 0 };
    let bodyChanged = false;
    for (let i = 0; i < parts.length; i += 2) {
      const line = parts[i];
      if (advanceCodeFenceState(line, fenceState)) {
        continue;
      }
      const cbMatch = line.match(PLAIN_CHECKBOX_LINE_REGEX);
      if (cbMatch) {
        const lead = cbMatch[1];
        const checkChar = cbMatch[2];
        const mid = cbMatch[3];
        const rest = cbMatch[4];
        const isChecked = checkChar.toLowerCase() === "x";
        if (!hasWikilink(rest)) {
          const todoTitle = cleanPlainTodoText(rest);
          if (todoTitle.length === 0) {
            continue;
          }
          let resolved = resolveInDigest(todoTitle);
          if (resolved && options.excludeTaskId && resolved.id === options.excludeTaskId) {
            continue;
          }
          if (!resolved) {
            resolved = materializeOrAdoptTask(todoTitle, null, isChecked ? "done" : "todo").task;
          }
          recordResolvedTask(resolved);
          const linkTarget = getTaskLinkTarget(resolved);
          addHeadLink(linkTarget, resolved.id);
          const effectiveCheck = options.syncExistingCheckboxes ? resolved.status === "done" ? "x" : " " : resolved.status === "done" || isChecked ? "x" : " ";
          const upgradedLine = `${lead}${effectiveCheck}${mid}[[${linkTarget}|${sanitizeWikilinkAlias(resolved.title)}]]`;
          if (parts[i] !== upgradedLine) {
            parts[i] = upgradedLine;
            bodyChanged = true;
          }
          continue;
        }
        const lineTasks = [];
        const processed2 = processWikilinkSegment(rest, {
          isListItem: true,
          canMaterialize: Boolean(options.materializeCheckboxWikilinks),
          materializeStatus: isChecked ? "done" : "todo",
          lineTasks
        });
        const desiredCheck = options.syncExistingCheckboxes && lineTasks.length > 0 ? lineTasks.every((t2) => t2.status === "done") ? "x" : " " : checkChar;
        const nextLine = `${lead}${desiredCheck}${mid}${processed2.text}`;
        if (processed2.modified || nextLine !== parts[i]) {
          parts[i] = nextLine;
          bodyChanged = true;
        }
        continue;
      }
      if (!line.includes("[[")) {
        continue;
      }
      const isBulletLine = BULLET_LINE_REGEX.test(line);
      const processed = processWikilinkSegment(line, {
        isListItem: isBulletLine,
        canMaterialize: isBulletLine && Boolean(options.materializeBulletWikilinks),
        materializeStatus: "todo"
      });
      if (processed.modified && processed.text !== parts[i]) {
        parts[i] = processed.text;
        bodyChanged = true;
      }
    }
    for (const fmLink of frontmatterLinks) {
      let resolved = resolveInDigest(fmLink);
      if (!resolved && findSemiPreparedFile(fmLink, options.semiPreparedFiles)) {
        resolved = materializeOrAdoptTask(fmLink, null, "todo").task;
      }
      if (resolved) {
        if (options.excludeTaskId && resolved.id === options.excludeTaskId) {
          continue;
        }
        recordResolvedTask(resolved);
        const targetResolves = resolveInDigest(fmLink)?.id === resolved.id;
        addHeadLink(targetResolves ? fmLink : resolved.id, resolved.id);
      } else if (!skippedProseUnresolved.has(normalizeFrontmatterLink(fmLink))) {
        addHeadLink(fmLink);
        if (!seenUnresolved.has(fmLink)) {
          seenUnresolved.add(fmLink);
          unresolvedLinks.push(fmLink);
        }
      }
    }
    const taskIds = [];
    const skippedDoneIds = [];
    for (const task of orderedResolvedTasks) {
      if (!options.includeDone && task.status !== "todo") {
        skippedDoneIds.push(task.id);
      } else {
        taskIds.push(task.id);
      }
    }
    const updatedBody = bodyChanged ? parts.join("") : body;
    const headLinksChanged = frontmatterLinks.length !== headLinks.length || frontmatterLinks.some((l, idx) => l !== headLinks[idx]);
    const hasAnyTaskActivity = orderedResolvedTasks.length > 0 || createdTasks.length > 0;
    const cleanedStaleFrontmatter = fmMatch !== null && frontmatterLinks.length > 0 && headLinks.length < frontmatterLinks.length;
    const shouldUpdateFile = !options.preserveSourceMarkdown && (bodyChanged || headLinksChanged && (hasAnyTaskActivity || cleanedStaleFrontmatter));
    const digestedMarkdown = shouldUpdateFile ? upsertMarkdownFrontmatterLinks(clean, updatedBody, headLinks, sourceTitle) : markdown;
    return {
      taskIds,
      unresolvedLinks,
      skippedDoneIds,
      createdTasks,
      adoptedTaskPaths,
      headLinks,
      updatedBody,
      digestedMarkdown,
      contentChanged: shouldUpdateFile && digestedMarkdown !== markdown,
      sourceTitle
    };
  }
  function extractDigestCandidateTargets(markdown) {
    const clean = markdown.charCodeAt(0) === 65279 ? markdown.slice(1) : markdown;
    const fmMatch = clean.match(FRONTMATTER_REGEX);
    const frontmatterLinks = fmMatch && fmMatch[1] !== void 0 ? parseFrontmatterMetadata(fmMatch[1]).links : [];
    const body = fmMatch ? fmMatch[2] ?? "" : clean;
    const targets = [];
    const seen = /* @__PURE__ */ new Set();
    const add = (raw) => {
      const trimmed = raw.trim();
      if (trimmed.length > 0 && !seen.has(trimmed)) {
        seen.add(trimmed);
        targets.push(trimmed);
      }
    };
    const fenceState = { char: null, len: 0 };
    for (const line of body.split(/\r?\n/)) {
      if (advanceCodeFenceState(line, fenceState)) {
        continue;
      }
      const cbMatch = line.match(PLAIN_CHECKBOX_LINE_REGEX);
      if (cbMatch) {
        if (!hasWikilink(cbMatch[4])) {
          const todoTitle = cleanPlainTodoText(cbMatch[4]);
          if (todoTitle.length > 0) {
            add(todoTitle);
          }
        } else {
          for (const link of extractWikilinks(cbMatch[4])) {
            add(link);
          }
        }
        continue;
      }
      if (BULLET_LINE_REGEX.test(line) && line.includes("[[")) {
        for (const link of extractWikilinks(line)) {
          add(link);
        }
      }
    }
    for (const fmLink of frontmatterLinks) {
      add(fmLink);
    }
    return targets;
  }
  function getDirectLinkedTaskIds(parentTask, tasks, options = {}) {
    if (!parentTask.body && parentTask.links.length === 0) {
      return [];
    }
    const taskMap = toTaskMap(tasks);
    let activeIndex = options.linkIndex;
    const seen = /* @__PURE__ */ new Set([parentTask.id]);
    const ids = [];
    const tryAdd = (rawTarget) => {
      if (!activeIndex && !taskMap.has(rawTarget)) {
        activeIndex = buildTaskLinkIndex(taskMap);
      }
      const resolved = resolveLinkedTask(rawTarget, taskMap, activeIndex);
      if (!resolved || seen.has(resolved.id)) {
        return;
      }
      if (!options.includeDone && resolved.status !== "todo") {
        return;
      }
      seen.add(resolved.id);
      ids.push(resolved.id);
    };
    if (parentTask.body) {
      const fenceState = { char: null, len: 0 };
      for (const line of parentTask.body.split(/\r?\n/)) {
        if (advanceCodeFenceState(line, fenceState)) {
          continue;
        }
        const cbMatch = line.match(PLAIN_CHECKBOX_LINE_REGEX);
        if (cbMatch && !hasWikilink(cbMatch[4])) {
          const todoTitle = cleanPlainTodoText(cbMatch[4]);
          if (todoTitle.length > 0) {
            tryAdd(todoTitle);
          }
          continue;
        }
        if (line.includes("[[")) {
          for (const link of extractWikilinks(line)) {
            tryAdd(link);
          }
        }
      }
    }
    for (const rawLink of parentTask.links) {
      tryAdd(rawLink);
    }
    return ids;
  }
  function exportAgendaMarkdown(options) {
    const exportedAt = options.exportedAt ?? /* @__PURE__ */ new Date();
    const timeOptions = options.timeOptions;
    const translate = options.translate ?? (timeOptions?.locale ? createTranslator(void 0, timeOptions.locale) : t);
    const includeScheduleInfo = options.includeScheduleInfo ?? true;
    const includeDone = options.includeDone ?? true;
    const defaultTitle = `${translate("phase.agenda")} ${formatLocalIsoDate(exportedAt, timeOptions)}`;
    const title = (options.title ?? defaultTitle).trim() || defaultTitle;
    const entryLines = [];
    const exportedLinkIds = [];
    const seenExportedIds = /* @__PURE__ */ new Set();
    if (options.slots) {
      const stoneTag = translate("timeline.stoneTag");
      const doneTag = translate("timeline.doneTag");
      for (const slot of options.slots) {
        if (slot.kind !== "task") {
          continue;
        }
        if (!includeDone && slot.task.status !== "todo") {
          continue;
        }
        const target = getTaskLinkTarget(slot.task);
        if (!seenExportedIds.has(slot.task.id)) {
          seenExportedIds.add(slot.task.id);
          exportedLinkIds.push(target);
        }
        const check = slot.task.status === "done" ? "- [x] " : "- [ ] ";
        const wikilink = `[[${target}|${sanitizeWikilinkAlias(slot.task.title)}]]`;
        if (includeScheduleInfo) {
          const range = `${formatHHMM(slot.start, timeOptions)}\u2013${formatHHMM(slot.end, timeOptions)}`;
          const donePrefix = slot.task.status === "done" ? `${doneTag} ` : "";
          const stonePrefix = slot.anchored ? `${stoneTag} ` : "";
          entryLines.push(`${check}${wikilink} \u2014 ${donePrefix}${stonePrefix}${range} (${slot.durationMinutes}m)`);
        } else {
          entryLines.push(`${check}${wikilink}`);
        }
      }
    } else if (options.taskIds && options.tasks) {
      const taskMap = toTaskMap(options.tasks);
      for (const id of options.taskIds) {
        const task = taskMap.get(id);
        if (!task || !includeDone && task.status !== "todo") {
          continue;
        }
        const target = getTaskLinkTarget(task);
        if (!seenExportedIds.has(task.id)) {
          seenExportedIds.add(task.id);
          exportedLinkIds.push(target);
        }
        const check = task.status === "done" ? "- [x] " : "- [ ] ";
        const wikilink = `[[${target}|${sanitizeWikilinkAlias(task.title)}]]`;
        if (includeScheduleInfo) {
          const donePrefix = task.status === "done" ? `${translate("timeline.doneTag")} ` : "";
          const stonePrefix = task.anchored ? `${translate("timeline.stoneTag")} ` : "";
          const dur = task.status === "done" ? 0 : task.duration;
          entryLines.push(`${check}${wikilink} \u2014 ${donePrefix}${stonePrefix}(${dur}m)`);
        } else {
          entryLines.push(`${check}${wikilink}`);
        }
      }
    }
    const lines = [
      "---",
      `type: ${AGENDA_EXPORT_FRONTMATTER_TYPE}`,
      `title: "${escapeYamlDoubleQuoted(title)}"`,
      `exportedAt: "${formatLocalIsoDateTime(exportedAt, timeOptions)}"`,
      `count: ${entryLines.length}`,
      serializeYamlLinksInline(exportedLinkIds),
      "---",
      "",
      // Heading is body text: neutralize `[[`/`]]` and newlines so a title can never inject a link.
      `# ${sanitizeWikilinkAlias(title)}`,
      ""
    ];
    if (entryLines.length > 0) {
      lines.push(...entryLines, "");
    }
    return lines.join("\n");
  }

  // src/core/agenda-history.ts
  var AGENDA_HISTORY_FILENAME = "agenda-history.md";
  var AGENDA_HISTORY_FRONTMATTER_KEY = "stream-and-stones-history";
  var HISTORY_HEADER = [
    "---",
    `${AGENDA_HISTORY_FRONTMATTER_KEY}: true`,
    "---",
    "",
    "# Agenda History"
  ].join("\n");
  function isAgendaHistoryMarkdown(markdown) {
    const normalized = markdown.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
    const match = normalized.match(
      /^---[ \t]*\n(?:---[ \t]*(?:\n|$)|([\s\S]*?)\n---[ \t]*(?:\n|$))/
    );
    if (!match || match[1] === void 0) {
      return false;
    }
    const frontmatter = match[1];
    return /^\s*stream-and-stones-history\s*:\s*true\s*$/im.test(frontmatter);
  }
  function getOwnTask(tasks, id) {
    return Object.prototype.hasOwnProperty.call(tasks, id) ? tasks[id] : void 0;
  }
  function sanitizeHistoryWikilinkPart(raw) {
    return sanitizeWikilinkAlias(raw.replace(/\|/g, "/"));
  }
  function sanitizeWikilinkAlias2(title) {
    return sanitizeHistoryWikilinkPart(title) || "Untitled";
  }
  function sanitizeHistoryDetail(detail) {
    return detail.replace(/[\r\n]+/g, " ").trim();
  }
  function findPrimaryMovedTask(prevOrder, nextOrder) {
    const prevIdx = /* @__PURE__ */ new Map();
    for (let i = 0; i < prevOrder.length; i++) {
      prevIdx.set(prevOrder[i], i);
    }
    const nextIdx = /* @__PURE__ */ new Map();
    for (let i = 0; i < nextOrder.length; i++) {
      nextIdx.set(nextOrder[i], i);
    }
    const commonPrev = prevOrder.filter((id) => nextIdx.has(id));
    const commonNext = nextOrder.filter((id) => prevIdx.has(id));
    if (commonPrev.length <= 1 || commonPrev.length !== commonNext.length) {
      return null;
    }
    let best = null;
    for (let i = 0; i < commonNext.length; i++) {
      const id = commonNext[i];
      const oldCommonPos = commonPrev.indexOf(id);
      if (oldCommonPos === i) {
        continue;
      }
      const delta = Math.abs(i - oldCommonPos);
      const fromIndex = prevIdx.get(id);
      const toIndex = nextIdx.get(id);
      if (!best || delta > best.delta) {
        best = { id, fromIndex, toIndex, delta };
      }
    }
    return best ? { id: best.id, fromIndex: best.fromIndex, toIndex: best.toIndex } : null;
  }
  function hasPotentialSubtaskLinks(task) {
    return task.links.length > 0 || task.body !== void 0 && task.body.includes("[");
  }
  function collectSubAgendaMembership(state) {
    const tasksList = Object.values(state.tasks);
    if (!tasksList.some(hasPotentialSubtaskLinks)) {
      return { parentsByChild: /* @__PURE__ */ new Map(), childrenByParent: /* @__PURE__ */ new Map() };
    }
    const taskMap = toTaskMap(tasksList);
    const linkIndex = buildTaskLinkIndex(taskMap);
    const parentsByChild = /* @__PURE__ */ new Map();
    const childrenByParent = /* @__PURE__ */ new Map();
    for (const parent of tasksList) {
      if (!hasPotentialSubtaskLinks(parent)) {
        continue;
      }
      const directIds = getDirectLinkedTaskIds(parent, taskMap, {
        includeDone: true,
        linkIndex
      });
      if (directIds.length === 0) {
        continue;
      }
      childrenByParent.set(parent.id, directIds);
      for (const childId of directIds) {
        let set = parentsByChild.get(childId);
        if (!set) {
          set = /* @__PURE__ */ new Set();
          parentsByChild.set(childId, set);
        }
        set.add(parent.id);
      }
    }
    return { parentsByChild, childrenByParent };
  }
  function deriveAgendaHistoryEvents(prev, next, timestamp = /* @__PURE__ */ new Date()) {
    if (prev === next) {
      return [];
    }
    const events = [];
    const prevNow = new Set(prev.nowOrder);
    const nextNow = new Set(next.nowOrder);
    const prevLater = new Set(prev.laterOrder);
    const nextLater = new Set(next.laterOrder);
    const prevTriage = new Set(prev.triageQueue);
    const nextTriage = new Set(next.triageQueue);
    const prevSub = collectSubAgendaMembership(prev);
    const nextSub = collectSubAgendaMembership(next);
    for (const [id, task] of Object.entries(next.tasks)) {
      if (getOwnTask(prev.tasks, id)) {
        continue;
      }
      const bucket = nextNow.has(id) ? "agenda" : nextLater.has(id) ? "later" : nextTriage.has(id) ? "triage" : nextSub.parentsByChild.has(id) ? "sub-agenda" : "dump";
      const linkTarget = getExternalNoteLinkTarget(task);
      events.push({
        timestamp,
        action: "added",
        taskId: id,
        title: task.title,
        ...linkTarget ? { linkTarget } : {},
        detail: `(${formatDuration(task.duration)}) \u2192 ${bucket}`
      });
    }
    for (const [id, prevTask] of Object.entries(prev.tasks)) {
      if (getOwnTask(next.tasks, id)) {
        continue;
      }
      const detail = prevNow.has(id) ? "from agenda" : prevLater.has(id) ? "from later" : prevTriage.has(id) ? "from triage" : prevSub.parentsByChild.has(id) ? "from sub-agenda" : void 0;
      const linkTarget = getExternalNoteLinkTarget(prevTask);
      events.push({
        timestamp,
        action: "removed",
        taskId: id,
        title: prevTask.title,
        ...linkTarget ? { linkTarget } : {},
        ...detail ? { detail } : {}
      });
    }
    for (const [id, nextTask] of Object.entries(next.tasks)) {
      const prevTask = getOwnTask(prev.tasks, id);
      if (!prevTask) {
        continue;
      }
      const linkTarget = getExternalNoteLinkTarget(nextTask);
      const targetField = linkTarget ? { linkTarget } : {};
      if (prevTask.status !== nextTask.status) {
        events.push({
          timestamp,
          action: nextTask.status === "done" ? "done" : "reopened",
          taskId: id,
          title: nextTask.title,
          ...targetField
        });
      }
      if (prevTask.title !== nextTask.title) {
        events.push({
          timestamp,
          action: "renamed",
          taskId: id,
          title: nextTask.title,
          ...targetField,
          detail: `"${prevTask.title.replace(/[\r\n]+/g, " ")}" \u2192 "${nextTask.title.replace(/[\r\n]+/g, " ")}"`
        });
      }
      if (prevTask.duration !== nextTask.duration) {
        events.push({
          timestamp,
          action: "resized",
          taskId: id,
          title: nextTask.title,
          ...targetField,
          detail: `${formatDuration(prevTask.duration)} \u2192 ${formatDuration(nextTask.duration)}`
        });
      }
      if (prevTask.anchored !== nextTask.anchored) {
        events.push({
          timestamp,
          action: nextTask.anchored ? "anchored" : "unanchored",
          taskId: id,
          title: nextTask.title,
          ...targetField,
          ...nextTask.anchored && nextTask.due ? { detail: `at ${nextTask.due}` } : {}
        });
      } else if (prevTask.anchored && nextTask.anchored && prevTask.due !== nextTask.due) {
        events.push({
          timestamp,
          action: "stone-time",
          taskId: id,
          title: nextTask.title,
          ...targetField,
          detail: `${prevTask.due ?? "\u2014"} \u2192 ${nextTask.due ?? "\u2014"}`
        });
      }
      const wasInNow = prevNow.has(id);
      const isInNow = nextNow.has(id);
      const prevParents = prevSub.parentsByChild.get(id);
      const nextParents = nextSub.parentsByChild.get(id);
      const wasInSub = (prevParents?.size ?? 0) > 0;
      const isInSub = (nextParents?.size ?? 0) > 0;
      const gainedParent = isInSub && [...nextParents].some((parentId) => !prevParents?.has(parentId));
      const lostParent = wasInSub && [...prevParents].some((parentId) => !nextParents?.has(parentId));
      if (wasInNow && !isInNow) {
        if (nextLater.has(id)) {
          events.push({
            timestamp,
            action: "deferred",
            taskId: id,
            title: nextTask.title,
            ...targetField,
            detail: "agenda \u2192 later"
          });
        } else {
          events.push({
            timestamp,
            action: "removed",
            taskId: id,
            title: nextTask.title,
            ...targetField,
            detail: isInSub ? "agenda \u2192 sub-agenda" : "from agenda"
          });
        }
      } else if (!wasInNow && isInNow) {
        if (prevLater.has(id)) {
          events.push({
            timestamp,
            action: "promoted",
            taskId: id,
            title: nextTask.title,
            ...targetField,
            detail: "later \u2192 agenda"
          });
        } else if (prevTriage.has(id)) {
          events.push({
            timestamp,
            action: "added",
            taskId: id,
            title: nextTask.title,
            ...targetField,
            detail: "triage \u2192 agenda"
          });
        } else {
          events.push({
            timestamp,
            action: "added",
            taskId: id,
            title: nextTask.title,
            ...targetField,
            detail: wasInSub ? "sub-agenda \u2192 agenda" : "\u2192 agenda"
          });
        }
      } else {
        if (!wasInSub && isInSub) {
          events.push({
            timestamp,
            action: "added",
            taskId: id,
            title: nextTask.title,
            ...targetField,
            detail: prevLater.has(id) ? "later \u2192 sub-agenda" : prevTriage.has(id) ? "triage \u2192 sub-agenda" : "\u2192 sub-agenda"
          });
        } else if (wasInSub && !isInSub) {
          events.push({
            timestamp,
            action: "removed",
            taskId: id,
            title: nextTask.title,
            ...targetField,
            detail: "from sub-agenda"
          });
        } else if (gainedParent && lostParent) {
          events.push({
            timestamp,
            action: "added",
            taskId: id,
            title: nextTask.title,
            ...targetField,
            detail: "sub-agenda \u2192 sub-agenda"
          });
        } else if (gainedParent) {
          events.push({
            timestamp,
            action: "added",
            taskId: id,
            title: nextTask.title,
            ...targetField,
            detail: "\u2192 sub-agenda"
          });
        } else if (lostParent) {
          events.push({
            timestamp,
            action: "removed",
            taskId: id,
            title: nextTask.title,
            ...targetField,
            detail: "from sub-agenda"
          });
        } else if (prevLater.has(id) && !nextLater.has(id) && !nextTriage.has(id) && !isInNow && !isInSub && nextTask.status !== "done") {
          events.push({
            timestamp,
            action: "removed",
            taskId: id,
            title: nextTask.title,
            ...targetField,
            detail: "from later"
          });
        }
      }
    }
    const moved = findPrimaryMovedTask(prev.nowOrder, next.nowOrder);
    if (moved) {
      const task = getOwnTask(next.tasks, moved.id);
      if (task) {
        const linkTarget = getExternalNoteLinkTarget(task);
        events.push({
          timestamp,
          action: "moved",
          taskId: moved.id,
          title: task.title,
          ...linkTarget ? { linkTarget } : {},
          detail: `pos ${moved.fromIndex + 1} \u2192 ${moved.toIndex + 1}`
        });
      }
    } else if (prevSub.childrenByParent.size > 0 && nextSub.childrenByParent.size > 0) {
      for (const [parentId, nextChildren] of nextSub.childrenByParent.entries()) {
        const prevChildren = prevSub.childrenByParent.get(parentId);
        if (!prevChildren) {
          continue;
        }
        const subMoved = findPrimaryMovedTask(prevChildren, nextChildren);
        if (subMoved) {
          const task = getOwnTask(next.tasks, subMoved.id);
          if (task) {
            const linkTarget = getExternalNoteLinkTarget(task);
            events.push({
              timestamp,
              action: "moved",
              taskId: subMoved.id,
              title: task.title,
              ...linkTarget ? { linkTarget } : {},
              detail: `sub-agenda pos ${subMoved.fromIndex + 1} \u2192 ${subMoved.toIndex + 1}`
            });
            break;
          }
        }
      }
    }
    return events;
  }
  function formatAgendaHistoryLine(event, timeOptions) {
    const time = formatHHMM(event.timestamp, timeOptions);
    const alias = sanitizeWikilinkAlias2(event.title);
    const target = (event.linkTarget !== void 0 ? sanitizeHistoryWikilinkPart(event.linkTarget) : "") || sanitizeHistoryWikilinkPart(event.taskId) || "task";
    const cleanDetail = event.detail ? sanitizeHistoryDetail(event.detail) : "";
    const detail = cleanDetail ? ` ${cleanDetail}` : "";
    return `- \`${time}\` **${event.action}** [[${target}|${alias}]]${detail}`;
  }
  function appendAgendaHistoryEntries(existingMarkdown, events, timeOptions) {
    const base = existingMarkdown?.trim() ? existingMarkdown.replace(/\r\n?/g, "\n").trimEnd() : HISTORY_HEADER;
    if (events.length === 0) {
      return `${base}
`;
    }
    const byDate = /* @__PURE__ */ new Map();
    for (const event of events) {
      const dateKey = formatLocalIsoDate(event.timestamp, timeOptions);
      let list = byDate.get(dateKey);
      if (!list) {
        list = [];
        byDate.set(dateKey, list);
      }
      list.push(formatAgendaHistoryLine(event, timeOptions));
    }
    let doc = base;
    for (const [dateKey, lines] of byDate.entries()) {
      const heading = `## ${dateKey}`;
      const headingRe = new RegExp(`^## ${dateKey.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[ \\t]*$`, "m");
      const headingMatch = headingRe.exec(doc);
      const block = lines.join("\n");
      if (!headingMatch) {
        doc = `${doc}

${heading}

${block}`;
      } else {
        const afterHeadingStart = headingMatch.index + headingMatch[0].length;
        const nextHeadingMatch = doc.slice(afterHeadingStart).match(/\n## /);
        if (nextHeadingMatch && nextHeadingMatch.index !== void 0) {
          const insertAt = afterHeadingStart + nextHeadingMatch.index;
          const prefix = doc.slice(0, insertAt).trimEnd();
          const suffix = doc.slice(insertAt);
          doc = `${prefix}
${block}${suffix}`;
        } else {
          doc = `${doc.trimEnd()}
${block}`;
        }
      }
    }
    return `${doc.trimEnd()}
`;
  }

  // src/core/workspace-meta-file.ts
  var WORKSPACE_META_FILENAME = "stream-and-stones.md";
  var LEGACY_WORKSPACE_META_FILENAME = ".stream-and-stones.json";
  var WORKSPACE_META_FRONTMATTER_TYPE = "stream-and-stones-workspace";
  function unquoteScalar2(raw) {
    const trimmed = raw.trim();
    if (trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2) {
      return trimmed.slice(1, -1).replace(/\\([\\nrt"])/g, (_match, ch) => {
        if (ch === "n") return "\n";
        if (ch === "r") return "\r";
        if (ch === "t") return "	";
        return ch;
      });
    }
    if (trimmed.startsWith("'") && trimmed.endsWith("'") && trimmed.length >= 2) {
      return trimmed.slice(1, -1).replace(/''/g, "'");
    }
    return trimmed;
  }
  function normalizeFrontmatterLink2(raw) {
    const unquoted = unquoteScalar2(raw).trim();
    const inner = unquoted.startsWith("[[") && unquoted.endsWith("]]") ? unquoted.slice(2, -2) : unquoted;
    const withoutAlias = inner.split("|")[0] ?? "";
    return (withoutAlias.split("#")[0] ?? "").trim();
  }
  function isValidPhase(value) {
    return value === "dump" || value === "triage" || value === "agenda";
  }
  function isRecord(value) {
    return typeof value === "object" && value !== null;
  }
  function isStringArray(value) {
    return Array.isArray(value) && value.every((item) => typeof item === "string");
  }
  function parseLegacyWorkspaceMetaJson(raw) {
    try {
      const parsed = JSON.parse(raw);
      if (!isRecord(parsed)) {
        return null;
      }
      const phase = parsed.phase;
      if (phase !== "dump" && phase !== "triage" && phase !== "agenda") {
        return null;
      }
      if (!isStringArray(parsed.triageQueue) || !isStringArray(parsed.nowOrder) || !isStringArray(parsed.laterOrder)) {
        return null;
      }
      return {
        version: 1,
        phase,
        triageQueue: [...parsed.triageQueue],
        nowOrder: [...parsed.nowOrder],
        laterOrder: [...parsed.laterOrder]
      };
    } catch {
      return null;
    }
  }
  function serializeWorkspaceMetaMarkdown(meta) {
    const lines = [
      "---",
      `type: "${WORKSPACE_META_FRONTMATTER_TYPE}"`,
      "version: 1",
      `phase: "${meta.phase}"`,
      "---",
      "",
      "# Stream & Stones Workspace",
      "",
      "## Now"
    ];
    for (const id of meta.nowOrder) {
      lines.push(`- [[${id}]]`);
    }
    lines.push("", "## Triage");
    for (const id of meta.triageQueue) {
      lines.push(`- [[${id}]]`);
    }
    lines.push("", "## Later");
    for (const id of meta.laterOrder) {
      lines.push(`- [[${id}]]`);
    }
    if (meta.externalTasks && meta.externalTasks.length > 0) {
      lines.push("", "## External");
      for (const ext of meta.externalTasks) {
        const payload = {
          externalPath: ext.externalPath,
          title: ext.title,
          status: ext.status,
          duration: ext.duration,
          anchored: ext.anchored
        };
        if (ext.due !== void 0) {
          payload.due = ext.due;
        }
        if (ext.status === "done" && ext.completedAt !== void 0) {
          payload.completedAt = ext.completedAt;
        }
        lines.push(`- \`${ext.id}\`: ${JSON.stringify(payload)}`);
      }
    }
    lines.push("");
    return lines.join("\n");
  }
  function isWorkspaceMetaMarkdown(markdown) {
    const clean = markdown.charCodeAt(0) === 65279 ? markdown.slice(1) : markdown;
    const match = clean.match(
      /^---[ \t]*\r?\n(?:---[ \t]*(?:\r?\n|$)|([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$))/
    );
    if (!match || match[1] === void 0) {
      return false;
    }
    const fm = match[1];
    for (const line of fm.split(/\r?\n/)) {
      const colonIdx = line.indexOf(":");
      if (colonIdx === -1) continue;
      const key = line.slice(0, colonIdx).trim();
      if (key === "type") {
        const val = unquoteScalar2(line.slice(colonIdx + 1).trim());
        return val === WORKSPACE_META_FRONTMATTER_TYPE;
      }
    }
    return false;
  }
  function extractSectionListItems(sectionText) {
    const items = [];
    const lines = sectionText.split(/\r?\n/);
    for (const line of lines) {
      const listMatch = line.match(/^[ \t]*-[ \t]+(.*)$/);
      if (!listMatch) {
        continue;
      }
      const rawItem = listMatch[1].trim();
      const linkMatch = rawItem.match(/\[\[([^\]]+)\]\]/);
      let resolved = linkMatch ? linkMatch[1].trim() : rawItem;
      if (resolved.includes("|")) {
        resolved = resolved.split("|")[0].trim();
      }
      if (resolved.includes("#")) {
        resolved = resolved.split("#")[0].trim();
      }
      resolved = unquoteScalar2(resolved).trim();
      if (resolved.length > 0 && !items.includes(resolved)) {
        items.push(resolved);
      }
    }
    return items;
  }
  function extractExternalTasksSection(sectionText) {
    const result = [];
    const seen = /* @__PURE__ */ new Set();
    for (const line of sectionText.split(/\r?\n/)) {
      const match = line.match(/^[ \t]*-[ \t]+`([^`]+)`:[ \t]*(\{.*\})[ \t]*$/);
      if (!match) {
        continue;
      }
      const id = match[1].trim();
      if (!id || seen.has(id)) {
        continue;
      }
      try {
        const parsed = JSON.parse(match[2]);
        if (!isRecord(parsed)) continue;
        const externalPath = typeof parsed.externalPath === "string" ? parsed.externalPath.trim() : "";
        const title = typeof parsed.title === "string" ? parsed.title : externalPath;
        const status = parsed.status === "done" ? "done" : "todo";
        const duration = typeof parsed.duration === "number" && Number.isFinite(parsed.duration) ? Math.max(0, Math.round(parsed.duration)) : 30;
        const rawDue = typeof parsed.due === "string" ? parsed.due.trim() : "";
        const validDue = rawDue && isValidIsoTimestamp(rawDue) ? rawDue : void 0;
        const anchored = Boolean(parsed.anchored && validDue);
        const rawCompletedAt = status === "done" && typeof parsed.completedAt === "string" ? parsed.completedAt.trim() : "";
        const validCompletedAt = rawCompletedAt && isValidIsoTimestamp(rawCompletedAt) ? rawCompletedAt : void 0;
        if (!externalPath) continue;
        seen.add(id);
        result.push({
          id,
          externalPath,
          title,
          status,
          duration,
          anchored,
          ...validDue ? { due: validDue } : {},
          ...validCompletedAt ? { completedAt: validCompletedAt } : {}
        });
      } catch {
      }
    }
    return result;
  }
  function parseWorkspaceMetaMarkdown(markdown) {
    const clean = markdown.charCodeAt(0) === 65279 ? markdown.slice(1) : markdown;
    const fmMatch = clean.match(
      /^---[ \t]*\r?\n(?:---[ \t]*(?:\r?\n|$)|([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$))([\s\S]*)$/
    );
    if (!fmMatch || fmMatch[1] === void 0) {
      return null;
    }
    const fm = fmMatch[1];
    const body = fmMatch[2] ?? "";
    let type = null;
    let phase = "dump";
    const fmLists = {
      nowOrder: [],
      triageQueue: [],
      laterOrder: []
    };
    let currentFmListKey = null;
    for (const rawLine of fm.split(/\r?\n/)) {
      const trimmed = rawLine.trim();
      if (trimmed.length === 0 || trimmed.startsWith("#")) {
        if (trimmed.length === 0) {
          currentFmListKey = null;
        }
        continue;
      }
      if (currentFmListKey && /^\s*-(?:\s+.*)?$/.test(rawLine)) {
        const item = normalizeFrontmatterLink2(rawLine.replace(/^\s*-(?:\s+|$)/, ""));
        if (item.length > 0 && !fmLists[currentFmListKey].includes(item)) {
          fmLists[currentFmListKey].push(item);
        }
        continue;
      }
      if (/^[ \t]+/.test(rawLine)) {
        continue;
      }
      currentFmListKey = null;
      const colonIdx = rawLine.indexOf(":");
      if (colonIdx === -1) {
        continue;
      }
      const key = rawLine.slice(0, colonIdx).trim();
      const rawVal = rawLine.slice(colonIdx + 1).trim();
      if (key === "type") {
        type = unquoteScalar2(rawVal);
      } else if (key === "phase") {
        const parsedPhase = unquoteScalar2(rawVal);
        if (isValidPhase(parsedPhase)) {
          phase = parsedPhase;
        }
      } else if (key === "nowOrder" || key === "triageQueue" || key === "laterOrder") {
        if (rawVal === "") {
          currentFmListKey = key;
        } else if (rawVal.startsWith("[") && rawVal.endsWith("]")) {
          const inner = rawVal.slice(1, -1).trim();
          if (inner.length > 0) {
            for (const part of inner.split(",")) {
              const normalized = normalizeFrontmatterLink2(part);
              if (normalized.length > 0 && !fmLists[key].includes(normalized)) {
                fmLists[key].push(normalized);
              }
            }
          }
        }
      }
    }
    if (type !== WORKSPACE_META_FRONTMATTER_TYPE) {
      return null;
    }
    const sectionHeaders = [...body.matchAll(/^[ \t]*##[ \t]+([A-Za-z0-9_-]+)[ \t]*$/gim)];
    const sections = {};
    for (let i = 0; i < sectionHeaders.length; i++) {
      const headerMatch = sectionHeaders[i];
      const headerName = headerMatch[1].toLowerCase();
      const startIndex = headerMatch.index + headerMatch[0].length;
      const endIndex = i + 1 < sectionHeaders.length ? sectionHeaders[i + 1].index : body.length;
      sections[headerName] = body.slice(startIndex, endIndex);
    }
    const nowOrder = "now" in sections ? extractSectionListItems(sections["now"]) : fmLists["nowOrder"] ?? [];
    const triageQueue = "triage" in sections ? extractSectionListItems(sections["triage"]) : fmLists["triageQueue"] ?? [];
    const laterOrder = "later" in sections ? extractSectionListItems(sections["later"]) : fmLists["laterOrder"] ?? [];
    const externalTasks = "external" in sections ? extractExternalTasksSection(sections["external"]) : [];
    return {
      version: 1,
      phase,
      nowOrder,
      triageQueue,
      laterOrder,
      ...externalTasks.length > 0 ? { externalTasks } : {}
    };
  }

  // src/core/fuzzy.ts
  function normalizeSearchLimit(raw, fallback, min = 0) {
    if (raw === void 0 || Number.isNaN(raw)) {
      return fallback;
    }
    if (!Number.isFinite(raw)) {
      return raw > 0 ? Number.POSITIVE_INFINITY : min;
    }
    return Math.max(min, Math.floor(raw));
  }
  var GENERATED_TASK_ID_RE = /^\d{4}-\d{2}-\d{2}-\d{4}-[a-z0-9]{4}(?:-(.+))?$/;
  var EXTERNAL_TASK_ID_RE = /^ext-[0-9a-f]{8}(?:-(.+))?$/;
  var MIN_LITERAL_STRUCTURED_ID_QUERY_LEN = 5;
  function scoreTaskIdLower(idLower, needle) {
    const structuredMatch = GENERATED_TASK_ID_RE.exec(idLower) ?? EXTERNAL_TASK_ID_RE.exec(idLower);
    if (!structuredMatch) {
      return fuzzyScoreLower(idLower, needle);
    }
    const slugLower = structuredMatch[1];
    const slugScore = slugLower ? fuzzyScoreLower(slugLower, needle) : 0;
    const literalIdScore = needle.length >= MIN_LITERAL_STRUCTURED_ID_QUERY_LEN && idLower.includes(needle) ? fuzzyScoreLower(idLower, needle) : 0;
    return Math.max(slugScore, literalIdScore);
  }
  function scoreTaskSearchMatch(title, id, query) {
    const needle = query.trim().toLowerCase();
    if (needle.length === 0) {
      return 0;
    }
    const titleScore = fuzzyScoreLower(title.toLowerCase(), needle);
    const idScore = scoreTaskIdLower(id.toLowerCase(), needle);
    if (titleScore === 0 && idScore === 0) {
      return null;
    }
    return Math.round(Math.max(titleScore * 1.2, idScore));
  }
  function fuzzySearchTasks(tasks, query, state, options) {
    const q = query.trim().toLowerCase();
    const limit = normalizeSearchLimit(options?.limit, 10, 0);
    const excludeSet = options?.excludeIds ? new Set(options.excludeIds) : null;
    const nowSet = new Set(state?.nowOrder ?? []);
    const triageSet = new Set(state?.triageQueue ?? []);
    const laterSet = new Set(state?.laterOrder ?? []);
    const results = [];
    for (const task of tasks) {
      if (excludeSet?.has(task.id)) {
        continue;
      }
      if (!q) {
        results.push({
          task,
          score: 0,
          inAgenda: nowSet.has(task.id),
          inTriage: triageSet.has(task.id),
          inLater: laterSet.has(task.id)
        });
        continue;
      }
      const score = scoreTaskSearchMatch(task.title, task.id, q);
      if (score !== null) {
        results.push({
          task,
          score,
          inAgenda: nowSet.has(task.id),
          inTriage: triageSet.has(task.id),
          inLater: laterSet.has(task.id)
        });
      }
    }
    results.sort((a, b) => {
      if (b.score !== a.score) {
        return b.score - a.score;
      }
      if (a.task.status !== b.task.status) {
        return a.task.status === "todo" ? -1 : 1;
      }
      return a.task.title.localeCompare(b.task.title);
    });
    return results.slice(0, limit);
  }
  function scoreMarkdownPathPartsLower(rawPath, needleLower) {
    const normalizedLower = rawPath.replace(/\\/g, "/").toLowerCase();
    const slashIdx = normalizedLower.lastIndexOf("/");
    const dirPrefixLower = slashIdx === -1 ? "" : normalizedLower.slice(0, slashIdx + 1);
    const baseLower = slashIdx === -1 ? normalizedLower : normalizedLower.slice(slashIdx + 1);
    const hasMdExt = baseLower.endsWith(".md");
    const stemLower = hasMdExt ? baseLower.slice(0, -3) : baseLower;
    const structuredMatch = GENERATED_TASK_ID_RE.exec(stemLower) ?? EXTERNAL_TASK_ID_RE.exec(stemLower);
    if (!structuredMatch) {
      const stemScore2 = fuzzyScoreLower(stemLower, needleLower);
      const baseScore2 = hasMdExt ? fuzzyScoreLower(baseLower, needleLower) : stemScore2;
      const rawLower = rawPath.toLowerCase();
      const fullScore2 = rawLower === baseLower ? baseScore2 : fuzzyScoreLower(rawLower, needleLower);
      return { stemScore: stemScore2, baseScore: baseScore2, fullScore: fullScore2 };
    }
    const slugLower = structuredMatch[1] ?? "";
    const searchableBaseLower = slugLower ? hasMdExt ? `${slugLower}.md` : slugLower : "";
    const searchablePathLower = dirPrefixLower ? `${dirPrefixLower}${searchableBaseLower}` : searchableBaseLower;
    let stemScore = slugLower ? fuzzyScoreLower(slugLower, needleLower) : 0;
    let baseScore = searchableBaseLower ? fuzzyScoreLower(searchableBaseLower, needleLower) : 0;
    let fullScore = searchablePathLower ? fuzzyScoreLower(searchablePathLower, needleLower) : 0;
    if (needleLower.length >= MIN_LITERAL_STRUCTURED_ID_QUERY_LEN) {
      const rawLower = rawPath.toLowerCase();
      if (stemLower.includes(needleLower)) {
        stemScore = Math.max(stemScore, fuzzyScoreLower(stemLower, needleLower));
      }
      if (baseLower.includes(needleLower)) {
        baseScore = Math.max(baseScore, fuzzyScoreLower(baseLower, needleLower));
      }
      if (rawLower.includes(needleLower) || normalizedLower.includes(needleLower)) {
        fullScore = Math.max(fullScore, fuzzyScoreLower(normalizedLower, needleLower));
      }
    }
    return { stemScore, baseScore, fullScore };
  }
  function scoreMarkdownFileSearchMatch(rawPath, query, title) {
    const needle = query.trim().toLowerCase();
    if (needle.length === 0) {
      return 0;
    }
    const { stemScore, baseScore, fullScore } = scoreMarkdownPathPartsLower(rawPath, needle);
    const pathScore = Math.max(stemScore * 1.15, baseScore * 1.1, fullScore);
    const titleScore = title ? fuzzyScoreLower(title.toLowerCase(), needle) * 1.2 : 0;
    if (pathScore === 0 && titleScore === 0) {
      return null;
    }
    return Math.round(Math.max(titleScore, pathScore));
  }
  function normalizeVaultFolder(folder) {
    const clean = folder.trim().replace(/\\/g, "/").replace(/^(?:\/+|\.\/)+/, "").replace(/\/+$/g, "");
    return clean === "." ? "" : clean;
  }
  function fuzzyScoreLower(haystackLower, needleLower) {
    if (haystackLower === needleLower) {
      return 1e3;
    }
    const prefixScore = Math.min(990, 600 + needleLower.length * 10);
    if (haystackLower.startsWith(needleLower)) {
      return prefixScore;
    }
    const subIdx = haystackLower.indexOf(needleLower);
    if (subIdx !== -1) {
      const boundaryBonus = subIdx === 0 || " -_/\\.".includes(haystackLower[subIdx - 1] ?? "") ? 150 : 0;
      return Math.min(
        prefixScore - 1,
        Math.max(10, 400 + boundaryBonus + needleLower.length * 8 - subIdx * 2)
      );
    }
    let hIdx = 0;
    let score = 0;
    let consecutive = 0;
    for (let nIdx = 0; nIdx < needleLower.length; nIdx++) {
      const ch = needleLower[nIdx];
      let found = false;
      while (hIdx < haystackLower.length) {
        if (haystackLower[hIdx] === ch) {
          found = true;
          let charScore = 10;
          if (hIdx === 0 || " -_/\\.".includes(haystackLower[hIdx - 1] ?? "")) {
            charScore += 40;
          }
          charScore += consecutive * 20;
          consecutive++;
          score += charScore;
          hIdx++;
          break;
        }
        consecutive = 0;
        hIdx++;
      }
      if (!found) {
        return 0;
      }
    }
    return Math.min(599, Math.max(1, score));
  }
  function fastSearchVaultIndex(index, query, options) {
    const q = query.trim().toLowerCase();
    const limit = normalizeSearchLimit(options?.limit, 5, 1);
    const excludePaths = options?.excludePaths;
    if (!q) {
      const initial = [];
      for (const entry of index) {
        if (excludePaths?.has(entry.path)) continue;
        initial.push({
          path: entry.path,
          folder: entry.folder,
          stem: entry.stem,
          score: 0
        });
        if (initial.length >= limit) break;
      }
      return initial;
    }
    const top = [];
    for (const entry of index) {
      if (excludePaths?.has(entry.path)) continue;
      const stemScore = fuzzyScoreLower(entry.stemLower, q);
      const pathScore = fuzzyScoreLower(entry.pathLower, q);
      if (stemScore === 0 && pathScore === 0) {
        continue;
      }
      const best = Math.round(Math.max(stemScore * 1.15, pathScore));
      if (top.length === limit && best <= top[top.length - 1].score) {
        continue;
      }
      const candidate = {
        path: entry.path,
        folder: entry.folder,
        stem: entry.stem,
        score: best
      };
      let insertAt = top.length;
      while (insertAt > 0 && top[insertAt - 1].score < best) {
        insertAt--;
      }
      top.splice(insertAt, 0, candidate);
      if (top.length > limit) {
        top.pop();
      }
    }
    return top;
  }

  // src/core/interactions.ts
  var hasOwn2 = Object.prototype.hasOwnProperty;
  function getOwnTask2(tasks, taskId) {
    return hasOwn2.call(tasks, taskId) ? tasks[taskId] : void 0;
  }
  var PHASE_ORDER = ["dump", "triage", "agenda"];
  function cycleWorkflowPhase(current, direction) {
    const idx = PHASE_ORDER.indexOf(current);
    return PHASE_ORDER[(idx + direction + PHASE_ORDER.length) % PHASE_ORDER.length];
  }
  function deleteLastWord(text) {
    return text.replace(/\s*\S+\s*$/, "");
  }
  function isHighSurrogate(code) {
    return code >= 55296 && code <= 56319;
  }
  function isLowSurrogate(code) {
    return code >= 56320 && code <= 57343;
  }
  function clampCursor(text, cursor) {
    if (!Number.isFinite(cursor)) {
      return text.length;
    }
    let pos = Math.max(0, Math.min(text.length, Math.floor(cursor)));
    if (pos > 0 && pos < text.length && isLowSurrogate(text.charCodeAt(pos)) && isHighSurrogate(text.charCodeAt(pos - 1))) {
      pos--;
    }
    return pos;
  }
  function deleteWordBeforeCursor(text, cursor) {
    const pos = clampCursor(text, cursor);
    const before = deleteLastWord(text.slice(0, pos));
    return {
      text: before + text.slice(pos),
      cursor: before.length
    };
  }
  function deleteWordAfterCursor(text, cursor) {
    const pos = clampCursor(text, cursor);
    const nextPos = moveCursorWordRight(text, pos);
    return {
      text: text.slice(0, pos) + text.slice(nextPos),
      cursor: pos
    };
  }
  function deleteToLineStart(text, cursor) {
    const pos = clampCursor(text, cursor);
    return {
      text: text.slice(pos),
      cursor: 0
    };
  }
  function deleteToLineEnd(text, cursor) {
    const pos = clampCursor(text, cursor);
    return {
      text: text.slice(0, pos),
      cursor: pos
    };
  }
  function moveCursorWordRight(text, cursor) {
    let pos = clampCursor(text, cursor);
    while (pos < text.length && /\s/.test(text[pos])) {
      pos++;
    }
    while (pos < text.length && !/\s/.test(text[pos])) {
      pos++;
    }
    return pos;
  }
  function findTimelineSearchMatches(slots, query) {
    const needle = query.trim().toLowerCase();
    if (needle.length === 0) {
      return [];
    }
    const matches = [];
    for (let i = 0; i < slots.length; i++) {
      const slot = slots[i];
      if (slot.kind === "task" && slot.task && slot.task.title.toLowerCase().includes(needle)) {
        matches.push(i);
      } else if (slot.kind === "ghost" && "ghost gap".includes(needle)) {
        matches.push(i);
      }
    }
    return matches;
  }
  function findLaterSearchMatches(tasks, query) {
    const needle = query.trim().toLowerCase();
    if (needle.length === 0) {
      return [];
    }
    const matches = [];
    for (let i = 0; i < tasks.length; i++) {
      const task = tasks[i];
      if (task && task.title.toLowerCase().includes(needle)) {
        matches.push(i);
      }
    }
    return matches;
  }
  function resolveNextSearchMatchIndex(matches, currentIndex, direction, includeCurrent = false) {
    if (matches.length === 0) {
      return null;
    }
    if (direction === 1) {
      const next = matches.find((idx) => includeCurrent ? idx >= currentIndex : idx > currentIndex);
      return next ?? matches[0];
    }
    for (let i = matches.length - 1; i >= 0; i--) {
      const idx = matches[i];
      if (includeCurrent ? idx <= currentIndex : idx < currentIndex) {
        return idx;
      }
    }
    return matches[matches.length - 1];
  }
  function resolveContextualQuickAdd(ctx, translate = t) {
    if (ctx.laterOpen) {
      const afterTaskId = ctx.selectedLaterTaskId ?? null;
      return {
        placement: { target: "later-after", afterTaskId },
        promptLabel: translate(afterTaskId ? "quickAdd.laterBelow.label" : "quickAdd.later.label"),
        placeholder: translate(
          afterTaskId ? "quickAdd.laterBelow.placeholder" : "quickAdd.later.placeholder"
        )
      };
    }
    if (ctx.phase === "triage") {
      return {
        placement: { target: "triage-next" },
        promptLabel: translate("quickAdd.triageNext.label"),
        placeholder: translate("quickAdd.triageNext.placeholder")
      };
    }
    const selected = ctx.timeline[ctx.selectedIndex];
    if (selected?.kind === "task" && !selected.anchored && selected.task) {
      return {
        placement: { target: "now-after", afterTaskId: selected.task.id },
        promptLabel: translate("quickAdd.belowCursor.label"),
        placeholder: translate("quickAdd.belowCursor.placeholder")
      };
    }
    if (selected) {
      const nextLiquid = ctx.timeline.slice(ctx.selectedIndex + 1).find((slot) => slot.kind === "task" && !slot.anchored && slot.task !== void 0);
      return {
        placement: nextLiquid?.task ? { target: "now-after", beforeTaskId: nextLiquid.task.id } : { target: "now-after" },
        promptLabel: translate("quickAdd.belowCursor.label"),
        placeholder: translate("quickAdd.belowCursor.placeholder")
      };
    }
    return {
      placement: { target: "now-after" },
      promptLabel: translate("quickAdd.agenda.label"),
      placeholder: translate("quickAdd.agenda.placeholder")
    };
  }
  function formatQuickAddStatus(title, placement, translate = t) {
    if (placement.target === "now-after") {
      return translate("status.addedAgenda", { title });
    }
    if (placement.target === "later-after") {
      return translate("status.addedLater", { title });
    }
    if (placement.target === "triage-next") {
      return translate("status.addedTriageNext", { title });
    }
    return translate("status.appendedTriage", { title });
  }
  function isPinnedDoneTask(task) {
    return Boolean(task) && task.status === "done" && Boolean(task.completedAt) && isValidIsoTimestamp(task.completedAt);
  }
  function getLiquidReorderTargetIndex(state, taskId, delta) {
    const target = getOwnTask2(state.tasks, taskId);
    if (!target || target.anchored || isPinnedDoneTask(target)) {
      return null;
    }
    const currentIdx = state.nowOrder.indexOf(taskId);
    if (currentIdx === -1) {
      return null;
    }
    let targetIdx = currentIdx + delta;
    while (targetIdx >= 0 && targetIdx < state.nowOrder.length) {
      const neighbor = getOwnTask2(state.tasks, state.nowOrder[targetIdx]);
      if (!isPinnedDoneTask(neighbor)) {
        return targetIdx;
      }
      targetIdx += delta;
    }
    return null;
  }
  function canReorderLiquidTask(state, taskId, delta) {
    return getLiquidReorderTargetIndex(state, taskId, delta) !== null;
  }
  function getSubAgendaLiquidReorderSteps(state, parentTaskId, taskId, delta, precomputedDirectIds) {
    const parent = getOwnTask2(state.tasks, parentTaskId);
    const target = getOwnTask2(state.tasks, taskId);
    if (!parent || !target || target.anchored || isPinnedDoneTask(target)) {
      return null;
    }
    const directIds = precomputedDirectIds ?? getDirectLinkedTaskIds(parent, Object.values(state.tasks), {
      includeDone: true
    });
    const currentPos = directIds.indexOf(taskId);
    if (currentPos === -1) {
      return null;
    }
    let nextPos = currentPos + delta;
    while (nextPos >= 0 && nextPos < directIds.length) {
      const neighbor = getOwnTask2(state.tasks, directIds[nextPos]);
      if (!isPinnedDoneTask(neighbor)) {
        return nextPos - currentPos;
      }
      nextPos += delta;
    }
    return null;
  }
  function canReorderSubAgendaLiquidTask(state, parentTaskId, taskId, delta, precomputedDirectIds) {
    return getSubAgendaLiquidReorderSteps(state, parentTaskId, taskId, delta, precomputedDirectIds) !== null;
  }
  function computeLiquidDropTargetIndex(timelineSlots, nowOrder, draggedTaskId, dropBeforeSlotIndex) {
    const currentIdx = nowOrder.indexOf(draggedTaskId);
    if (currentIdx === -1 || Number.isNaN(dropBeforeSlotIndex)) {
      return null;
    }
    const clampedDrop = Math.max(0, Math.min(Math.floor(dropBeforeSlotIndex), timelineSlots.length));
    const remainingNow = nowOrder.filter((id) => id !== draggedTaskId);
    const remainingSet = new Set(remainingNow);
    const isAnchorable = (slot) => slot.kind === "task" && !slot.done && Boolean(slot.taskId) && slot.taskId !== draggedTaskId && remainingSet.has(slot.taskId);
    let minIdxAfterPriorStones = 0;
    for (let i = 0; i < clampedDrop; i++) {
      const slot = timelineSlots[i];
      if (slot.anchored && isAnchorable(slot)) {
        const stoneIdx = remainingNow.indexOf(slot.taskId);
        if (stoneIdx !== -1 && stoneIdx + 1 > minIdxAfterPriorStones) {
          minIdxAfterPriorStones = stoneIdx + 1;
        }
      }
    }
    let maxIdxBeforeLaterStones = remainingNow.length;
    for (let i = clampedDrop; i < timelineSlots.length; i++) {
      const slot = timelineSlots[i];
      if (slot.anchored && isAnchorable(slot)) {
        const stoneIdx = remainingNow.indexOf(slot.taskId);
        if (stoneIdx !== -1 && stoneIdx < maxIdxBeforeLaterStones) {
          maxIdxBeforeLaterStones = stoneIdx;
        }
      }
    }
    let nextAnchorId = null;
    let minLaterLiquidIdx = remainingNow.length;
    for (let i = clampedDrop; i < timelineSlots.length; i++) {
      const slot = timelineSlots[i];
      if (isAnchorable(slot)) {
        if (nextAnchorId === null) {
          nextAnchorId = slot.taskId;
        }
        if (!slot.anchored) {
          const idx = remainingNow.indexOf(slot.taskId);
          if (idx !== -1 && idx < minLaterLiquidIdx) {
            minLaterLiquidIdx = idx;
          }
        }
      }
    }
    let prevAnchorId = null;
    for (let i = clampedDrop - 1; i >= 0; i--) {
      const slot = timelineSlots[i];
      if (isAnchorable(slot)) {
        prevAnchorId = slot.taskId;
        break;
      }
    }
    let targetIdx = currentIdx;
    if (nextAnchorId !== null) {
      targetIdx = Math.min(remainingNow.indexOf(nextAnchorId), minLaterLiquidIdx);
    } else if (prevAnchorId !== null) {
      targetIdx = remainingNow.indexOf(prevAnchorId) + 1;
    }
    if (minIdxAfterPriorStones <= maxIdxBeforeLaterStones) {
      targetIdx = Math.max(minIdxAfterPriorStones, Math.min(maxIdxBeforeLaterStones, targetIdx));
    } else {
      targetIdx = Math.max(minIdxAfterPriorStones, targetIdx);
    }
    const clampedTarget = Math.max(0, Math.min(targetIdx, nowOrder.length - 1));
    return clampedTarget === currentIdx ? null : clampedTarget;
  }
  function computeSubAgendaLiquidDropSteps(timelineSlots, directTaskIds, draggedTaskId, dropBeforeSlotIndex) {
    const currentIdx = directTaskIds.indexOf(draggedTaskId);
    if (currentIdx === -1) {
      return 0;
    }
    const targetIdx = computeLiquidDropTargetIndex(
      timelineSlots,
      directTaskIds,
      draggedTaskId,
      dropBeforeSlotIndex
    );
    if (targetIdx === null) {
      return 0;
    }
    return targetIdx - currentIdx;
  }
  function computeArrangeCardDropZone(clientY, rectTop, rectHeight, allowGroupInto) {
    if (!Number.isFinite(rectHeight) || rectHeight <= 0) {
      return "before";
    }
    if (!allowGroupInto) {
      return clientY < rectTop + rectHeight / 2 ? "before" : "after";
    }
    const edgeZone = Math.min(16, rectHeight * 0.25);
    if (clientY < rectTop + edgeZone) {
      return "before";
    }
    if (clientY > rectTop + rectHeight - edgeZone) {
      return "after";
    }
    return "into";
  }
  function findGroupParentCandidates(state, childTaskIds, query, options) {
    const q = query.trim().toLowerCase();
    const rawLimit = options?.limit;
    const limit = rawLimit === void 0 || Number.isNaN(rawLimit) ? 20 : !Number.isFinite(rawLimit) ? rawLimit > 0 ? Number.POSITIVE_INFINITY : 0 : Math.max(0, Math.floor(rawLimit));
    const sourceParentId = options?.sourceParentId ?? null;
    const taskMap = options?.taskMap ?? toTaskMap(Object.values(state.tasks));
    const validChildIds = childTaskIds.filter((id) => taskMap.has(id));
    const sourceParent = sourceParentId ? taskMap.get(sourceParentId) ?? getOwnTask2(state.tasks, sourceParentId) : void 0;
    const sourceParentHasLinks = Boolean(
      sourceParent && (sourceParent.links.length > 0 || sourceParent.body !== void 0 && sourceParent.body.length > 0)
    );
    let sharedLinkIndex = options?.linkIndex;
    if (!sharedLinkIndex && sourceParentHasLinks) {
      sharedLinkIndex = buildTaskLinkIndex(taskMap);
    }
    const excluded = new Set(validChildIds);
    if (sourceParentId) {
      excluded.add(sourceParentId);
    }
    const nowSet = new Set(state.nowOrder);
    const triageSet = new Set(state.triageQueue);
    const laterSet = new Set(state.laterOrder);
    let currentOrder;
    if (sourceParentId) {
      currentOrder = sourceParent && sourceParentHasLinks ? getDirectLinkedTaskIds(sourceParent, taskMap, {
        includeDone: true,
        linkIndex: sharedLinkIndex
      }) : [];
    } else {
      currentOrder = state.nowOrder;
    }
    const currentPosMap = /* @__PURE__ */ new Map();
    for (let i = 0; i < currentOrder.length; i++) {
      currentPosMap.set(currentOrder[i], i);
    }
    const results = [];
    for (const task of taskMap.values()) {
      if (excluded.has(task.id) || isExternalTask(task)) {
        continue;
      }
      const currentPos = currentPosMap.get(task.id) ?? Number.MAX_SAFE_INTEGER;
      const inCurrentAgenda = currentPos !== Number.MAX_SAFE_INTEGER;
      if (!q) {
        results.push({
          task,
          score: inCurrentAgenda ? 100 : 0,
          inCurrentAgenda,
          inAgenda: nowSet.has(task.id),
          inTriage: triageSet.has(task.id),
          inLater: laterSet.has(task.id),
          currentPos
        });
        continue;
      }
      const baseScore = scoreTaskSearchMatch(task.title, task.id, q);
      if (baseScore !== null) {
        const localBoost = inCurrentAgenda ? 120 : 0;
        results.push({
          task,
          score: baseScore + localBoost,
          inCurrentAgenda,
          inAgenda: nowSet.has(task.id),
          inTriage: triageSet.has(task.id),
          inLater: laterSet.has(task.id),
          currentPos
        });
      }
    }
    results.sort((a, b) => {
      if (!q) {
        if (a.inCurrentAgenda !== b.inCurrentAgenda) {
          return a.inCurrentAgenda ? -1 : 1;
        }
        if (a.task.status !== b.task.status) {
          return a.task.status === "todo" ? -1 : 1;
        }
        if (a.inCurrentAgenda && b.inCurrentAgenda && a.currentPos !== b.currentPos) {
          return a.currentPos - b.currentPos;
        }
        return a.task.title.localeCompare(b.task.title);
      }
      if (b.score !== a.score) {
        return b.score - a.score;
      }
      if (a.inCurrentAgenda !== b.inCurrentAgenda) {
        return a.inCurrentAgenda ? -1 : 1;
      }
      if (a.task.status !== b.task.status) {
        return a.task.status === "todo" ? -1 : 1;
      }
      return a.task.title.localeCompare(b.task.title);
    });
    return results.slice(0, limit).map(({ currentPos: _pos, ...rest }) => rest);
  }
  function formatDuration(minutes) {
    if (!Number.isFinite(minutes) || minutes <= 0) {
      return "0m";
    }
    const rounded = Math.round(minutes);
    if (rounded <= 60) {
      return `${rounded}m`;
    }
    const hours = Math.floor(rounded / 60);
    const remainingMinutes = rounded % 60;
    if (remainingMinutes === 0) {
      return `${hours}h`;
    }
    return `${hours}h ${remainingMinutes}m`;
  }
  function formatDurationBadge(ownDurationMinutes, rollupDurationMinutes, linkedTodoCount) {
    if (!Number.isFinite(rollupDurationMinutes) || Math.round(rollupDurationMinutes) <= 0) {
      return "";
    }
    const safeOwn = Math.round(
      Math.max(0, Number.isFinite(ownDurationMinutes) ? ownDurationMinutes : 0)
    );
    const safeLinked = Number.isFinite(linkedTodoCount) ? Math.max(0, Math.floor(linkedTodoCount)) : 0;
    if (safeLinked > 0 && Math.round(rollupDurationMinutes) !== safeOwn) {
      if (safeOwn === 0) {
        return `${formatDuration(rollupDurationMinutes)} (${safeLinked} ${safeLinked === 1 ? "link" : "links"})`;
      }
      return `${formatDuration(rollupDurationMinutes)} (${formatDuration(safeOwn)} + ${safeLinked})`;
    }
    return formatDuration(rollupDurationMinutes);
  }

  // src/core/timeline.ts
  var MS_PER_MINUTE = 6e4;
  function floorToMinuteMs(ms) {
    return Math.floor(ms / MS_PER_MINUTE) * MS_PER_MINUTE;
  }
  function createPinnedDoneSlot(pinned) {
    const minuteMs = floorToMinuteMs(pinned.completedMs);
    return createTaskSlot(pinned.task, minuteMs, minuteMs, 0, pinned.linkedTodoCount);
  }
  function mergePinnedDoneSlots(slots, pinnedDone, taskIndexMap) {
    if (pinnedDone.length === 0) {
      return slots;
    }
    const sortedPinned = [...pinnedDone].sort(
      (a, b) => a.completedMs !== b.completedMs ? a.completedMs - b.completedMs : a.index - b.index
    );
    const merged = [];
    let pIdx = 0;
    for (const slot of slots) {
      const slotStartMinuteMs = floorToMinuteMs(slot.start.getTime());
      const slotTaskIdx = slot.kind === "task" ? taskIndexMap.get(slot.task.id) ?? Number.MAX_SAFE_INTEGER : Number.MAX_SAFE_INTEGER;
      while (pIdx < sortedPinned.length) {
        const pinned = sortedPinned[pIdx];
        const pinnedMinuteMs = floorToMinuteMs(pinned.completedMs);
        if (pinnedMinuteMs < slotStartMinuteMs || pinnedMinuteMs === slotStartMinuteMs && pinned.index < slotTaskIdx) {
          merged.push(createPinnedDoneSlot(pinned));
          pIdx++;
        } else {
          break;
        }
      }
      merged.push(slot);
    }
    while (pIdx < sortedPinned.length) {
      const pinned = sortedPinned[pIdx];
      merged.push(createPinnedDoneSlot(pinned));
      pIdx++;
    }
    return merged;
  }
  function parseStoneDueMs(task, timeOptions) {
    if (!task.due) {
      throw new Error(`Anchored task "${task.id}" is missing a required "due" timestamp.`);
    }
    const parsed = parseTimestampInTimeZone(task.due, timeOptions);
    if (Number.isNaN(parsed)) {
      throw new Error(`Anchored task "${task.id}" has an invalid "due" timestamp: "${task.due}".`);
    }
    return parsed;
  }
  function createTaskSlot(task, startMs, endMs, durationMinutes, linkedTodoCount) {
    return {
      kind: "task",
      task,
      start: new Date(startMs),
      end: new Date(endMs),
      durationMinutes,
      anchored: task.anchored,
      linkedTodoCount
    };
  }
  function createGhostSlot(startMs, endMs, beforeStoneTaskId, beforeLiquidTaskId) {
    const durationMinutes = Math.round((endMs - startMs) / MS_PER_MINUTE);
    const slot = {
      kind: "ghost",
      start: new Date(startMs),
      end: new Date(endMs),
      durationMinutes,
      beforeStoneTaskId
    };
    if (beforeLiquidTaskId !== void 0) {
      slot.beforeLiquidTaskId = beforeLiquidTaskId;
    }
    return slot;
  }
  function calculateTimeline(tasks, currentTime, taskLookup, timeOptions, precomputedLinkIndex, excludeRollupTaskIds) {
    const nowMs = currentTime.getTime();
    if (Number.isNaN(nowMs)) {
      throw new Error("Invalid currentTime provided to calculateTimeline.");
    }
    const lookupMap = toTaskMap(taskLookup ?? tasks);
    const excludedRollupSet = excludeRollupTaskIds ? excludeRollupTaskIds instanceof Set ? excludeRollupTaskIds : new Set(excludeRollupTaskIds) : void 0;
    const rawStones = [];
    const liquidTasks = [];
    const pinnedDoneTasks = [];
    const taskIndexMap = /* @__PURE__ */ new Map();
    let linkIndex = precomputedLinkIndex;
    const getLinkIndex = () => {
      if (!linkIndex) {
        linkIndex = buildTaskLinkIndex(lookupMap);
      }
      return linkIndex;
    };
    const currentPriorStoneIds = [];
    for (let i = 0; i < tasks.length; i++) {
      const task = tasks[i];
      taskIndexMap.set(task.id, i);
      const isDone = task.status === "done";
      if (task.anchored && !isDone) {
        rawStones.push({ task, dueMs: parseStoneDueMs(task, timeOptions), index: i });
        currentPriorStoneIds.push(task.id);
      } else {
        if (task.anchored) {
          parseStoneDueMs(task, timeOptions);
        }
        const summary = calculateRollupSummary(
          task.id,
          lookupMap,
          task.links.length > 0 ? getLinkIndex() : void 0,
          excludedRollupSet
        );
        if (isDone && task.completedAt) {
          const completedMs = parseTimestampInTimeZone(task.completedAt, timeOptions);
          if (!Number.isNaN(completedMs)) {
            pinnedDoneTasks.push({
              task,
              completedMs,
              index: i,
              linkedTodoCount: summary.linkedTodoCount
            });
            continue;
          }
        }
        liquidTasks.push({
          task,
          durationMinutes: isDone ? 0 : summary.rollupMinutes,
          linkedTodoCount: summary.linkedTodoCount,
          priorStoneCount: currentPriorStoneIds.length
        });
      }
    }
    rawStones.sort((a, b) => a.dueMs !== b.dueMs ? a.dueMs - b.dueMs : a.index - b.index);
    const resolvedStones = [];
    const resolvedStoneMap = /* @__PURE__ */ new Map();
    let stoneCursorMs = nowMs;
    for (const entry of rawStones) {
      const isDone = entry.task.status === "done";
      const summary = calculateRollupSummary(
        entry.task.id,
        lookupMap,
        entry.task.links.length > 0 ? getLinkIndex() : void 0,
        excludedRollupSet
      );
      const durationMinutes = isDone ? 0 : summary.rollupMinutes;
      const startMs = Math.max(entry.dueMs, stoneCursorMs);
      const endMs = startMs + durationMinutes * MS_PER_MINUTE;
      const resolved = {
        task: entry.task,
        startMs,
        endMs,
        durationMinutes,
        linkedTodoCount: summary.linkedTodoCount
      };
      resolvedStones.push(resolved);
      resolvedStoneMap.set(entry.task.id, resolved);
      stoneCursorMs = endMs;
    }
    const priorStoneMaxEndMs = new Array(currentPriorStoneIds.length + 1);
    priorStoneMaxEndMs[0] = nowMs;
    for (let k = 0; k < currentPriorStoneIds.length; k++) {
      const stone = resolvedStoneMap.get(currentPriorStoneIds[k]);
      priorStoneMaxEndMs[k + 1] = Math.max(priorStoneMaxEndMs[k], stone ? stone.endMs : nowMs);
    }
    const slots = [];
    let cursorMs = nowMs;
    let stoneIdx = 0;
    for (const liquid of liquidTasks) {
      const liquidDurationMs = liquid.durationMinutes * MS_PER_MINUTE;
      const minStartMs = priorStoneMaxEndMs[liquid.priorStoneCount];
      while (stoneIdx < resolvedStones.length) {
        const stone = resolvedStones[stoneIdx];
        if (cursorMs >= stone.startMs) {
          slots.push(
            createTaskSlot(
              stone.task,
              stone.startMs,
              stone.endMs,
              stone.durationMinutes,
              stone.linkedTodoCount
            )
          );
          cursorMs = stone.endMs;
          stoneIdx++;
          continue;
        }
        const gapMs = stone.startMs - cursorMs;
        if (liquidDurationMs <= gapMs && minStartMs <= cursorMs) {
          break;
        }
        if (Math.round(gapMs / MS_PER_MINUTE) > 0) {
          slots.push(createGhostSlot(cursorMs, stone.startMs, stone.task.id, liquid.task.id));
        }
        slots.push(
          createTaskSlot(
            stone.task,
            stone.startMs,
            stone.endMs,
            stone.durationMinutes,
            stone.linkedTodoCount
          )
        );
        cursorMs = stone.endMs;
        stoneIdx++;
      }
      if (cursorMs < minStartMs) {
        cursorMs = minStartMs;
      }
      const endMs = cursorMs + liquidDurationMs;
      slots.push(
        createTaskSlot(
          liquid.task,
          cursorMs,
          endMs,
          liquid.durationMinutes,
          liquid.linkedTodoCount
        )
      );
      cursorMs = endMs;
    }
    while (stoneIdx < resolvedStones.length) {
      const stone = resolvedStones[stoneIdx];
      if (cursorMs < stone.startMs && Math.round((stone.startMs - cursorMs) / MS_PER_MINUTE) > 0) {
        slots.push(createGhostSlot(cursorMs, stone.startMs, stone.task.id));
      }
      slots.push(
        createTaskSlot(
          stone.task,
          stone.startMs,
          stone.endMs,
          stone.durationMinutes,
          stone.linkedTodoCount
        )
      );
      cursorMs = stone.endMs;
      stoneIdx++;
    }
    return mergePinnedDoneSlots(slots, pinnedDoneTasks, taskIndexMap);
  }

  // src/core/unfold.ts
  var MS_PER_MINUTE2 = 6e4;
  function buildRootRowKey(taskId) {
    return `task:${taskId}`;
  }
  function buildChildRowKey(parentId, taskId) {
    return `sub:${parentId}>${taskId}`;
  }
  function hasPotentialLinks(task) {
    return task.links.length > 0 || task.body !== void 0 && task.body.includes("[");
  }
  function projectUnfoldedAgenda(rootSlots, tasks, unfoldedTaskIds, options = {}) {
    const taskMap = toTaskMap(tasks);
    let sharedLinkIndex = options.linkIndex;
    const getLinkIndex = () => {
      if (!sharedLinkIndex) {
        sharedLinkIndex = buildTaskLinkIndex(taskMap);
      }
      return sharedLinkIndex;
    };
    const rows = [];
    for (const slot of rootSlots) {
      if (slot.kind === "ghost") {
        rows.push({
          rowKey: `ghost:${slot.beforeStoneTaskId}:${slot.start.getTime()}`,
          containerParentId: null,
          depth: 0,
          slot,
          expandable: false,
          expanded: false
        });
        continue;
      }
      const parent = slot.task;
      const childIds = hasPotentialLinks(parent) ? getDirectLinkedTaskIds(parent, taskMap, { includeDone: true, linkIndex: getLinkIndex() }) : [];
      const expanded = childIds.length > 0 && unfoldedTaskIds.has(parent.id);
      rows.push({
        rowKey: buildRootRowKey(parent.id),
        containerParentId: null,
        depth: 0,
        slot,
        expandable: childIds.length > 0,
        expanded
      });
      if (!expanded) {
        continue;
      }
      const children = [];
      for (const id of childIds) {
        const child = taskMap.get(id);
        if (child) {
          children.push(child);
        }
      }
      const ownMinutes = parent.status === "todo" ? normalizeDuration(parent.duration) : 0;
      const childStart = new Date(slot.start.getTime() + ownMinutes * MS_PER_MINUTE2);
      const childExcludeIds = options.excludeIds ? new Set(options.excludeIds) : /* @__PURE__ */ new Set();
      childExcludeIds.add(parent.id);
      const childSlots = calculateTimeline(
        children,
        childStart,
        taskMap,
        options.timeOptions,
        getLinkIndex(),
        childExcludeIds
      );
      for (const childSlot of childSlots) {
        rows.push({
          rowKey: childSlot.kind === "task" ? buildChildRowKey(parent.id, childSlot.task.id) : `sub:${parent.id}>ghost:${childSlot.beforeStoneTaskId}:${childSlot.start.getTime()}`,
          containerParentId: parent.id,
          depth: 1,
          slot: childSlot,
          expandable: false,
          expanded: false
        });
      }
    }
    return rows;
  }
  var DEFAULT_SUB_AGENDA_PREVIEW_LIMIT = 3;
  function buildSubAgendaPreview(slot, tasks, options = {}) {
    if (!hasPotentialLinks(slot.task)) {
      return null;
    }
    let projected;
    try {
      projected = projectUnfoldedAgenda([slot], tasks, /* @__PURE__ */ new Set([slot.task.id]), {
        timeOptions: options.timeOptions,
        linkIndex: options.linkIndex,
        excludeIds: options.excludeIds
      });
    } catch {
      return null;
    }
    const hideDone = Boolean(options.hideDone);
    const children = projected.filter(
      (row) => row.depth === 1 && row.slot.kind === "task" && (!hideDone || row.slot.task.status !== "done")
    );
    if (children.length === 0) {
      return null;
    }
    const rawLimit = options.maxItems;
    const maxItems = typeof rawLimit === "number" && Number.isFinite(rawLimit) && rawLimit >= 1 ? Math.floor(rawLimit) : DEFAULT_SUB_AGENDA_PREVIEW_LIMIT;
    const items = children.slice(0, maxItems).map((row) => {
      const child = row.slot;
      return {
        taskId: child.task.id,
        title: child.task.title,
        startFormatted: formatHHMM(child.start, options.timeOptions),
        durationFormatted: formatDuration(child.durationMinutes),
        isDone: child.task.status === "done"
      };
    });
    return {
      items,
      totalCount: children.length,
      hiddenMoreCount: Math.max(0, children.length - items.length)
    };
  }

  // src/core/body-sync.ts
  var CHECKBOX_LINE_REGEX = /^(\s*[-*+]\s+\[)([ xX])(\]\s+.*)$/;
  var PLAIN_CHECKBOX_LINE_REGEX2 = /^(\s*[-*+]\s+\[)([ xX])(\]\s+)(.+?)\s*$/;
  var LIST_WIKILINK_LINE_REGEX = /^\s*[-*+]\s+(?:\[[ xX]\]\s+)?\[\[/;
  var BODY_CODE_FENCE_REGEX = /^[ \t]*(`{3,}|~{3,})(.*)$/;
  function cleanPlainCheckboxTodoText(raw) {
    return raw.replace(
      /\s+—\s+(?:\[[^\]]+\]\s+)*(?:\d{1,2}:\d{2}[–-]\d{1,2}:\d{2}\s+)?\(\d+m\)\s*$/,
      ""
    ).trim();
  }
  function setOwnTask(tasks, id, task) {
    if (id === "__proto__") {
      Object.defineProperty(tasks, id, {
        value: task,
        enumerable: true,
        writable: true,
        configurable: true
      });
    } else {
      tasks[id] = task;
    }
  }
  function advanceCodeFenceState2(line, state) {
    const fenceMatch = BODY_CODE_FENCE_REGEX.exec(line);
    if (!fenceMatch) {
      return state.char !== null;
    }
    const marker = fenceMatch[1];
    const rest = (fenceMatch[2] ?? "").trim();
    const ch = marker[0];
    if (state.char === null) {
      if (ch === "`" && rest.includes("`")) {
        return false;
      }
      state.char = ch;
      state.len = marker.length;
      return true;
    }
    if (ch === state.char && marker.length >= state.len && rest.length === 0) {
      state.char = null;
      state.len = 0;
      return true;
    }
    return true;
  }
  function syncReferencingBodyCheckboxes(tasks, targetTaskId) {
    let allTasksMap = null;
    let linkIndex = null;
    for (const candidate of Object.values(tasks)) {
      if (isExternalTask(candidate) || !candidate.body || candidate.links.length === 0 || !candidate.body.includes("[")) {
        continue;
      }
      if (!allTasksMap) {
        allTasksMap = toTaskMap(Object.values(tasks));
        linkIndex = buildTaskLinkIndex(allTasksMap);
      }
      const referencesTarget = candidate.links.some(
        (rawLink) => resolveLinkedTask(rawLink, allTasksMap, linkIndex)?.id === targetTaskId
      );
      if (!referencesTarget) {
        continue;
      }
      const parts = candidate.body.split(/(\r?\n)/);
      const fenceState = { char: null, len: 0 };
      let changed = false;
      for (let i = 0; i < parts.length; i += 2) {
        const line = parts[i];
        if (advanceCodeFenceState2(line, fenceState)) {
          continue;
        }
        const match = line.match(CHECKBOX_LINE_REGEX);
        if (!match) {
          continue;
        }
        const lineLinks = extractWikilinks(line);
        if (lineLinks.length === 0) {
          continue;
        }
        const resolvedNodes = [];
        let hasTarget = false;
        for (const rawLink of lineLinks) {
          const resolved = resolveLinkedTask(rawLink, allTasksMap, linkIndex);
          if (resolved) {
            resolvedNodes.push(resolved);
            if (resolved.id === targetTaskId) {
              hasTarget = true;
            }
          }
        }
        if (!hasTarget || resolvedNodes.length === 0) {
          continue;
        }
        const allDone = resolvedNodes.every(
          (node) => (Object.prototype.hasOwnProperty.call(tasks, node.id) ? tasks[node.id] : node).status === "done"
        );
        const desiredChar = allDone ? "x" : " ";
        if (match[2].toLowerCase() !== desiredChar) {
          parts[i] = `${match[1]}${desiredChar}${match[3]}`;
          changed = true;
        }
      }
      if (changed) {
        setOwnTask(tasks, candidate.id, {
          ...cloneTaskNode(candidate),
          body: parts.join("")
        });
      }
    }
  }
  function stripPathAndMdSuffix(raw) {
    let candidate = raw.trim();
    const slashIdx = candidate.lastIndexOf("/");
    if (slashIdx !== -1) {
      candidate = candidate.slice(slashIdx + 1);
    }
    if (candidate.toLowerCase().endsWith(".md")) {
      candidate = candidate.slice(0, -3);
    }
    return candidate;
  }
  function syncReferencingBodyWikilinks(tasks, targetTaskId, oldTitle, newTitle, preRenameTasksMap) {
    if (oldTitle === newTitle) {
      return;
    }
    const hasAnyReferencingCandidate = Object.values(tasks).some(
      (candidate) => candidate.id !== targetTaskId && !isExternalTask(candidate) && (candidate.links.length > 0 || Boolean(candidate.body && candidate.body.includes("[[")))
    );
    if (!hasAnyReferencingCandidate) {
      return;
    }
    const cleanOldTitle = oldTitle.trim();
    const cleanNewTitle = newTitle.trim();
    const safeNewAlias = sanitizeWikilinkAlias(cleanNewTitle);
    const lowerOldTitle = cleanOldTitle.toLowerCase();
    const lowerSanitizedOldTitle = sanitizeWikilinkAlias(cleanOldTitle).toLowerCase();
    const lowerNewTitle = cleanNewTitle.toLowerCase();
    const preRenameLinkIndex = buildTaskLinkIndex(preRenameTasksMap);
    const postRenameTasksMap = toTaskMap(Object.values(tasks));
    const postRenameLinkIndex = buildTaskLinkIndex(postRenameTasksMap);
    const matchesOldAlias = (raw) => {
      const lower = raw.trim().toLowerCase();
      return lower === lowerOldTitle || lowerSanitizedOldTitle.length > 0 && lower === lowerSanitizedOldTitle;
    };
    const targetNode = preRenameTasksMap.get(targetTaskId);
    const extTarget = targetNode ? getExternalNoteLinkTarget(targetNode) : void 0;
    const canonicalLinkTarget = extTarget ?? targetTaskId;
    const lowerExtTarget = extTarget?.toLowerCase();
    const isExternalTargetMatch = (raw) => lowerExtTarget !== void 0 && normalizeExternalNotePath(raw).replace(/\.md$/i, "").toLowerCase() === lowerExtTarget;
    let hasTitleCollision = false;
    for (const task of postRenameTasksMap.values()) {
      if (task.id !== targetTaskId && task.title.trim().toLowerCase() === lowerNewTitle) {
        hasTitleCollision = true;
        break;
      }
    }
    const canUseTitleTarget = safeNewAlias.length > 0 && safeNewAlias === cleanNewTitle && !/[|#[\]]/.test(safeNewAlias) && !hasTitleCollision && resolveLinkedTask(safeNewAlias, postRenameTasksMap, postRenameLinkIndex)?.id === targetTaskId;
    for (const candidate of Object.values(tasks)) {
      if (candidate.id === targetTaskId || isExternalTask(candidate)) {
        continue;
      }
      const hasBodyWikilinks = Boolean(candidate.body && candidate.body.includes("[["));
      const hasMatchingHeadLink = candidate.links.some((l) => {
        const stripped = stripPathAndMdSuffix(l);
        if (l.trim() === targetTaskId || stripped === targetTaskId) {
          return true;
        }
        return resolveLinkedTask(l, preRenameTasksMap, preRenameLinkIndex)?.id === targetTaskId;
      });
      const lowerBody = hasBodyWikilinks ? candidate.body.toLowerCase() : "";
      const mayReference = hasMatchingHeadLink || hasBodyWikilinks && (lowerBody.includes(lowerOldTitle) || lowerSanitizedOldTitle.length > 0 && lowerBody.includes(lowerSanitizedOldTitle));
      if (!mayReference) {
        continue;
      }
      let bodyChanged = false;
      let updatedBody = candidate.body;
      if (hasBodyWikilinks && candidate.body) {
        const bodyParts = candidate.body.split(/(\r?\n)/);
        const fenceState = { char: null, len: 0 };
        for (let i = 0; i < bodyParts.length; i += 2) {
          const line = bodyParts[i];
          if (advanceCodeFenceState2(line, fenceState) || !line.includes("[[")) {
            continue;
          }
          const nextLine = replaceWikilinks(line, (fullMatch, inner) => {
            const parts = inner.split("|");
            const targetPart = parts[0] ?? "";
            const aliasPart = parts.length > 1 ? parts.slice(1).join("|") : null;
            const withoutHeading = (targetPart.split("#")[0] ?? "").trim();
            const headingPart = targetPart.includes("#") ? "#" + targetPart.split("#").slice(1).join("#") : "";
            const strippedTarget = stripPathAndMdSuffix(withoutHeading);
            const isDirectIdMatch = withoutHeading === targetTaskId || strippedTarget === targetTaskId;
            const isExtTarget = isExternalTargetMatch(withoutHeading);
            const resolvedBeforeRename = resolveLinkedTask(
              withoutHeading,
              preRenameTasksMap,
              preRenameLinkIndex
            );
            const resolvesToTarget = resolvedBeforeRename?.id === targetTaskId;
            if (!isDirectIdMatch && !isExtTarget && !resolvesToTarget) {
              return fullMatch;
            }
            if (isDirectIdMatch || isExtTarget) {
              if (aliasPart !== null && matchesOldAlias(aliasPart)) {
                bodyChanged = true;
                return `[[${targetPart}|${safeNewAlias}]]`;
              }
              if (aliasPart === null && (matchesOldAlias(withoutHeading) || isExtTarget && (matchesOldAlias(strippedTarget) || safeNewAlias !== cleanOldTitle))) {
                bodyChanged = true;
                return `[[${targetPart}|${safeNewAlias}]]`;
              }
              return fullMatch;
            }
            bodyChanged = true;
            if (!canUseTitleTarget) {
              const effectiveAlias = aliasPart !== null && !matchesOldAlias(aliasPart) ? aliasPart : safeNewAlias;
              return `[[${canonicalLinkTarget}${headingPart}|${effectiveAlias}]]`;
            }
            const nextTarget = `${safeNewAlias}${headingPart}`;
            const nextAlias = aliasPart !== null && !matchesOldAlias(aliasPart) ? `|${aliasPart}` : "";
            return `[[${nextTarget}${nextAlias}]]`;
          });
          bodyParts[i] = nextLine;
        }
        if (bodyChanged) {
          updatedBody = bodyParts.join("");
        }
      }
      let headChanged = false;
      const remappedHeadLinks = candidate.links.map((l) => {
        const trimmed = l.trim();
        const stripped = stripPathAndMdSuffix(trimmed);
        if (trimmed === targetTaskId || stripped === targetTaskId || isExternalTargetMatch(trimmed)) {
          return l;
        }
        if (resolveLinkedTask(trimmed, preRenameTasksMap, preRenameLinkIndex)?.id === targetTaskId) {
          headChanged = true;
          return canUseTitleTarget ? cleanNewTitle : canonicalLinkTarget;
        }
        return l;
      });
      if (bodyChanged || headChanged) {
        const nextBodyLinks = updatedBody ? extractWikilinks(updatedBody) : [];
        const prevBodySet = new Set(candidate.body ? extractWikilinks(candidate.body) : []);
        const preservedHead = remappedHeadLinks.filter(
          (l, idx) => !prevBodySet.has(candidate.links[idx])
        );
        setOwnTask(tasks, candidate.id, {
          ...cloneTaskNode(candidate),
          body: updatedBody,
          links: mergeParentBodyAndHeadLinks(
            nextBodyLinks,
            bodyChanged ? remappedHeadLinks : preservedHead,
            postRenameTasksMap,
            /* @__PURE__ */ new Set([candidate.id]),
            postRenameLinkIndex
          )
        });
      }
    }
  }
  function insertWikilinkLineIntoBody(body, parentTitle, newTaskId, newTaskTitle, allTasks, placement, newTaskStatus = "todo", linkIndex) {
    const baseBody = body !== void 0 && body.length > 0 ? body : `# ${parentTitle}
`;
    const hasTrailingNewline = baseBody.endsWith("\n");
    const lines = baseBody.replace(/\r?\n$/, "").split(/\r?\n/);
    let activeIndex = linkIndex;
    const resolveLink = (rawLink) => {
      if (!activeIndex && !allTasks.has(rawLink)) {
        activeIndex = buildTaskLinkIndex(allTasks);
      }
      return resolveLinkedTask(rawLink, allTasks, activeIndex);
    };
    const findLineIndexForTaskId = (targetId) => {
      const fenceState = { char: null, len: 0 };
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (advanceCodeFenceState2(line, fenceState)) {
          continue;
        }
        const lineLinks = extractWikilinks(line);
        for (const link of lineLinks) {
          if (resolveLink(link)?.id === targetId) {
            return i;
          }
        }
      }
      return -1;
    };
    let anchorIdx = -1;
    let insertAtIdx = -1;
    if (placement.afterTaskId) {
      const idx = findLineIndexForTaskId(placement.afterTaskId);
      if (idx !== -1) {
        anchorIdx = idx;
        insertAtIdx = idx + 1;
      }
    }
    if (insertAtIdx === -1 && placement.beforeTaskId) {
      const idx = findLineIndexForTaskId(placement.beforeTaskId);
      if (idx !== -1) {
        anchorIdx = idx;
        insertAtIdx = idx;
      }
    }
    let hasCheckboxLinkOutsideFence = false;
    if (anchorIdx === -1) {
      const cbFenceState = { char: null, len: 0 };
      for (const line of lines) {
        if (advanceCodeFenceState2(line, cbFenceState)) {
          continue;
        }
        if (CHECKBOX_LINE_REGEX.test(line) && extractWikilinks(line).length > 0) {
          hasCheckboxLinkOutsideFence = true;
          break;
        }
      }
    }
    const useCheckbox = anchorIdx !== -1 ? CHECKBOX_LINE_REGEX.test(lines[anchorIdx]) : hasCheckboxLinkOutsideFence;
    const checkChar = newTaskStatus === "done" ? "x" : " ";
    const safeAlias = sanitizeWikilinkAlias(newTaskTitle);
    const newLine = useCheckbox ? `- [${checkChar}] [[${newTaskId}|${safeAlias}]]` : `- [[${newTaskId}|${safeAlias}]]`;
    if (insertAtIdx !== -1) {
      lines.splice(insertAtIdx, 0, newLine);
      return lines.join("\n") + (hasTrailingNewline ? "\n" : "");
    }
    if (lines.length > 0 && lines[lines.length - 1].trim().length > 0 && !LIST_WIKILINK_LINE_REGEX.test(lines[lines.length - 1])) {
      lines.push("");
    }
    lines.push(newLine);
    return lines.join("\n") + "\n";
  }
  function swapLinkedLinesInBody(body, taskIdA, taskIdB, allTasks, linkIndex) {
    if (!body) {
      return body;
    }
    const hasTrailingNewline = body.endsWith("\n");
    const lines = body.replace(/\r?\n$/, "").split(/\r?\n/);
    let activeIndex = linkIndex;
    const resolveLink = (rawLink) => {
      if (!activeIndex && !allTasks.has(rawLink)) {
        activeIndex = buildTaskLinkIndex(allTasks);
      }
      return resolveLinkedTask(rawLink, allTasks, activeIndex);
    };
    let idxA = -1;
    let idxB = -1;
    const lineFenceState = { char: null, len: 0 };
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (advanceCodeFenceState2(line, lineFenceState)) {
        continue;
      }
      const lineLinks = extractWikilinks(line);
      if (lineLinks.length === 0) {
        continue;
      }
      const resolvedTaskIds = [];
      for (const rawLink of lineLinks) {
        const resolvedId2 = resolveLink(rawLink)?.id;
        if (resolvedId2 && !resolvedTaskIds.includes(resolvedId2)) {
          resolvedTaskIds.push(resolvedId2);
        }
      }
      if (resolvedTaskIds.length !== 1) {
        continue;
      }
      const resolvedId = resolvedTaskIds[0];
      if (resolvedId === taskIdA && idxA === -1) {
        idxA = i;
      } else if (resolvedId === taskIdB && idxB === -1) {
        idxB = i;
      }
    }
    if (idxA !== -1 && idxB !== -1 && idxA !== idxB) {
      const temp = lines[idxA];
      lines[idxA] = lines[idxB];
      lines[idxB] = temp;
      return lines.join("\n") + (hasTrailingNewline ? "\n" : "");
    }
    let matchA = null;
    let matchB = null;
    const inlineParts = body.split(/(\r?\n)/);
    const inlineFenceState = { char: null, len: 0 };
    let offset = 0;
    for (let i = 0; i < inlineParts.length; i++) {
      const segment = inlineParts[i];
      if (i % 2 === 0 && !advanceCodeFenceState2(segment, inlineFenceState) && segment.includes("[[")) {
        const isCb = CHECKBOX_LINE_REGEX.test(segment);
        for (const m of findWikilinks(segment)) {
          const inner = m.inner;
          const target = ((inner.split("|")[0] ?? "").split("#")[0] ?? "").trim();
          const resolvedId = resolveLink(target)?.id;
          if (resolvedId === taskIdA && !matchA) {
            matchA = { index: offset + m.start, text: m.full, lineIndex: i, isCheckbox: isCb };
          } else if (resolvedId === taskIdB && !matchB) {
            matchB = { index: offset + m.start, text: m.full, lineIndex: i, isCheckbox: isCb };
          }
        }
      }
      offset += segment.length;
    }
    if (matchA && matchB) {
      if (matchA.lineIndex !== matchB.lineIndex && (matchA.isCheckbox || matchB.isCheckbox)) {
        const lineIdxA = matchA.lineIndex / 2;
        const lineIdxB = matchB.lineIndex / 2;
        const temp = lines[lineIdxA];
        lines[lineIdxA] = lines[lineIdxB];
        lines[lineIdxB] = temp;
        return lines.join("\n") + (hasTrailingNewline ? "\n" : "");
      }
      const first = matchA.index < matchB.index ? matchA : matchB;
      const second = matchA.index < matchB.index ? matchB : matchA;
      return body.slice(0, first.index) + second.text + body.slice(first.index + first.text.length, second.index) + first.text + body.slice(second.index + second.text.length);
    }
    return body;
  }
  function mergeParentBodyAndHeadLinks(bodyLinks, preservedHeadLinks, allTasksMap, excludeIds, linkIndex) {
    const merged = [];
    const seenRaw = /* @__PURE__ */ new Set();
    const seenResolvedIds = /* @__PURE__ */ new Set();
    let activeIndex = linkIndex;
    const append = (rawLink) => {
      if (!activeIndex && !allTasksMap.has(rawLink)) {
        activeIndex = buildTaskLinkIndex(allTasksMap);
      }
      const resolved = resolveLinkedTask(rawLink, allTasksMap, activeIndex);
      if (resolved) {
        if (excludeIds?.has(resolved.id) || seenResolvedIds.has(resolved.id)) {
          return;
        }
        seenResolvedIds.add(resolved.id);
        seenRaw.add(rawLink);
        merged.push(rawLink);
        return;
      }
      if (seenRaw.has(rawLink)) {
        return;
      }
      seenRaw.add(rawLink);
      merged.push(rawLink);
    };
    for (const link of bodyLinks) {
      append(link);
    }
    for (const link of preservedHeadLinks) {
      append(link);
    }
    return merged;
  }
  function unlinkTasksFromParentBody(body, removeIds, resolve) {
    if (removeIds.size === 0 || body.length === 0) {
      return body;
    }
    const hasTrailingNewline = body.endsWith("\n");
    const rawLines = body.replace(/\r?\n$/, "").split(/\r?\n/);
    const fenceState = { char: null, len: 0 };
    const keptLines = [];
    for (const line of rawLines) {
      if (advanceCodeFenceState2(line, fenceState)) {
        keptLines.push(line);
        continue;
      }
      const lineLinks = extractWikilinks(line);
      if (lineLinks.length === 0) {
        const cbMatch = line.match(PLAIN_CHECKBOX_LINE_REGEX2);
        if (cbMatch) {
          const todoTitle = cleanPlainCheckboxTodoText(cbMatch[4]);
          if (todoTitle.length > 0) {
            const resolved = resolve(todoTitle);
            if (resolved && removeIds.has(resolved.id)) {
              continue;
            }
          }
        }
        keptLines.push(line);
        continue;
      }
      let removedCount = 0;
      for (const rawLink of lineLinks) {
        const resolved = resolve(rawLink);
        if (resolved && removeIds.has(resolved.id)) {
          removedCount++;
        }
      }
      if (removedCount === 0) {
        keptLines.push(line);
        continue;
      }
      if (removedCount === lineLinks.length) {
        continue;
      }
      const updatedLine = replaceWikilinks(line, (fullMatch, inner) => {
        const pipeIdx = inner.indexOf("|");
        const targetPart = pipeIdx === -1 ? inner : inner.slice(0, pipeIdx);
        const aliasPart = pipeIdx === -1 ? null : inner.slice(pipeIdx + 1);
        const withoutHeading = (targetPart.split("#")[0] ?? "").trim();
        const resolved = resolve(withoutHeading);
        if (!resolved || !removeIds.has(resolved.id)) {
          return fullMatch;
        }
        const display = (aliasPart?.trim() || resolved.title || withoutHeading).replace(
          /\[\[|\]\]/g,
          ""
        );
        return display;
      });
      keptLines.push(updatedLine);
    }
    return keptLines.join("\n") + (hasTrailingNewline ? "\n" : "");
  }

  // src/core/ports.ts
  function isValidPhase2(value) {
    return value === "dump" || value === "triage" || value === "agenda";
  }
  function hasOwnTask(tasks, id) {
    return Object.prototype.hasOwnProperty.call(tasks, id);
  }
  function getOwnTask3(tasks, id) {
    return hasOwnTask(tasks, id) ? tasks[id] : void 0;
  }
  function setOwnTask2(tasks, id, task) {
    if (id === "__proto__") {
      Object.defineProperty(tasks, id, {
        value: task,
        enumerable: true,
        writable: true,
        configurable: true
      });
    } else {
      tasks[id] = task;
    }
  }
  function reconcileEngineState(tasks, meta) {
    const taskRecord = {};
    for (const task of tasks) {
      if (!hasOwnTask(taskRecord, task.id)) {
        setOwnTask2(taskRecord, task.id, cloneTaskNode(task));
      }
    }
    if (meta?.externalTasks) {
      for (const ext of meta.externalTasks) {
        if (!hasOwnTask(taskRecord, ext.id)) {
          setOwnTask2(taskRecord, ext.id, {
            id: ext.id,
            title: ext.title,
            status: ext.status,
            anchored: ext.anchored,
            ...ext.due !== void 0 ? { due: ext.due } : {},
            ...ext.completedAt !== void 0 ? { completedAt: ext.completedAt } : {},
            duration: ext.duration,
            links: [],
            externalPath: ext.externalPath,
            readOnly: true
          });
        }
      }
    }
    const assigned = /* @__PURE__ */ new Set();
    const nowOrder = [];
    const laterOrder = [];
    const triageQueue = [];
    if (meta) {
      for (const id of meta.nowOrder) {
        const task = getOwnTask3(taskRecord, id);
        if (task && !assigned.has(id)) {
          nowOrder.push(id);
          assigned.add(id);
        }
      }
      for (const id of meta.laterOrder) {
        const task = getOwnTask3(taskRecord, id);
        if (task && task.status === "todo" && !assigned.has(id)) {
          laterOrder.push(id);
          assigned.add(id);
        }
      }
      for (const id of meta.triageQueue) {
        const task = getOwnTask3(taskRecord, id);
        if (task && task.status === "todo" && !assigned.has(id)) {
          triageQueue.push(id);
          assigned.add(id);
        }
      }
    }
    let phase;
    if (meta && isValidPhase2(meta.phase)) {
      phase = meta.phase;
      if (phase === "triage" && triageQueue.length === 0) {
        phase = nowOrder.length > 0 || laterOrder.length > 0 ? "agenda" : "dump";
      }
    } else if (nowOrder.length > 0) {
      phase = "agenda";
    } else if (triageQueue.length > 0) {
      phase = "triage";
    } else {
      phase = "dump";
    }
    return {
      phase,
      tasks: taskRecord,
      triageQueue,
      nowOrder,
      laterOrder
    };
  }
  function extractWorkspaceMeta(state) {
    const activeIds = /* @__PURE__ */ new Set([
      ...state.triageQueue,
      ...state.nowOrder,
      ...state.laterOrder
    ]);
    const allExternalIds = /* @__PURE__ */ new Set();
    for (const task of Object.values(state.tasks)) {
      if (isExternalTask(task) && task.externalPath) {
        allExternalIds.add(task.id);
      }
    }
    if (allExternalIds.size > 0) {
      let taskMap = null;
      let linkIndex = null;
      for (const task of Object.values(state.tasks)) {
        if (isExternalTask(task) || task.links.length === 0) {
          continue;
        }
        for (const rawLink of task.links) {
          if (allExternalIds.has(rawLink)) {
            activeIds.add(rawLink);
            continue;
          }
          if (!taskMap) {
            taskMap = toTaskMap(Object.values(state.tasks));
            linkIndex = buildTaskLinkIndex(taskMap);
          }
          const resolved = resolveLinkedTask(rawLink, taskMap, linkIndex);
          if (resolved && allExternalIds.has(resolved.id)) {
            activeIds.add(resolved.id);
          }
        }
      }
    }
    const externalTasks = [];
    for (const id of activeIds) {
      const task = getOwnTask3(state.tasks, id);
      if (task && isExternalTask(task) && task.externalPath) {
        externalTasks.push({
          id: task.id,
          externalPath: task.externalPath,
          title: task.title,
          status: task.status,
          anchored: task.anchored,
          ...task.due !== void 0 ? { due: task.due } : {},
          ...task.status === "done" && task.completedAt !== void 0 ? { completedAt: task.completedAt } : {},
          duration: task.duration
        });
      }
    }
    return {
      version: 1,
      phase: state.phase,
      triageQueue: [...state.triageQueue],
      nowOrder: [...state.nowOrder],
      laterOrder: [...state.laterOrder],
      ...externalTasks.length > 0 ? { externalTasks } : {}
    };
  }
  function diffModifiedTasks(prev, next) {
    const modified = [];
    for (const [id, nextTask] of Object.entries(next.tasks)) {
      const prevTask = getOwnTask3(prev.tasks, id);
      if (!prevTask || !areTasksEqual(prevTask, nextTask)) {
        modified.push(nextTask);
      }
    }
    return modified;
  }
  function diffRemovedTaskIds(prev, next) {
    const removed = [];
    for (const id of Object.keys(prev.tasks)) {
      if (!hasOwnTask(next.tasks, id)) {
        removed.push(id);
      }
    }
    return removed;
  }
  function areTasksEqual(a, b) {
    const aExtra = a.extraFrontmatter ?? [];
    const bExtra = b.extraFrontmatter ?? [];
    if (a.id !== b.id || a.title !== b.title || a.status !== b.status || a.anchored !== b.anchored || a.due !== b.due || a.completedAt !== b.completedAt || a.duration !== b.duration || a.body !== b.body || a.externalPath !== b.externalPath || Boolean(a.readOnly) !== Boolean(b.readOnly) || a.links.length !== b.links.length || aExtra.length !== bExtra.length) {
      return false;
    }
    for (let i = 0; i < a.links.length; i++) {
      if (a.links[i] !== b.links[i]) {
        return false;
      }
    }
    for (let i = 0; i < aExtra.length; i++) {
      if (aExtra[i] !== bExtra[i]) {
        return false;
      }
    }
    return true;
  }

  // src/core/state.ts
  var DEFAULT_MAX_HISTORY_SIZE = 100;
  function hasOwnTask2(tasks, id) {
    return Object.prototype.hasOwnProperty.call(tasks, id);
  }
  function getOwnTask4(tasks, id) {
    return hasOwnTask2(tasks, id) ? tasks[id] : void 0;
  }
  function setOwnTask3(tasks, id, task) {
    if (id === "__proto__") {
      Object.defineProperty(tasks, id, {
        value: task,
        enumerable: true,
        writable: true,
        configurable: true
      });
    } else {
      tasks[id] = task;
    }
  }
  function areStringArraysEqual(a, b) {
    const listA = a ?? [];
    const listB = b ?? [];
    return listA.length === listB.length && listA.every((item, idx) => item === listB[idx]);
  }
  function areStatesEqual(a, b) {
    if (a.phase !== b.phase || !areStringArraysEqual(a.triageQueue, b.triageQueue) || !areStringArraysEqual(a.nowOrder, b.nowOrder) || !areStringArraysEqual(a.laterOrder, b.laterOrder)) {
      return false;
    }
    const aKeys = Object.keys(a.tasks);
    const bKeys = Object.keys(b.tasks);
    if (aKeys.length !== bKeys.length) {
      return false;
    }
    for (const id of aKeys) {
      const taskA = getOwnTask4(a.tasks, id);
      const taskB = getOwnTask4(b.tasks, id);
      if (!taskA || !taskB || !areTasksEqual(taskA, taskB)) {
        return false;
      }
    }
    return true;
  }
  function cloneStateDeep(state) {
    const clonedTasks = {};
    for (const [id, task] of Object.entries(state.tasks)) {
      setOwnTask3(clonedTasks, id, cloneTaskNode(task));
    }
    return {
      phase: state.phase,
      tasks: clonedTasks,
      triageQueue: [...state.triageQueue],
      nowOrder: [...state.nowOrder],
      laterOrder: [...state.laterOrder]
    };
  }
  function cloneState(state) {
    return {
      phase: state.phase,
      tasks: { ...state.tasks },
      triageQueue: [...state.triageQueue],
      nowOrder: [...state.nowOrder],
      laterOrder: [...state.laterOrder]
    };
  }
  function mergeExternalTaskChange(snapTask, prevTask, incTask) {
    if (areTasksEqual(snapTask, prevTask)) {
      return cloneTaskNode(incTask);
    }
    const merged = cloneTaskNode(snapTask);
    if (prevTask.title !== incTask.title && snapTask.title === prevTask.title) {
      merged.title = incTask.title;
    }
    if ((prevTask.status !== incTask.status || prevTask.completedAt !== incTask.completedAt) && snapTask.status === prevTask.status && snapTask.completedAt === prevTask.completedAt) {
      merged.status = incTask.status;
      if (incTask.completedAt !== void 0) {
        merged.completedAt = incTask.completedAt;
      } else {
        delete merged.completedAt;
      }
    }
    if (prevTask.duration !== incTask.duration && snapTask.duration === prevTask.duration) {
      merged.duration = incTask.duration;
    }
    if ((prevTask.anchored !== incTask.anchored || prevTask.due !== incTask.due) && snapTask.anchored === prevTask.anchored && snapTask.due === prevTask.due) {
      merged.anchored = incTask.anchored;
      if (incTask.due !== void 0) {
        merged.due = incTask.due;
      } else {
        delete merged.due;
      }
    }
    if ((prevTask.body !== incTask.body || !areStringArraysEqual(prevTask.links, incTask.links)) && snapTask.body === prevTask.body && areStringArraysEqual(snapTask.links, prevTask.links)) {
      if (incTask.body !== void 0) {
        merged.body = incTask.body;
      } else {
        delete merged.body;
      }
      merged.links = [...incTask.links];
    }
    if (!areStringArraysEqual(prevTask.extraFrontmatter, incTask.extraFrontmatter) && areStringArraysEqual(snapTask.extraFrontmatter, prevTask.extraFrontmatter)) {
      if (incTask.extraFrontmatter && incTask.extraFrontmatter.length > 0) {
        merged.extraFrontmatter = [...incTask.extraFrontmatter];
      } else {
        delete merged.extraFrontmatter;
      }
    }
    return merged;
  }
  function rebaseSnapshotAgainstExternal(snapshot, prev, incoming) {
    const tasks = { ...snapshot.tasks };
    const externallyActivatedIds = [];
    for (const [id, incTask] of Object.entries(incoming.tasks)) {
      const prevTask = getOwnTask4(prev.tasks, id);
      if (!prevTask) {
        externallyActivatedIds.push(id);
        if (!hasOwnTask2(tasks, id)) {
          setOwnTask3(tasks, id, cloneTaskNode(incTask));
        }
      } else if (!areTasksEqual(prevTask, incTask)) {
        if (prevTask.status !== "todo" && incTask.status === "todo") {
          externallyActivatedIds.push(id);
        }
        const snapTask = getOwnTask4(tasks, id);
        if (snapTask) {
          setOwnTask3(tasks, id, mergeExternalTaskChange(snapTask, prevTask, incTask));
        }
      }
    }
    for (const [id, prevTask] of Object.entries(prev.tasks)) {
      if (!hasOwnTask2(incoming.tasks, id)) {
        const snapTask = getOwnTask4(tasks, id);
        if (snapTask && areTasksEqual(snapTask, prevTask)) {
          delete tasks[id];
        }
      }
    }
    const keepActive = (id) => {
      const task = getOwnTask4(tasks, id);
      return Boolean(task && task.status === "todo");
    };
    const keepExists = (id) => hasOwnTask2(tasks, id);
    const triageQueue = snapshot.triageQueue.filter(keepActive);
    const nowOrder = snapshot.nowOrder.filter(keepExists);
    const laterOrder = snapshot.laterOrder.filter(keepActive);
    const presentInAnyBucket = /* @__PURE__ */ new Set([...triageQueue, ...nowOrder, ...laterOrder]);
    for (const id of externallyActivatedIds) {
      const task = getOwnTask4(tasks, id);
      if (!task || task.status !== "todo" || presentInAnyBucket.has(id)) {
        continue;
      }
      if (incoming.nowOrder.includes(id)) {
        nowOrder.push(id);
      } else if (incoming.laterOrder.includes(id)) {
        laterOrder.push(id);
      } else if (incoming.triageQueue.includes(id)) {
        triageQueue.push(id);
      }
      presentInAnyBucket.add(id);
    }
    return {
      phase: snapshot.phase,
      tasks,
      triageQueue,
      nowOrder,
      laterOrder
    };
  }
  function createEmptyState() {
    return {
      phase: "dump",
      tasks: {},
      triageQueue: [],
      nowOrder: [],
      laterOrder: []
    };
  }
  function clampDefaultDuration(minutes) {
    if (minutes === void 0 || !Number.isFinite(minutes)) {
      return DEFAULT_DURATION_MINUTES;
    }
    return Math.max(1, Math.min(1440, Math.round(minutes)));
  }
  var CoreStateMachine = class _CoreStateMachine {
    current;
    undoStack = [];
    redoStack = [];
    idGenerator;
    maxHistorySize;
    _defaultDurationMinutes;
    _timeZone;
    _locale;
    constructor(options = {}) {
      this.current = options.initialState ? cloneStateDeep(options.initialState) : createEmptyState();
      this._timeZone = options.timeZone && isValidTimeZone(options.timeZone) ? options.timeZone.trim() : DEFAULT_TIME_ZONE;
      this._locale = options.locale && options.locale.trim().length > 0 ? options.locale.trim() : DEFAULT_LOCALE;
      this.idGenerator = options.idGenerator ?? ((title, timestamp) => generateTaskId(title, timestamp, void 0, this.timeOptions));
      this.maxHistorySize = Math.max(
        0,
        Math.floor(options.maxHistorySize ?? DEFAULT_MAX_HISTORY_SIZE)
      );
      this._defaultDurationMinutes = clampDefaultDuration(options.defaultDurationMinutes);
    }
    get timeZone() {
      return this._timeZone;
    }
    get locale() {
      return this._locale;
    }
    get timeOptions() {
      return { timeZone: this._timeZone, locale: this._locale };
    }
    setTimeZone(timeZone) {
      this._timeZone = isValidTimeZone(timeZone) ? timeZone.trim() : DEFAULT_TIME_ZONE;
    }
    setLocale(locale) {
      this._locale = locale && locale.trim().length > 0 ? locale.trim() : DEFAULT_LOCALE;
    }
    get defaultDurationMinutes() {
      return this._defaultDurationMinutes;
    }
    setDefaultDurationMinutes(minutes) {
      this._defaultDurationMinutes = clampDefaultDuration(minutes);
    }
    static fromStorage(tasks, meta, options = {}) {
      return new _CoreStateMachine({
        ...options,
        initialState: reconcileEngineState(tasks, meta)
      });
    }
    get state() {
      return this.current;
    }
    getWorkspaceMeta() {
      return extractWorkspaceMeta(this.current);
    }
    get canUndo() {
      return this.undoStack.length > 0;
    }
    get canRedo() {
      return this.redoStack.length > 0;
    }
    get undoDepth() {
      return this.undoStack.length;
    }
    get redoDepth() {
      return this.redoStack.length;
    }
    pushUndoSnapshot(snapshot) {
      if (this.maxHistorySize <= 0) {
        return;
      }
      this.undoStack.push(snapshot);
      if (this.undoStack.length > this.maxHistorySize) {
        this.undoStack.splice(0, this.undoStack.length - this.maxHistorySize);
      }
    }
    commit(next) {
      this.pushUndoSnapshot(this.current);
      this.redoStack = [];
      this.current = next;
      return this.current;
    }
    /**
     * Reconciles externally loaded state (e.g. from disk or Obsidian Sync) into the machine
     * while preserving and rebasing local Undo/Redo history against non-conflicting external edits.
     */
    syncExternalState(nextState) {
      const incoming = cloneStateDeep(nextState);
      const prev = this.current;
      if (this.undoStack.length > 0) {
        this.undoStack = this.undoStack.map(
          (snap) => rebaseSnapshotAgainstExternal(snap, prev, incoming)
        );
        while (this.undoStack.length > 0 && areStatesEqual(this.undoStack[this.undoStack.length - 1], incoming)) {
          this.undoStack.pop();
        }
      }
      if (this.redoStack.length > 0) {
        this.redoStack = this.redoStack.map(
          (snap) => rebaseSnapshotAgainstExternal(snap, prev, incoming)
        );
        while (this.redoStack.length > 0 && areStatesEqual(this.redoStack[this.redoStack.length - 1], incoming)) {
          this.redoStack.pop();
        }
      }
      this.current = incoming;
      return this.current;
    }
    undo() {
      const previous = this.undoStack.pop();
      if (!previous) {
        return this.current;
      }
      this.redoStack.push(this.current);
      this.current = previous;
      return this.current;
    }
    redo() {
      const next = this.redoStack.pop();
      if (!next) {
        return this.current;
      }
      this.pushUndoSnapshot(this.current);
      this.current = next;
      return this.current;
    }
    allocateUniqueId(title, timestamp) {
      const base = this.idGenerator(title, timestamp);
      if (!hasOwnTask2(this.current.tasks, base)) {
        return base;
      }
      let suffix = 2;
      while (hasOwnTask2(this.current.tasks, `${base}-${suffix}`)) {
        suffix++;
      }
      return `${base}-${suffix}`;
    }
    allocateUniqueIdWithReserved(title, timestamp, reservedIds) {
      const base = this.idGenerator(title, timestamp);
      if (!hasOwnTask2(this.current.tasks, base) && !reservedIds.has(base)) {
        reservedIds.add(base);
        return base;
      }
      let suffix = 2;
      while (hasOwnTask2(this.current.tasks, `${base}-${suffix}`) || reservedIds.has(`${base}-${suffix}`)) {
        suffix++;
      }
      const allocated = `${base}-${suffix}`;
      reservedIds.add(allocated);
      return allocated;
    }
    /**
     * Phase 1 (Brain Dump): 1 line = 1 thought. Immediately creates a TaskNode and enqueues it for Triage.
     */
    captureThought(rawTitle, timestamp = /* @__PURE__ */ new Date()) {
      const title = rawTitle.trim();
      if (title.length === 0) {
        throw new Error("Cannot capture an empty thought.");
      }
      const id = this.allocateUniqueId(title, timestamp);
      const body = `# ${title}
`;
      const task = {
        id,
        title,
        status: "todo",
        anchored: false,
        duration: this._defaultDurationMinutes,
        links: extractWikilinks(body),
        body
      };
      const next = cloneState(this.current);
      setOwnTask3(next.tasks, id, task);
      next.triageQueue.push(id);
      this.commit(next);
      return task;
    }
    /**
     * Switches workflow phase explicitly (e.g. from TUI or Obsidian view tabs).
     */
    setPhase(phase) {
      if (this.current.phase === phase) {
        return this.current;
      }
      const next = cloneState(this.current);
      next.phase = phase;
      return this.commit(next);
    }
    /**
     * Transitions from Brain Dump to Triage (or directly to Agenda if triageQueue is empty).
     */
    finishDump() {
      const targetPhase = this.current.triageQueue.length > 0 ? "triage" : "agenda";
      if (this.current.phase === targetPhase) {
        return this.current;
      }
      const next = cloneState(this.current);
      next.phase = targetPhase;
      return this.commit(next);
    }
    /**
     * Inserts a new thought at an explicit contextual position (e.g. next in Triage,
     * directly below the cursor in Agenda, or below the selected item in Later).
     */
    insertThought(rawTitle, placement, timestamp = /* @__PURE__ */ new Date()) {
      const title = rawTitle.trim();
      if (title.length === 0) {
        throw new Error("Cannot capture an empty thought.");
      }
      const id = this.allocateUniqueId(title, timestamp);
      const body = `# ${title}
`;
      const task = {
        id,
        title,
        status: "todo",
        anchored: false,
        duration: this._defaultDurationMinutes,
        links: extractWikilinks(body),
        body
      };
      const next = cloneState(this.current);
      setOwnTask3(next.tasks, id, task);
      if (placement.target === "triage-next") {
        if (next.triageQueue.length === 0) {
          next.triageQueue.push(id);
        } else {
          next.triageQueue.splice(1, 0, id);
        }
      } else if (placement.target === "triage-end") {
        next.triageQueue.push(id);
      } else if (placement.target === "now-after") {
        if (placement.afterTaskId) {
          const idx = next.nowOrder.indexOf(placement.afterTaskId);
          if (idx !== -1) {
            next.nowOrder.splice(idx + 1, 0, id);
          } else {
            next.nowOrder.push(id);
          }
        } else if (placement.beforeTaskId) {
          const idx = next.nowOrder.indexOf(placement.beforeTaskId);
          if (idx !== -1) {
            next.nowOrder.splice(idx, 0, id);
          } else {
            next.nowOrder.push(id);
          }
        } else {
          next.nowOrder.push(id);
        }
      } else {
        if (placement.afterTaskId) {
          const idx = next.laterOrder.indexOf(placement.afterTaskId);
          if (idx !== -1) {
            next.laterOrder.splice(idx + 1, 0, id);
          } else {
            next.laterOrder.push(id);
          }
        } else {
          next.laterOrder.push(id);
        }
      }
      this.commit(next);
      return task;
    }
    /**
     * Quick-adds a new thought contextually (defaults to next in the Triage queue).
     */
    appendThought(rawTitle, timestamp = /* @__PURE__ */ new Date(), placement = { target: "triage-next" }) {
      return this.insertThought(rawTitle, placement, timestamp);
    }
    /**
     * Re-adds an existing task into Triage or Agenda at the specified placement position
     * without creating a duplicate task note. Optionally reopens completed tasks.
     */
    readdExistingTask(taskId, placement = { target: "triage-next" }, options) {
      const existing = getOwnTask4(this.current.tasks, taskId);
      if (!existing) {
        throw new Error(`Task "${taskId}" not found.`);
      }
      const reopen = options?.reopen ?? true;
      if (!reopen && existing.status === "done" && placement.target !== "now-after") {
        const bucket = placement.target === "later-after" ? "Later" : "Triage";
        throw new Error(
          `Cannot add completed task "${existing.title}" to ${bucket} without reopening it.`
        );
      }
      const next = cloneState(this.current);
      if (reopen && existing.status === "done") {
        const reopened = cloneTaskNode(existing);
        reopened.status = "todo";
        delete reopened.completedAt;
        setOwnTask3(next.tasks, taskId, reopened);
        syncReferencingBodyCheckboxes(next.tasks, taskId);
      }
      const prevNowIdx = this.current.nowOrder.indexOf(taskId);
      const prevLaterIdx = this.current.laterOrder.indexOf(taskId);
      const prevTriageIdx = this.current.triageQueue.indexOf(taskId);
      next.triageQueue = next.triageQueue.filter((id) => id !== taskId);
      next.nowOrder = next.nowOrder.filter((id) => id !== taskId);
      next.laterOrder = next.laterOrder.filter((id) => id !== taskId);
      if (placement.target === "triage-next") {
        if (prevTriageIdx === 0) {
          next.triageQueue.unshift(taskId);
        } else if (next.triageQueue.length === 0) {
          next.triageQueue.push(taskId);
        } else {
          next.triageQueue.splice(1, 0, taskId);
        }
      } else if (placement.target === "triage-end") {
        next.triageQueue.push(taskId);
      } else if (placement.target === "now-after") {
        if ((placement.afterTaskId === taskId || placement.beforeTaskId === taskId) && prevNowIdx !== -1) {
          next.nowOrder.splice(Math.min(prevNowIdx, next.nowOrder.length), 0, taskId);
        } else if (placement.afterTaskId) {
          const idx = next.nowOrder.indexOf(placement.afterTaskId);
          if (idx !== -1) {
            next.nowOrder.splice(idx + 1, 0, taskId);
          } else {
            next.nowOrder.push(taskId);
          }
        } else if (placement.beforeTaskId) {
          const idx = next.nowOrder.indexOf(placement.beforeTaskId);
          if (idx !== -1) {
            next.nowOrder.splice(idx, 0, taskId);
          } else {
            next.nowOrder.push(taskId);
          }
        } else {
          next.nowOrder.push(taskId);
        }
      } else {
        if (placement.afterTaskId === taskId && prevLaterIdx !== -1) {
          next.laterOrder.splice(Math.min(prevLaterIdx, next.laterOrder.length), 0, taskId);
        } else if (placement.afterTaskId) {
          const idx = next.laterOrder.indexOf(placement.afterTaskId);
          if (idx !== -1) {
            next.laterOrder.splice(idx + 1, 0, taskId);
          } else {
            next.laterOrder.push(taskId);
          }
        } else {
          next.laterOrder.push(taskId);
        }
      }
      if (areStatesEqual(this.current, next)) {
        return this.current;
      }
      return this.commit(next);
    }
    /**
     * Adds a read-only external Vault Markdown note reference into Triage or Agenda
     * without creating a proxy `.md` file or modifying the target note.
     * If an external reference for `externalPath` already exists, re-adds/reopens it.
     */
    addExternalNote(externalPath, options) {
      const normalizedPath = externalPath.trim().replace(/\\/g, "/").replace(/^\/+/, "");
      if (!normalizedPath) {
        throw new Error("External note path cannot be empty.");
      }
      const placement = options?.placement ?? { target: "triage-next" };
      const id = buildExternalTaskId(normalizedPath);
      const existing = getOwnTask4(this.current.tasks, id) ?? Object.values(this.current.tasks).find((t2) => t2.externalPath === normalizedPath);
      if (existing) {
        this.readdExistingTask(existing.id, placement, { reopen: options?.reopen ?? true });
        return getOwnTask4(this.current.tasks, existing.id);
      }
      const baseName = normalizedPath.split("/").pop() ?? normalizedPath;
      const defaultTitle = baseName.toLowerCase().endsWith(".md") ? baseName.slice(0, -3) : baseName;
      const title = options?.title?.trim() || defaultTitle;
      const duration = options?.duration !== void 0 && Number.isFinite(options.duration) && options.duration >= 0 ? Math.round(options.duration) : this._defaultDurationMinutes;
      const node = {
        id,
        title,
        status: "todo",
        anchored: false,
        duration,
        links: [],
        externalPath: normalizedPath,
        readOnly: true
      };
      const next = cloneState(this.current);
      setOwnTask3(next.tasks, id, node);
      if (placement.target === "triage-next") {
        if (next.triageQueue.length === 0) {
          next.triageQueue.push(id);
        } else {
          next.triageQueue.splice(1, 0, id);
        }
      } else if (placement.target === "triage-end") {
        next.triageQueue.push(id);
      } else if (placement.target === "now-after") {
        if (placement.afterTaskId) {
          const idx = next.nowOrder.indexOf(placement.afterTaskId);
          if (idx !== -1) {
            next.nowOrder.splice(idx + 1, 0, id);
          } else {
            next.nowOrder.push(id);
          }
        } else if (placement.beforeTaskId) {
          const idx = next.nowOrder.indexOf(placement.beforeTaskId);
          if (idx !== -1) {
            next.nowOrder.splice(idx, 0, id);
          } else {
            next.nowOrder.push(id);
          }
        } else {
          next.nowOrder.push(id);
        }
      } else {
        if (placement.afterTaskId) {
          const idx = next.laterOrder.indexOf(placement.afterTaskId);
          if (idx !== -1) {
            next.laterOrder.splice(idx + 1, 0, id);
          } else {
            next.laterOrder.push(id);
          }
        } else {
          next.laterOrder.push(id);
        }
      }
      this.commit(next);
      return node;
    }
    /**
     * Registers (or reuses) a read-only external Vault Markdown note reference and links it
     * directly into `parentTaskId`'s sub-agenda in a single atomic Undo commit without adding
     * the note to `nowOrder`, `laterOrder`, or `triageQueue`.
     */
    addExternalSubtaskToParent(parentTaskId, externalPath, options) {
      const parent = getOwnTask4(this.current.tasks, parentTaskId);
      if (!parent) {
        throw new Error(`Parent task "${parentTaskId}" not found.`);
      }
      if (isExternalTask(parent)) {
        throw new Error(
          `Read-only external note "${parent.title}" cannot be modified as a Sub-Agenda; use Open note or Load .md file.`
        );
      }
      const normalizedPath = externalPath.trim().replace(/\\/g, "/").replace(/^\/+/, "");
      if (!normalizedPath) {
        throw new Error("External note path cannot be empty.");
      }
      const id = buildExternalTaskId(normalizedPath);
      const existing = getOwnTask4(this.current.tasks, id) ?? Object.values(this.current.tasks).find((t2) => t2.externalPath === normalizedPath);
      const targetId = existing?.id ?? id;
      if (targetId === parentTaskId) {
        throw new Error(`Cannot link task "${parentTaskId}" as a subtask of itself.`);
      }
      const reopen = options?.reopen ?? true;
      const currentTaskMap = existing !== void 0 ? toTaskMap(Object.values(this.current.tasks)) : null;
      const currentLinkIndex = currentTaskMap ? this.buildLinkIndexIfNeeded(parent, currentTaskMap) : void 0;
      const alreadyLinked = existing !== void 0 && currentTaskMap !== null && getDirectLinkedTaskIds(parent, currentTaskMap, {
        includeDone: true,
        linkIndex: currentLinkIndex
      }).includes(targetId);
      if (existing && alreadyLinked && (!reopen || existing.status !== "done")) {
        return existing;
      }
      const next = cloneState(this.current);
      let childNode;
      if (existing) {
        if (reopen && existing.status === "done") {
          const reopened = cloneTaskNode(existing);
          reopened.status = "todo";
          delete reopened.completedAt;
          setOwnTask3(next.tasks, targetId, reopened);
          syncReferencingBodyCheckboxes(next.tasks, targetId);
          childNode = reopened;
        } else {
          childNode = existing;
        }
      } else {
        const baseName = normalizedPath.split("/").pop() ?? normalizedPath;
        const defaultTitle = baseName.toLowerCase().endsWith(".md") ? baseName.slice(0, -3) : baseName;
        const title = options?.title?.trim() || defaultTitle;
        const duration = options?.duration !== void 0 && Number.isFinite(options.duration) && options.duration >= 0 ? Math.round(options.duration) : this._defaultDurationMinutes;
        childNode = {
          id: targetId,
          title,
          status: "todo",
          anchored: false,
          duration,
          links: [],
          externalPath: normalizedPath,
          readOnly: true
        };
        setOwnTask3(next.tasks, targetId, childNode);
      }
      if (!alreadyLinked) {
        const allTasksMap = toTaskMap(Object.values(next.tasks));
        const linkIndex = buildTaskLinkIndex(allTasksMap);
        setOwnTask3(
          next.tasks,
          parentTaskId,
          this.linkChildIntoParentNode(
            getOwnTask4(next.tasks, parentTaskId) ?? parent,
            childNode,
            allTasksMap,
            {
              afterTaskId: options?.afterTaskId,
              beforeTaskId: options?.beforeTaskId
            },
            linkIndex
          )
        );
      }
      this.commit(next);
      return getOwnTask4(this.current.tasks, targetId) ?? childNode;
    }
    /**
     * Links an existing task into a parent task's sub-agenda body & links.
     * Optionally reopens completed tasks.
     */
    addExistingSubtaskToParent(parentTaskId, childTaskId, options) {
      const parent = getOwnTask4(this.current.tasks, parentTaskId);
      if (!parent) {
        throw new Error(`Parent task "${parentTaskId}" not found.`);
      }
      if (isExternalTask(parent)) {
        throw new Error(
          `Read-only external note "${parent.title}" cannot be modified as a Sub-Agenda; use Open note or Load .md file.`
        );
      }
      const child = getOwnTask4(this.current.tasks, childTaskId);
      if (!child) {
        throw new Error(`Child task "${childTaskId}" not found.`);
      }
      if (parentTaskId === childTaskId) {
        throw new Error(`Cannot link task "${parentTaskId}" as a subtask of itself.`);
      }
      const allCurrentTasks = Object.values(this.current.tasks);
      const currentTaskMap = toTaskMap(allCurrentTasks);
      const currentLinkIndex = buildTaskLinkIndex(currentTaskMap);
      const reopen = options?.reopen ?? true;
      const alreadyLinked = getDirectLinkedTaskIds(parent, currentTaskMap, {
        includeDone: true,
        linkIndex: currentLinkIndex
      }).includes(childTaskId);
      if (alreadyLinked && (!reopen || child.status !== "done")) {
        return this.current;
      }
      const next = cloneState(this.current);
      const childReopened = reopen && child.status === "done";
      if (childReopened) {
        const reopened = cloneTaskNode(child);
        reopened.status = "todo";
        delete reopened.completedAt;
        setOwnTask3(next.tasks, childTaskId, reopened);
        syncReferencingBodyCheckboxes(next.tasks, childTaskId);
      }
      if (alreadyLinked) {
        return this.commit(next);
      }
      const effectiveChild = getOwnTask4(next.tasks, childTaskId) ?? child;
      const allTasksMap = childReopened ? toTaskMap(Object.values(next.tasks)) : currentTaskMap;
      const nextLinkIndex = childReopened ? buildTaskLinkIndex(allTasksMap) : currentLinkIndex;
      setOwnTask3(
        next.tasks,
        parentTaskId,
        this.linkChildIntoParentNode(
          getOwnTask4(next.tasks, parentTaskId) ?? parent,
          effectiveChild,
          allTasksMap,
          {
            afterTaskId: options?.afterTaskId,
            beforeTaskId: options?.beforeTaskId
          },
          nextLinkIndex
        )
      );
      return this.commit(next);
    }
    /**
     * Phase 2 (Triage): Swipe right -> Now, swipe left -> Later.
     */
    triageNext(decision) {
      if (this.current.triageQueue.length === 0) {
        return this.current;
      }
      const next = cloneState(this.current);
      const taskId = next.triageQueue.shift();
      if (decision === "now") {
        next.nowOrder.push(taskId);
      } else {
        next.laterOrder.push(taskId);
      }
      if (next.triageQueue.length === 0) {
        next.phase = "agenda";
      }
      return this.commit(next);
    }
    /**
     * Phase 2 (Triage): Accept all remaining triage items into "Now" and move to Agenda.
     */
    acceptAllTriage() {
      if (this.current.triageQueue.length === 0) {
        return this.current;
      }
      const next = cloneState(this.current);
      next.nowOrder.push(...next.triageQueue);
      next.triageQueue.length = 0;
      next.phase = "agenda";
      return this.commit(next);
    }
    /**
     * Phase 3 (Agenda): Reorders a task within `nowOrder`.
     */
    reorderNow(taskId, toIndex) {
      const fromIndex = this.current.nowOrder.indexOf(taskId);
      if (fromIndex === -1) {
        throw new Error(`Task "${taskId}" is not in the Now agenda.`);
      }
      const clampedTarget = Math.max(0, Math.min(toIndex, this.current.nowOrder.length - 1));
      if (fromIndex === clampedTarget) {
        return this.current;
      }
      const next = cloneState(this.current);
      next.nowOrder.splice(fromIndex, 1);
      next.nowOrder.splice(clampedTarget, 0, taskId);
      return this.commit(next);
    }
    /**
     * Adjusts a task's duration using the discrete Checkpoint v1 stepping scale.
     */
    stepTaskDuration(taskId, direction) {
      const existing = getOwnTask4(this.current.tasks, taskId);
      if (!existing) {
        throw new Error(`Task "${taskId}" not found.`);
      }
      const nextDuration = direction === "up" ? stepDurationUp(existing.duration) : stepDurationDown(existing.duration);
      if (nextDuration === existing.duration) {
        return this.current;
      }
      const next = cloneState(this.current);
      setOwnTask3(next.tasks, taskId, {
        ...cloneTaskNode(existing),
        duration: nextDuration
      });
      return this.commit(next);
    }
    /**
     * Moves a task from `nowOrder` to `laterOrder`.
     */
    deferNowToLater(taskId) {
      const idx = this.current.nowOrder.indexOf(taskId);
      if (idx === -1) {
        throw new Error(`Task "${taskId}" is not in the Now agenda.`);
      }
      const existing = getOwnTask4(this.current.tasks, taskId);
      if (existing?.status === "done") {
        throw new Error(
          `Cannot defer completed task "${existing.title}" to Later (reopen or clear it instead).`
        );
      }
      const next = cloneState(this.current);
      next.nowOrder.splice(idx, 1);
      if (!next.laterOrder.includes(taskId)) {
        next.laterOrder.push(taskId);
      }
      return this.commit(next);
    }
    /**
     * Moves a task from `laterOrder` back into `nowOrder`.
     */
    promoteLaterToNow(taskId) {
      const idx = this.current.laterOrder.indexOf(taskId);
      if (idx === -1) {
        throw new Error(`Task "${taskId}" is not in the Later list.`);
      }
      const next = cloneState(this.current);
      next.laterOrder.splice(idx, 1);
      if (!next.nowOrder.includes(taskId)) {
        next.nowOrder.push(taskId);
      }
      return this.commit(next);
    }
    /**
     * Removes a task from the Later drawer without deleting its note or marking it done.
     * No-op (returns the current state) when the task is not in Later.
     */
    removeFromLater(taskId) {
      if (!this.current.laterOrder.includes(taskId)) {
        return this.current;
      }
      const next = cloneState(this.current);
      next.laterOrder = next.laterOrder.filter((id) => id !== taskId);
      return this.commit(next);
    }
    /**
     * Updates a task's title cleanly and keeps a matching default H1 heading (`# <old title>`)
     * in sync without touching custom headings or note content.
     */
    updateTaskTitle(taskId, rawTitle) {
      const existing = getOwnTask4(this.current.tasks, taskId);
      if (!existing) {
        throw new Error(`Task "${taskId}" not found.`);
      }
      const title = rawTitle.trim();
      if (title.length === 0) {
        throw new Error("Task title cannot be empty.");
      }
      if (existing.title === title) {
        return this.current;
      }
      const preRenameTasksMap = toTaskMap(Object.values(this.current.tasks));
      const updated = cloneTaskNode(existing);
      updated.title = title;
      if (updated.body !== void 0) {
        const firstNewline = updated.body.indexOf("\n");
        const firstLine = firstNewline === -1 ? updated.body : updated.body.slice(0, firstNewline);
        const cleanFirstLine = firstLine.replace(/\r$/, "");
        if (cleanFirstLine === `# ${existing.title}`) {
          const prevBodyLinks = extractWikilinks(updated.body);
          const lineEnding = firstLine.endsWith("\r") ? "\r" : "";
          const rest = firstNewline === -1 ? "" : updated.body.slice(firstNewline);
          updated.body = `# ${title}${lineEnding}${rest}`;
          const nextBodyLinks = extractWikilinks(updated.body);
          if (nextBodyLinks.length > 0 || prevBodyLinks.length > 0) {
            const prevBodySet = new Set(prevBodyLinks);
            const headOnlyLinks = existing.links.filter((l) => !prevBodySet.has(l));
            updated.links = mergeParentBodyAndHeadLinks(
              nextBodyLinks,
              headOnlyLinks,
              preRenameTasksMap,
              /* @__PURE__ */ new Set([taskId])
            );
          }
        }
      }
      const next = cloneState(this.current);
      setOwnTask3(next.tasks, taskId, updated);
      syncReferencingBodyWikilinks(next.tasks, taskId, existing.title, title, preRenameTasksMap);
      return this.commit(next);
    }
    /**
     * Updates a task's Markdown body and recomputes deduplicated wikilinks.
     */
    updateTaskBody(taskId, body) {
      const existing = getOwnTask4(this.current.tasks, taskId);
      if (!existing) {
        throw new Error(`Task "${taskId}" not found.`);
      }
      if (isExternalTask(existing)) {
        throw new Error(
          `Read-only external note "${existing.title}" body cannot be modified; open the note directly instead.`
        );
      }
      const links = extractWikilinks(body);
      if (existing.body === body && existing.links.length === links.length && existing.links.every((l, i) => l === links[i])) {
        return this.current;
      }
      const next = cloneState(this.current);
      setOwnTask3(next.tasks, taskId, {
        ...cloneTaskNode(existing),
        body,
        links
      });
      return this.commit(next);
    }
    /**
     * Anchors a task as a Stone (`anchored: true` + `due`) or unanchors it back to Liquid.
     */
    setAnchored(taskId, anchored, due) {
      const existing = getOwnTask4(this.current.tasks, taskId);
      if (!existing) {
        throw new Error(`Task "${taskId}" not found.`);
      }
      if (anchored) {
        if (!due) {
          throw new Error(`Setting anchored=true on task "${taskId}" requires a "due" timestamp.`);
        }
        if (Number.isNaN(parseTimestampInTimeZone(due, this.timeOptions))) {
          throw new Error(`Invalid "due" timestamp for task "${taskId}": "${due}".`);
        }
        if (existing.anchored && existing.due === due) {
          return this.current;
        }
      } else if (!existing.anchored && existing.due === void 0) {
        return this.current;
      }
      const next = cloneState(this.current);
      const updated = {
        ...cloneTaskNode(existing),
        anchored
      };
      if (anchored && due) {
        updated.due = due;
      } else if (!anchored) {
        delete updated.due;
      }
      setOwnTask3(next.tasks, taskId, updated);
      return this.commit(next);
    }
    /**
     * Anchors a task as a Stone at its current calculated position on the Agenda timeline
     * (`slot.start`, preserving the full calendar date across midnight rollovers) — never `now()`.
     */
    anchorAtCurrentPosition(taskId, currentTime) {
      const existing = getOwnTask4(this.current.tasks, taskId);
      if (!existing) {
        throw new Error(`Task "${taskId}" not found.`);
      }
      const slots = this.getTimeline(currentTime);
      const slot = slots.find((s) => s.kind === "task" && s.task.id === taskId);
      if (!slot || slot.kind !== "task") {
        throw new Error(`Task "${taskId}" is not on the active Agenda timeline.`);
      }
      const dueIso = formatLocalIsoDateTime(slot.start, this.timeOptions);
      return this.setAnchored(taskId, true, dueIso);
    }
    /**
     * Marks a task as 'done' or 'todo'.
     * Completed tasks remain in `nowOrder` (so they stay visible in the Agenda view with 0m timeline
     * duration and completed styling), while completed tasks in `laterOrder` or `triageQueue` are
     * pruned from those queues.
     */
    setStatus(taskId, status, timestamp = /* @__PURE__ */ new Date()) {
      const existing = getOwnTask4(this.current.tasks, taskId);
      if (!existing) {
        throw new Error(`Task "${taskId}" not found.`);
      }
      if (existing.status === status) {
        return this.current;
      }
      const next = cloneState(this.current);
      const updatedTask = {
        ...cloneTaskNode(existing),
        status
      };
      if (status === "done") {
        updatedTask.completedAt = timestamp.toISOString();
      } else {
        delete updatedTask.completedAt;
      }
      setOwnTask3(next.tasks, taskId, updatedTask);
      syncReferencingBodyCheckboxes(next.tasks, taskId);
      if (status === "done") {
        next.laterOrder = next.laterOrder.filter((id) => id !== taskId);
        next.triageQueue = next.triageQueue.filter((id) => id !== taskId);
        if (next.phase === "triage" && next.triageQueue.length === 0) {
          next.phase = "agenda";
        }
      }
      return this.commit(next);
    }
    /**
     * Clears all completed (`status === 'done'`) task IDs from `nowOrder` (or removes completed
     * direct subtask wikilinks/checkboxes from `parentTaskId` when clearing inside a sub-agenda) so
     * `nowOrder` and `stream-and-stones.md` never accumulate unboundedly while task `.md` files remain intact.
     */
    clearDoneFromAgenda(parentTaskId) {
      if (parentTaskId) {
        const parent = getOwnTask4(this.current.tasks, parentTaskId);
        if (!parent || isExternalTask(parent)) {
          return this.current;
        }
        const allTasksMap = toTaskMap(Object.values(this.current.tasks));
        const linkIndex = this.buildLinkIndexIfNeeded(parent, allTasksMap);
        const doneDirectIds = new Set(
          getDirectLinkedTaskIds(parent, allTasksMap, { includeDone: true, linkIndex }).filter(
            (id) => getOwnTask4(this.current.tasks, id)?.status === "done"
          )
        );
        if (doneDirectIds.size === 0) {
          return this.current;
        }
        const updatedParent = this.unlinkTasksFromParentNode(
          parent,
          doneDirectIds,
          allTasksMap,
          linkIndex
        );
        const next2 = cloneState(this.current);
        setOwnTask3(next2.tasks, parentTaskId, updatedParent);
        return this.commit(next2);
      }
      const filteredNow = this.current.nowOrder.filter(
        (id) => getOwnTask4(this.current.tasks, id)?.status !== "done"
      );
      if (filteredNow.length === this.current.nowOrder.length) {
        return this.current;
      }
      const next = cloneState(this.current);
      next.nowOrder = filteredNow;
      return this.commit(next);
    }
    /**
     * Removes any item (`todo` or `done`) from the active Agenda (or from parent task's
     * sub-agenda links) with full Undo/Redo support, without deleting its .md file.
     */
    removeFromAgenda(taskId, parentTaskId) {
      if (parentTaskId) {
        const parent = getOwnTask4(this.current.tasks, parentTaskId);
        if (!parent || isExternalTask(parent)) {
          return this.current;
        }
        const allTasksMap = toTaskMap(Object.values(this.current.tasks));
        let activeIndex = this.buildLinkIndexIfNeeded(parent, allTasksMap);
        const resolve = (rawLink) => {
          if (!activeIndex && !allTasksMap.has(rawLink)) {
            activeIndex = buildTaskLinkIndex(allTasksMap);
          }
          return resolveLinkedTask(rawLink, allTasksMap, activeIndex);
        };
        const targetResolved = resolve(taskId);
        const targetId = targetResolved ? targetResolved.id : taskId;
        const hadHeadLink = parent.links.some((rawLink) => resolve(rawLink)?.id === targetId);
        const hadDirectLink = getDirectLinkedTaskIds(parent, allTasksMap, {
          includeDone: true,
          linkIndex: activeIndex
        }).includes(targetId);
        if (!hadDirectLink && !hadHeadLink) {
          return this.current;
        }
        const updatedParent = this.unlinkTasksFromParentNode(
          parent,
          /* @__PURE__ */ new Set([targetId]),
          allTasksMap,
          activeIndex
        );
        const next2 = cloneState(this.current);
        setOwnTask3(next2.tasks, parentTaskId, updatedParent);
        return this.commit(next2);
      }
      if (!this.current.nowOrder.includes(taskId)) {
        return this.current;
      }
      const next = cloneState(this.current);
      next.nowOrder = next.nowOrder.filter((id) => id !== taskId);
      return this.commit(next);
    }
    /**
     * Replaces the active Agenda (`nowOrder`) with the given task IDs, transitioning to 'agenda'.
     */
    replaceAgenda(taskIds) {
      const validIds = [];
      const seen = /* @__PURE__ */ new Set();
      for (const id of taskIds) {
        if (!seen.has(id) && hasOwnTask2(this.current.tasks, id)) {
          seen.add(id);
          validIds.push(id);
        }
      }
      const next = cloneState(this.current);
      next.nowOrder = validIds;
      next.triageQueue = next.triageQueue.filter((id) => !seen.has(id));
      next.laterOrder = next.laterOrder.filter((id) => !seen.has(id));
      next.phase = "agenda";
      if (areStatesEqual(this.current, next)) {
        return this.current;
      }
      return this.commit(next);
    }
    /**
     * Computes the exact insertion index in `order` so a materialized Ghost fills `[ghost.start, ghost.end]`:
     * - Inserts before the earlier of `ghost.beforeLiquidTaskId` and `ghost.beforeStoneTaskId`
     *   (preventing a jumped liquid task ahead of the Stone from re-emitting the same Ghost gap).
     * - Also inserts ahead of any earlier out-of-order active Stone whose scheduled end extends past
     *   `ghost.start` (which would otherwise constrain the materialized task's `minStartMs`).
     */
    resolveGhostInsertIndex(order, ghost, allTasksMap, linkIndex, excludeRollupIds) {
      let insertIdx = order.length;
      const stoneIdx = order.indexOf(ghost.beforeStoneTaskId);
      if (stoneIdx !== -1 && stoneIdx < insertIdx) {
        insertIdx = stoneIdx;
      }
      if (ghost.beforeLiquidTaskId !== void 0) {
        const liquidIdx = order.indexOf(ghost.beforeLiquidTaskId);
        if (liquidIdx !== -1 && liquidIdx < insertIdx) {
          insertIdx = liquidIdx;
        }
      }
      const ghostStartMs = ghost.start.getTime();
      if (!Number.isNaN(ghostStartMs)) {
        let activeIndex = linkIndex;
        for (let k = 0; k < insertIdx; k++) {
          const task = allTasksMap.get(order[k]);
          if (!task || !task.anchored || task.status === "done" || !task.due) {
            continue;
          }
          const dueMs = parseTimestampInTimeZone(task.due, this.timeOptions);
          if (Number.isNaN(dueMs)) {
            continue;
          }
          if (dueMs > ghostStartMs) {
            insertIdx = k;
            break;
          }
          let durationMinutes = normalizeDuration(task.duration);
          if (dueMs + durationMinutes * 6e4 <= ghostStartMs && task.links.length > 0) {
            if (!activeIndex) {
              activeIndex = buildTaskLinkIndex(allTasksMap);
            }
            durationMinutes = calculateRollupSummary(
              task.id,
              allTasksMap,
              activeIndex,
              excludeRollupIds
            ).rollupMinutes;
          }
          if (dueMs + durationMinutes * 6e4 > ghostStartMs) {
            insertIdx = k;
            break;
          }
        }
      }
      return insertIdx;
    }
    /**
     * Materializes an ephemeral Ghost slot into a concrete liquid TaskNode
     * inserted at the exact slot that fills the Ghost gap.
     */
    materializeGhost(ghost, rawTitle, timestamp = /* @__PURE__ */ new Date()) {
      const title = rawTitle.trim();
      if (title.length === 0) {
        throw new Error("Cannot materialize a Ghost slot with an empty title.");
      }
      const duration = Math.max(1, Math.round(ghost.durationMinutes));
      const id = this.allocateUniqueId(title, timestamp);
      const body = `# ${title}
`;
      const task = {
        id,
        title,
        status: "todo",
        anchored: false,
        duration,
        links: extractWikilinks(body),
        body
      };
      const next = cloneState(this.current);
      const allTasksMap = toTaskMap(Object.values(this.current.tasks));
      const insertIdx = this.resolveGhostInsertIndex(next.nowOrder, ghost, allTasksMap);
      setOwnTask3(next.tasks, id, task);
      next.nowOrder.splice(insertIdx, 0, id);
      this.commit(next);
      return task;
    }
    /**
     * Loads an explicit single-layer list of task IDs into either Triage or Agenda
     * without moving or deleting any task files. Commits through Undo/Redo history.
     */
    loadTaskIdsIntoPhase(taskIds, targetPhase, options) {
      const allowDone = Boolean(options?.includeDone && targetPhase === "agenda");
      const validIds = [];
      const seen = /* @__PURE__ */ new Set();
      for (const id of taskIds) {
        if (seen.has(id)) {
          continue;
        }
        const task = getOwnTask4(this.current.tasks, id);
        if (task && (task.status === "todo" || allowDone && task.status === "done")) {
          seen.add(id);
          validIds.push(id);
        }
      }
      const next = cloneState(this.current);
      next.phase = targetPhase;
      if (targetPhase === "triage") {
        next.triageQueue = validIds;
        next.nowOrder = [];
        next.laterOrder = [];
      } else {
        next.nowOrder = validIds;
        next.triageQueue = [];
        next.laterOrder = [];
      }
      if (areStatesEqual(this.current, next)) {
        return this.current;
      }
      return this.commit(next);
    }
    /**
     * Digests a single Markdown file's single-layer links & todos (no recursive traversal):
     * - Resolves existing tasks from wikilinks and plain `- [ ]` / `- [x]` todos in the body & head
     * - Materializes new tasks (or adopts semi-prepared `.md` files) for plain `- [ ]` todos and uncreated `- [ ] [[...]]` links
     * - Synchronizes the `links: [...]` list in the YAML frontmatter head and upgrades plain `- [ ]` lines to `- [ ] [[id|title]]`
     * - Loads the resolved tasks into Triage or Agenda without moving files (with non-destructive empty-load guard).
     */
    loadFromLinkFile(markdown, targetPhase, options) {
      if (isWorkspaceMetaMarkdown(markdown) || isAgendaHistoryMarkdown(markdown)) {
        return {
          taskIds: [],
          unresolvedLinks: [],
          sourceTitle: isAgendaHistoryMarkdown(markdown) ? "Agenda History" : "Stream & Stones Workspace",
          skippedDoneIds: [],
          createdTaskIds: [],
          adoptedTaskPaths: {},
          digestedMarkdown: markdown,
          digestedContentChanged: false,
          applied: false
        };
      }
      const includeDone = this.resolveLinkFileIncludeDone(markdown, targetPhase, options);
      const digested = this.runLinkFileDigestion(markdown, includeDone, options);
      const createdTaskIds = digested.createdTasks.map((t2) => t2.id);
      let parsedSourceTask = null;
      if (!isAgendaExportMarkdown(markdown)) {
        try {
          const parsedTask = parseTaskMarkdown(markdown);
          if (hasOwnTask2(this.current.tasks, parsedTask.id)) {
            parsedSourceTask = parsedTask;
          }
        } catch {
          parsedSourceTask = null;
        }
      }
      if (digested.taskIds.length === 0) {
        if (digested.createdTasks.length > 0 || parsedSourceTask) {
          const next2 = cloneState(this.current);
          for (const created of digested.createdTasks) {
            setOwnTask3(next2.tasks, created.id, created);
          }
          if (parsedSourceTask && hasOwnTask2(next2.tasks, parsedSourceTask.id)) {
            setOwnTask3(next2.tasks, parsedSourceTask.id, {
              ...cloneTaskNode(parsedSourceTask),
              body: digested.updatedBody.replace(/^\r?\n/, ""),
              links: [...digested.headLinks]
            });
          }
          if (!areStatesEqual(this.current, next2)) {
            this.commit(next2);
          }
        }
        return {
          taskIds: [],
          unresolvedLinks: digested.unresolvedLinks,
          sourceTitle: digested.sourceTitle,
          skippedDoneIds: digested.skippedDoneIds,
          createdTaskIds,
          adoptedTaskPaths: digested.adoptedTaskPaths,
          digestedMarkdown: digested.digestedMarkdown,
          digestedContentChanged: digested.contentChanged,
          applied: false
        };
      }
      const next = cloneState(this.current);
      for (const created of digested.createdTasks) {
        setOwnTask3(next.tasks, created.id, created);
      }
      if (parsedSourceTask && hasOwnTask2(next.tasks, parsedSourceTask.id)) {
        setOwnTask3(next.tasks, parsedSourceTask.id, {
          ...cloneTaskNode(parsedSourceTask),
          body: digested.updatedBody.replace(/^\r?\n/, ""),
          links: [...digested.headLinks]
        });
      }
      const allowDone = Boolean(includeDone && targetPhase === "agenda");
      const validIds = [];
      const seen = /* @__PURE__ */ new Set();
      for (const id of digested.taskIds) {
        if (seen.has(id)) {
          continue;
        }
        const task = getOwnTask4(next.tasks, id);
        if (task && (task.status === "todo" || allowDone && task.status === "done")) {
          seen.add(id);
          validIds.push(id);
        }
      }
      next.phase = targetPhase;
      if (targetPhase === "triage") {
        next.triageQueue = validIds;
        next.nowOrder = [];
        next.laterOrder = [];
      } else if (options?.mode === "append") {
        const loadedSet = new Set(validIds);
        const existingNowSet = new Set(this.current.nowOrder);
        next.nowOrder = [...this.current.nowOrder, ...validIds.filter((id) => !existingNowSet.has(id))];
        next.triageQueue = this.current.triageQueue.filter((id) => !loadedSet.has(id));
        next.laterOrder = this.current.laterOrder.filter((id) => !loadedSet.has(id));
      } else {
        next.nowOrder = validIds;
        next.triageQueue = [];
        next.laterOrder = [];
      }
      if (!areStatesEqual(this.current, next)) {
        this.commit(next);
      }
      return {
        taskIds: digested.taskIds,
        unresolvedLinks: digested.unresolvedLinks,
        sourceTitle: digested.sourceTitle,
        skippedDoneIds: digested.skippedDoneIds,
        createdTaskIds,
        adoptedTaskPaths: digested.adoptedTaskPaths,
        digestedMarkdown: digested.digestedMarkdown,
        digestedContentChanged: digested.contentChanged,
        applied: true,
        appliedTaskIds: validIds
      };
    }
    /**
     * Resolves which tasks a single Markdown link file would load (pure, no commit).
     */
    previewLinkFile(markdown, targetPhase, options) {
      if (isWorkspaceMetaMarkdown(markdown) || isAgendaHistoryMarkdown(markdown)) {
        return {
          taskIds: [],
          unresolvedLinks: [],
          sourceTitle: isAgendaHistoryMarkdown(markdown) ? "Agenda History" : "Stream & Stones Workspace",
          skippedDoneIds: [],
          createdTaskIds: [],
          adoptedTaskPaths: {},
          digestedMarkdown: markdown,
          digestedContentChanged: false
        };
      }
      const includeDone = this.resolveLinkFileIncludeDone(markdown, targetPhase, options);
      const digested = this.runLinkFileDigestion(markdown, includeDone, options);
      return {
        taskIds: digested.taskIds,
        unresolvedLinks: digested.unresolvedLinks,
        sourceTitle: digested.sourceTitle,
        skippedDoneIds: digested.skippedDoneIds,
        createdTaskIds: digested.createdTasks.map((t2) => t2.id),
        adoptedTaskPaths: digested.adoptedTaskPaths,
        digestedMarkdown: digested.digestedMarkdown,
        digestedContentChanged: digested.contentChanged
      };
    }
    runLinkFileDigestion(markdown, includeDone, options) {
      const timestamp = options?.timestamp ?? /* @__PURE__ */ new Date();
      const reservedIds = /* @__PURE__ */ new Set();
      const isExportSnapshot = isAgendaExportMarkdown(markdown);
      let excludeTaskId = options?.excludeTaskId;
      if (!excludeTaskId && !isExportSnapshot) {
        try {
          const parsed = parseTaskMarkdown(markdown);
          if (hasOwnTask2(this.current.tasks, parsed.id)) {
            excludeTaskId = parsed.id;
          }
        } catch {
        }
      }
      return digestMarkdownForTasks(markdown, {
        tasks: Object.values(this.current.tasks),
        allocateId: (title) => this.allocateUniqueIdWithReserved(title, timestamp, reservedIds),
        defaultDurationMinutes: this._defaultDurationMinutes,
        excludeTaskId,
        includeDone,
        materializeCheckboxWikilinks: !isExportSnapshot,
        materializeBulletWikilinks: false,
        semiPreparedFiles: options?.semiPreparedFiles,
        syncExistingCheckboxes: !isExportSnapshot,
        hydrateExternalFilesAsReadOnly: isExportSnapshot,
        preserveSourceMarkdown: isExportSnapshot
      });
    }
    /**
     * Digests a parent task's Markdown body and head when opening it for Sub-Agenda view:
     * - Incorporates optional fresh Markdown read from disk/Vault
     * - Converts plain `- [ ] Title` / `- [x] Title` todos into linked tasks (`- [ ] [[id|Title]]`)
     * - Materializes or adopts uncreated `- [ ] [[Target]]` and `- [[Target]]` subtasks
     * - Synchronizes the `links: [...]` array in the parent task's YAML frontmatter head.
     */
    digestSubAgenda(parentTaskId, options = {}) {
      const existingParent = Object.prototype.hasOwnProperty.call(this.current.tasks, parentTaskId) ? this.current.tasks[parentTaskId] : void 0;
      if (!existingParent || isExternalTask(existingParent)) {
        return {
          parentTaskId,
          taskIds: [],
          createdTaskIds: [],
          adoptedTaskPaths: {},
          changed: false
        };
      }
      const timestamp = options.timestamp ?? /* @__PURE__ */ new Date();
      const reservedIds = /* @__PURE__ */ new Set([parentTaskId]);
      let baseParent = cloneTaskNode(existingParent);
      if (options.freshMarkdown !== void 0) {
        const { task: parsedFresh } = parseSemiPreparedTaskMarkdown(options.freshMarkdown, {
          fallbackTitle: existingParent.title,
          allocateId: () => parentTaskId,
          defaultStatus: existingParent.status,
          defaultDurationMinutes: existingParent.duration
        });
        baseParent = {
          ...parsedFresh,
          id: parentTaskId
        };
      }
      const parentMarkdown = options.freshMarkdown !== void 0 ? options.freshMarkdown : serializeTaskMarkdown(baseParent);
      const digested = digestMarkdownForTasks(parentMarkdown, {
        tasks: Object.values(this.current.tasks),
        allocateId: (title) => this.allocateUniqueIdWithReserved(title, timestamp, reservedIds),
        defaultDurationMinutes: this._defaultDurationMinutes,
        excludeTaskId: parentTaskId,
        includeDone: true,
        materializeCheckboxWikilinks: true,
        materializeBulletWikilinks: true,
        semiPreparedFiles: options.semiPreparedFiles,
        syncExistingCheckboxes: true
      });
      const updatedParent = {
        ...baseParent,
        body: digested.updatedBody.replace(/^\r?\n/, ""),
        links: [...digested.headLinks]
      };
      const changed = digested.createdTasks.length > 0 || !areTasksEqual(existingParent, updatedParent);
      let proseOnlyLinksDrift = false;
      if (changed && options.freshMarkdown === void 0 && digested.createdTasks.length === 0 && existingParent.body === updatedParent.body) {
        const allTasksMap = toTaskMap(Object.values(this.current.tasks));
        const nextHeadSet = new Set(updatedParent.links);
        const bodyWikilinksSet = new Set(extractWikilinks(existingParent.body ?? ""));
        const removedLinks = existingParent.links.filter((l) => !nextHeadSet.has(l));
        const addedLinks = updatedParent.links.filter((l) => !existingParent.links.includes(l));
        let driftLinkIndex;
        proseOnlyLinksDrift = addedLinks.length === 0 && removedLinks.length > 0 && removedLinks.every((l) => {
          if (!bodyWikilinksSet.has(l)) {
            return false;
          }
          if (!driftLinkIndex && !allTasksMap.has(l)) {
            driftLinkIndex = buildTaskLinkIndex(allTasksMap);
          }
          return !resolveLinkedTask(l, allTasksMap, driftLinkIndex);
        });
      }
      const externalSyncOnly = options.freshMarkdown !== void 0 && digested.createdTasks.length === 0 && !digested.contentChanged || proseOnlyLinksDrift;
      if (changed) {
        const next = cloneState(this.current);
        for (const created of digested.createdTasks) {
          setOwnTask3(next.tasks, created.id, created);
        }
        setOwnTask3(next.tasks, parentTaskId, updatedParent);
        if (!areStatesEqual(this.current, next)) {
          if (externalSyncOnly) {
            this.syncExternalState(next);
          } else {
            this.commit(next);
          }
        }
      }
      return {
        parentTaskId,
        taskIds: digested.taskIds,
        createdTaskIds: digested.createdTasks.map((t2) => t2.id),
        adoptedTaskPaths: digested.adoptedTaskPaths,
        changed,
        externalSyncOnly: changed && externalSyncOnly
      };
    }
    /**
     * Exported Agenda files (`type: stream-and-stones-agenda`) reload faithfully into Agenda,
     * including `done` tasks (shown at 0m per 060/063), unless the caller decides explicitly.
     */
    resolveLinkFileIncludeDone(markdown, targetPhase, options) {
      return options?.includeDone ?? (targetPhase === "agenda" && isAgendaExportMarkdown(markdown));
    }
    /**
     * Exports the current calculated Agenda timeline into a standalone Markdown file
     * containing single-layer wikilinks that can later be loaded back into Triage or Agenda.
     */
    exportAgendaMarkdown(currentTime, options) {
      const targetIds = options?.taskIds ?? this.current.nowOrder;
      const agendaTasks = [];
      for (const id of targetIds) {
        const task = getOwnTask4(this.current.tasks, id);
        if (task) {
          agendaTasks.push(task);
        }
      }
      const allTasks = Object.values(this.current.tasks);
      const timeOptions = options?.timeOptions ?? this.timeOptions;
      const translate = options?.translate ?? createTranslator(void 0, timeOptions.locale);
      const slots = calculateTimeline(agendaTasks, currentTime, allTasks, timeOptions);
      return exportAgendaMarkdown({
        ...options,
        timeOptions,
        translate,
        slots,
        exportedAt: currentTime
      });
    }
    /**
     * Computes a single-layer sub-agenda timeline for `parentTaskId` using its direct linked
     * subtasks (including completed `done` subtasks, which collapse to 0m timeline duration)
     * while preserving full-workspace rollup lookups for each subtask.
     */
    getSubAgendaTimeline(parentTaskId, currentTime) {
      const parent = Object.prototype.hasOwnProperty.call(this.current.tasks, parentTaskId) ? this.current.tasks[parentTaskId] : void 0;
      if (!parent || !parent.body && parent.links.length === 0) {
        return [];
      }
      const allTasksMap = toTaskMap(Object.values(this.current.tasks));
      const linkIndex = this.buildLinkIndexIfNeeded(parent, allTasksMap);
      const directIds = getDirectLinkedTaskIds(parent, allTasksMap, {
        includeDone: true,
        linkIndex
      });
      const directTasks = [];
      for (const id of directIds) {
        const child = allTasksMap.get(id);
        if (child) {
          directTasks.push(child);
        }
      }
      return calculateTimeline(
        directTasks,
        currentTime,
        allTasksMap,
        this.timeOptions,
        linkIndex,
        [parentTaskId]
      );
    }
    /**
     * Anchors a subtask as a Stone at its calculated position inside a parent task's sub-agenda.
     */
    anchorAtSubAgendaPosition(parentTaskId, taskId, currentTime) {
      const existing = Object.prototype.hasOwnProperty.call(this.current.tasks, taskId) ? this.current.tasks[taskId] : void 0;
      if (!existing) {
        throw new Error(`Task "${taskId}" not found.`);
      }
      const slots = this.getSubAgendaTimeline(parentTaskId, currentTime);
      const slot = slots.find((s) => s.kind === "task" && s.task.id === taskId);
      if (!slot || slot.kind !== "task") {
        throw new Error(`Task "${taskId}" is not on the active sub-agenda timeline.`);
      }
      const dueIso = formatLocalIsoDateTime(slot.start, this.timeOptions);
      return this.setAnchored(taskId, true, dueIso);
    }
    /**
     * Creates a new flat task file and links it directly into `parentTaskId`'s body/links
     * so it appears immediately inside that task's sub-agenda.
     */
    addSubtaskToParent(parentTaskId, rawTitle, options = {}, timestamp = /* @__PURE__ */ new Date()) {
      const parent = getOwnTask4(this.current.tasks, parentTaskId);
      if (!parent) {
        throw new Error(`Parent task "${parentTaskId}" not found.`);
      }
      if (isExternalTask(parent)) {
        throw new Error(
          `Read-only external note "${parent.title}" cannot be modified as a Sub-Agenda; use Open note or Load .md file.`
        );
      }
      const title = rawTitle.trim();
      if (title.length === 0) {
        throw new Error("Cannot capture an empty thought.");
      }
      const id = this.allocateUniqueId(title, timestamp);
      const body = `# ${title}
`;
      const duration = options.duration !== void 0 && Number.isFinite(options.duration) && options.duration >= 0 ? Math.round(options.duration) : this._defaultDurationMinutes;
      const child = {
        id,
        title,
        status: "todo",
        anchored: false,
        duration,
        links: extractWikilinks(body),
        body
      };
      const next = cloneState(this.current);
      setOwnTask3(next.tasks, id, child);
      const allTasksMap = toTaskMap(Object.values(next.tasks));
      const linkIndex = this.buildLinkIndexIfNeeded(parent, allTasksMap);
      setOwnTask3(
        next.tasks,
        parentTaskId,
        this.linkChildIntoParentNode(parent, child, allTasksMap, options, linkIndex)
      );
      this.commit(next);
      return child;
    }
    /**
     * Materializes an ephemeral Ghost slot inside a task's sub-agenda by creating a new flat task
     * with the gap's duration and linking it at the exact slot that fills the Ghost gap.
     */
    materializeGhostInSubAgenda(parentTaskId, ghost, rawTitle, timestamp = /* @__PURE__ */ new Date()) {
      const title = rawTitle.trim();
      if (title.length === 0) {
        throw new Error("Cannot materialize a Ghost slot with an empty title.");
      }
      const parent = getOwnTask4(this.current.tasks, parentTaskId);
      let beforeTaskId = ghost.beforeLiquidTaskId ?? ghost.beforeStoneTaskId ?? null;
      if (parent && !isExternalTask(parent)) {
        const allTasksMap = toTaskMap(Object.values(this.current.tasks));
        const linkIndex = this.buildLinkIndexIfNeeded(parent, allTasksMap);
        const directIds = getDirectLinkedTaskIds(parent, allTasksMap, {
          includeDone: true,
          linkIndex
        });
        const insertIdx = this.resolveGhostInsertIndex(directIds, ghost, allTasksMap, linkIndex, [
          parentTaskId
        ]);
        beforeTaskId = insertIdx < directIds.length ? directIds[insertIdx] : null;
      }
      return this.addSubtaskToParent(
        parentTaskId,
        title,
        {
          beforeTaskId,
          duration: Math.max(1, Math.round(ghost.durationMinutes))
        },
        timestamp
      );
    }
    /**
     * Reorders a liquid subtask up (negative `delta`) or down (positive `delta`) among a parent
     * task's direct subtasks in a single atomic commit, updating both `parent.links` and the
     * parent's Markdown wikilink order.
     */
    reorderSubtaskInParent(parentTaskId, taskId, delta) {
      const parent = getOwnTask4(this.current.tasks, parentTaskId);
      if (!parent) {
        throw new Error(`Parent task "${parentTaskId}" not found.`);
      }
      if (isExternalTask(parent)) {
        return this.current;
      }
      const target = getOwnTask4(this.current.tasks, taskId);
      const totalSteps = Math.abs(Math.trunc(delta));
      if (!target || target.anchored || target.status === "done" && Boolean(target.completedAt) && isValidIsoTimestamp(target.completedAt) || totalSteps === 0) {
        return this.current;
      }
      const stepDir = delta < 0 ? -1 : 1;
      const allTasksMap = toTaskMap(Object.values(this.current.tasks));
      const updatedParent = cloneTaskNode(parent);
      let sharedLinkIndex = this.buildLinkIndexIfNeeded(updatedParent, allTasksMap);
      const resolveLink = (rawLink) => {
        if (!sharedLinkIndex && !allTasksMap.has(rawLink)) {
          sharedLinkIndex = buildTaskLinkIndex(allTasksMap);
        }
        return resolveLinkedTask(rawLink, allTasksMap, sharedLinkIndex);
      };
      let changed = false;
      for (let step = 0; step < totalSteps; step++) {
        const directIds = getDirectLinkedTaskIds(updatedParent, allTasksMap, {
          includeDone: true,
          linkIndex: sharedLinkIndex
        });
        const currentPos = directIds.indexOf(taskId);
        if (currentPos === -1) {
          break;
        }
        const nextPos = currentPos + stepDir;
        if (nextPos < 0 || nextPos >= directIds.length) {
          break;
        }
        const swapWithId = directIds[nextPos];
        const nextBody = swapLinkedLinesInBody(
          updatedParent.body,
          taskId,
          swapWithId,
          allTasksMap,
          sharedLinkIndex
        );
        if (nextBody !== void 0 && nextBody !== updatedParent.body) {
          updatedParent.body = nextBody;
          updatedParent.links = mergeParentBodyAndHeadLinks(
            extractWikilinks(nextBody),
            updatedParent.links,
            allTasksMap,
            /* @__PURE__ */ new Set([parentTaskId]),
            sharedLinkIndex
          );
          changed = true;
        } else {
          const bodyLinkIds = new Set(
            updatedParent.body ? extractWikilinks(updatedParent.body).map((l) => resolveLink(l)?.id).filter((id) => Boolean(id)) : []
          );
          const taskInBody = bodyLinkIds.has(taskId);
          const swapInBody = bodyLinkIds.has(swapWithId);
          if (taskInBody !== swapInBody) {
            const headOnlyId = taskInBody ? swapWithId : taskId;
            const bodyAnchorId = taskInBody ? taskId : swapWithId;
            const headOnlyTask = getOwnTask4(this.current.tasks, headOnlyId);
            if (headOnlyTask) {
              const placeBefore = headOnlyId === taskId && stepDir < 0 || bodyAnchorId === taskId && stepDir > 0;
              const linkedParent = this.linkChildIntoParentNode(
                updatedParent,
                headOnlyTask,
                allTasksMap,
                placeBefore ? { beforeTaskId: bodyAnchorId } : { afterTaskId: bodyAnchorId },
                sharedLinkIndex
              );
              updatedParent.body = linkedParent.body;
              updatedParent.links = linkedParent.links;
              changed = true;
            } else {
              break;
            }
          } else {
            const links = [...updatedParent.links];
            const linkIdxA = links.findIndex((l) => resolveLink(l)?.id === taskId);
            const linkIdxB = links.findIndex((l) => resolveLink(l)?.id === swapWithId);
            if (linkIdxA === -1 || linkIdxB === -1) {
              break;
            }
            const tmp = links[linkIdxA];
            links[linkIdxA] = links[linkIdxB];
            links[linkIdxB] = tmp;
            updatedParent.links = links;
            changed = true;
          }
        }
      }
      if (!changed) {
        return this.current;
      }
      const next = cloneState(this.current);
      setOwnTask3(next.tasks, parentTaskId, updatedParent);
      return this.commit(next);
    }
    /**
     * Exports a task's sub-agenda timeline into a standalone Markdown file.
     */
    exportSubAgendaMarkdown(parentTaskId, currentTime, options) {
      const parent = getOwnTask4(this.current.tasks, parentTaskId);
      const slots = this.getSubAgendaTimeline(parentTaskId, currentTime);
      const timeOptions = options?.timeOptions ?? this.timeOptions;
      const translate = options?.translate ?? createTranslator(void 0, timeOptions.locale);
      return exportAgendaMarkdown({
        title: parent?.title,
        ...options,
        timeOptions,
        translate,
        slots,
        exportedAt: currentTime
      });
    }
    /**
     * Builds a `TaskLinkIndex` only when `task` contains at least one non-ID link
     * (title, path, external note, unresolved prose, or plain checkbox) that would
     * otherwise trigger fallback scans inside `resolveLinkedTask`.
     */
    buildLinkIndexIfNeeded(task, allTasksMap) {
      for (const rawLink of task.links) {
        if (!allTasksMap.has(rawLink)) {
          return buildTaskLinkIndex(allTasksMap);
        }
      }
      if (task.body) {
        for (const rawLink of extractWikilinks(task.body)) {
          if (!allTasksMap.has(rawLink)) {
            return buildTaskLinkIndex(allTasksMap);
          }
        }
        if (/^[ \t]*[-*+]\s+\[[ xX]\]\s+/m.test(task.body)) {
          return buildTaskLinkIndex(allTasksMap);
        }
      }
      return void 0;
    }
    /**
     * Returns a cloned parent task with `child` linked into its body & frontmatter `links`
     * using the canonical wikilink target (`externalPath` when safe, otherwise `child.id`).
     */
    linkChildIntoParentNode(parent, child, allTasksMap, placement, linkIndex) {
      const updatedParent = cloneTaskNode(parent);
      const linkTarget = getTaskLinkTarget(child);
      const updatedBody = insertWikilinkLineIntoBody(
        updatedParent.body,
        updatedParent.title,
        linkTarget,
        child.title,
        allTasksMap,
        placement,
        child.status,
        linkIndex
      );
      updatedParent.body = updatedBody;
      updatedParent.links = mergeParentBodyAndHeadLinks(
        extractWikilinks(updatedBody),
        [...updatedParent.links, linkTarget],
        allTasksMap,
        /* @__PURE__ */ new Set([parent.id]),
        linkIndex
      );
      return updatedParent;
    }
    /**
     * Returns a cloned parent task with all links/body lines referencing `removeIds` stripped cleanly.
     */
    unlinkTasksFromParentNode(parent, removeIds, allTasksMap, linkIndex) {
      const updatedParent = cloneTaskNode(parent);
      let activeIndex = linkIndex;
      const resolve = (rawLink) => {
        if (!activeIndex && !allTasksMap.has(rawLink)) {
          activeIndex = buildTaskLinkIndex(allTasksMap);
        }
        return resolveLinkedTask(rawLink, allTasksMap, activeIndex);
      };
      const filteredLinks = updatedParent.links.filter((rawLink) => {
        const resolved = resolve(rawLink);
        return !resolved || !removeIds.has(resolved.id);
      });
      if (updatedParent.body !== void 0) {
        updatedParent.body = unlinkTasksFromParentBody(updatedParent.body, removeIds, resolve);
        const bodyLinks = extractWikilinks(updatedParent.body);
        updatedParent.links = mergeParentBodyAndHeadLinks(
          bodyLinks,
          filteredLinks,
          allTasksMap,
          removeIds,
          activeIndex
        );
      } else {
        updatedParent.links = filteredLinks;
      }
      return updatedParent;
    }
    /**
     * Deduplicates `taskIds` against existing tasks and sorts IDs appearing in the active source
     * list (`nowOrder` or `sourceParentId`'s direct subtasks) in their visible source order.
     */
    orderBatchInSource(taskIds, sourceParentId, lookup) {
      const unique = [];
      const seen = /* @__PURE__ */ new Set();
      for (const id of taskIds) {
        if (!seen.has(id) && hasOwnTask2(this.current.tasks, id)) {
          seen.add(id);
          unique.push(id);
        }
      }
      if (unique.length <= 1) {
        return unique;
      }
      let sourceOrder;
      if (sourceParentId) {
        const parent = getOwnTask4(this.current.tasks, sourceParentId);
        sourceOrder = parent ? getDirectLinkedTaskIds(
          parent,
          lookup?.taskMap ?? Object.values(this.current.tasks),
          { includeDone: true, linkIndex: lookup?.linkIndex }
        ) : [];
      } else {
        sourceOrder = this.current.nowOrder;
      }
      if (sourceOrder.length === 0) {
        return unique;
      }
      const ordered = [];
      const placed = /* @__PURE__ */ new Set();
      for (const id of sourceOrder) {
        if (seen.has(id) && !placed.has(id)) {
          ordered.push(id);
          placed.add(id);
        }
      }
      for (const id of unique) {
        if (!placed.has(id)) {
          ordered.push(id);
        }
      }
      return ordered;
    }
    /**
     * Groups one or more existing tasks into an existing target parent task's sub-agenda
     * in a single atomic Undo commit, removing them from the active source (`nowOrder` or
     * `sourceParentId`) when `removeFromSource !== false`.
     */
    groupTasksIntoParent(childTaskIds, targetParentId, options) {
      const targetParent = getOwnTask4(this.current.tasks, targetParentId);
      if (!targetParent) {
        throw new Error(`Target parent task "${targetParentId}" not found.`);
      }
      if (isExternalTask(targetParent)) {
        throw new Error(
          `Read-only external note "${targetParent.title}" cannot be used as a Sub-Agenda group.`
        );
      }
      const sourceParentId = options?.sourceParentId ?? null;
      if (sourceParentId) {
        const sourceParent = getOwnTask4(this.current.tasks, sourceParentId);
        if (!sourceParent) {
          throw new Error(`Source parent task "${sourceParentId}" not found.`);
        }
        if (isExternalTask(sourceParent)) {
          throw new Error(
            `Read-only external note "${sourceParent.title}" cannot be modified as a Sub-Agenda.`
          );
        }
      }
      const allTasksMap = toTaskMap(Object.values(this.current.tasks));
      const linkIndex = buildTaskLinkIndex(allTasksMap);
      const ordered = this.orderBatchInSource(childTaskIds, sourceParentId, {
        taskMap: allTasksMap,
        linkIndex
      }).filter((id) => id !== targetParentId);
      if (ordered.length === 0) {
        return { parentTaskId: targetParentId, groupedTaskIds: [], createdParent: false };
      }
      const removeFromSource = options?.removeFromSource ?? true;
      const targetWasReachableFromOrdered = removeFromSource && collectReachableTaskIds(ordered, allTasksMap, linkIndex).has(targetParentId);
      const next = cloneState(this.current);
      let updatedTarget = cloneTaskNode(targetParent);
      const existingTargetChildren = new Set(
        getDirectLinkedTaskIds(targetParent, allTasksMap, { includeDone: true, linkIndex })
      );
      let targetChanged = false;
      for (const childId of ordered) {
        const child = getOwnTask4(next.tasks, childId);
        if (!child || existingTargetChildren.has(childId)) {
          continue;
        }
        updatedTarget = this.linkChildIntoParentNode(updatedTarget, child, allTasksMap, {}, linkIndex);
        existingTargetChildren.add(childId);
        targetChanged = true;
      }
      if (targetChanged) {
        setOwnTask3(next.tasks, targetParentId, updatedTarget);
      }
      if (removeFromSource) {
        const removeSet = new Set(ordered);
        if (sourceParentId && sourceParentId !== targetParentId) {
          const sourceParent = getOwnTask4(next.tasks, sourceParentId);
          if (sourceParent) {
            let unlinkedSource = this.unlinkTasksFromParentNode(
              sourceParent,
              removeSet,
              allTasksMap,
              linkIndex
            );
            setOwnTask3(next.tasks, sourceParentId, unlinkedSource);
            if (targetWasReachableFromOrdered) {
              const afterMap = toTaskMap(Object.values(next.tasks));
              const afterIndex = buildTaskLinkIndex(afterMap);
              if (!collectReachableTaskIds([sourceParentId], afterMap, afterIndex).has(targetParentId)) {
                const targetNode = getOwnTask4(next.tasks, targetParentId);
                if (targetNode) {
                  const withTarget = this.linkChildIntoParentNode(
                    sourceParent,
                    targetNode,
                    afterMap,
                    { beforeTaskId: ordered[0] },
                    afterIndex
                  );
                  unlinkedSource = this.unlinkTasksFromParentNode(
                    withTarget,
                    removeSet,
                    afterMap,
                    afterIndex
                  );
                  setOwnTask3(next.tasks, sourceParentId, unlinkedSource);
                }
              }
            }
          }
        } else if (!sourceParentId) {
          let firstRemovedNowIdx = -1;
          for (let i = 0; i < next.nowOrder.length; i++) {
            if (removeSet.has(next.nowOrder[i])) {
              firstRemovedNowIdx = i;
              break;
            }
          }
          next.nowOrder = next.nowOrder.filter((id) => !removeSet.has(id));
          if (targetWasReachableFromOrdered && firstRemovedNowIdx !== -1) {
            const afterMap = toTaskMap(Object.values(next.tasks));
            const afterIndex = buildTaskLinkIndex(afterMap);
            const reachableFromActiveBuckets = collectReachableTaskIds(
              [...next.nowOrder, ...next.laterOrder, ...next.triageQueue],
              afterMap,
              afterIndex
            );
            if (!reachableFromActiveBuckets.has(targetParentId)) {
              const clampedIdx = Math.max(0, Math.min(firstRemovedNowIdx, next.nowOrder.length));
              next.nowOrder.splice(clampedIdx, 0, targetParentId);
            }
          }
        }
      }
      if (areStatesEqual(this.current, next)) {
        return { parentTaskId: targetParentId, groupedTaskIds: [], createdParent: false };
      }
      this.commit(next);
      return { parentTaskId: targetParentId, groupedTaskIds: ordered, createdParent: false };
    }
    /**
     * Creates a new common parent task (default own duration 0m so timeline rollup equals the
     * exact sum of its children), links all selected tasks into it, places it at the first
     * grouped task's slot, and removes the grouped tasks from the active source in one atomic Undo commit.
     */
    groupTasksIntoNewParent(childTaskIds, rawParentTitle, options) {
      const title = rawParentTitle.trim();
      if (title.length === 0) {
        throw new Error("Group title cannot be empty.");
      }
      const sourceParentId = options?.sourceParentId ?? null;
      let currentLookup;
      if (sourceParentId) {
        const sourceParent = getOwnTask4(this.current.tasks, sourceParentId);
        if (!sourceParent) {
          throw new Error(`Source parent task "${sourceParentId}" not found.`);
        }
        if (isExternalTask(sourceParent)) {
          throw new Error(
            `Read-only external note "${sourceParent.title}" cannot be modified as a Sub-Agenda.`
          );
        }
        const currentTasksMap = toTaskMap(Object.values(this.current.tasks));
        currentLookup = { taskMap: currentTasksMap, linkIndex: buildTaskLinkIndex(currentTasksMap) };
      }
      const ordered = this.orderBatchInSource(childTaskIds, sourceParentId, currentLookup).filter(
        (id) => !sourceParentId || id !== sourceParentId
      );
      if (ordered.length === 0) {
        throw new Error("Select at least one task to group.");
      }
      const timestamp = options?.timestamp ?? /* @__PURE__ */ new Date();
      const parentId = this.allocateUniqueId(title, timestamp);
      const duration = options?.duration !== void 0 && Number.isFinite(options.duration) && options.duration >= 0 ? Math.round(options.duration) : 0;
      const next = cloneState(this.current);
      let newParent = {
        id: parentId,
        title,
        status: "todo",
        anchored: false,
        duration,
        links: [],
        body: `# ${title}
`
      };
      setOwnTask3(next.tasks, parentId, newParent);
      const allTasksMap = toTaskMap(Object.values(next.tasks));
      const nextLinkIndex = buildTaskLinkIndex(allTasksMap);
      for (const childId of ordered) {
        const child = getOwnTask4(next.tasks, childId);
        newParent = this.linkChildIntoParentNode(newParent, child, allTasksMap, {}, nextLinkIndex);
      }
      setOwnTask3(next.tasks, parentId, newParent);
      const removeSet = new Set(ordered);
      if (sourceParentId) {
        const sourceParent = getOwnTask4(next.tasks, sourceParentId);
        if (sourceParent) {
          const firstChildId = ordered[0];
          const updatedSource = this.linkChildIntoParentNode(
            sourceParent,
            newParent,
            allTasksMap,
            { beforeTaskId: firstChildId },
            nextLinkIndex
          );
          setOwnTask3(
            next.tasks,
            sourceParentId,
            this.unlinkTasksFromParentNode(updatedSource, removeSet, allTasksMap, nextLinkIndex)
          );
        }
      } else {
        let insertIndex = next.nowOrder.length;
        for (let i = 0; i < next.nowOrder.length; i++) {
          if (removeSet.has(next.nowOrder[i])) {
            insertIndex = i;
            break;
          }
        }
        const filteredNow = next.nowOrder.filter((id) => !removeSet.has(id));
        const clampedIdx = Math.max(0, Math.min(insertIndex, filteredNow.length));
        filteredNow.splice(clampedIdx, 0, parentId);
        next.nowOrder = filteredNow;
      }
      this.commit(next);
      return { parentTaskId: parentId, groupedTaskIds: ordered, createdParent: true };
    }
    /**
     * Elevates one or more tasks out of `sourceParentId`'s sub-agenda to either an ancestor
     * sub-agenda (`target: 'parent'`) or the root Agenda (`target: 'root'`, either directly
     * after the parent task or straight to index 0 when `placement: 'top'`), in one atomic Undo commit.
     */
    elevateTasksFromSubAgenda(taskIds, sourceParentId, destination) {
      const sourceParent = getOwnTask4(this.current.tasks, sourceParentId);
      if (!sourceParent) {
        throw new Error(`Source parent task "${sourceParentId}" not found.`);
      }
      if (isExternalTask(sourceParent)) {
        throw new Error(
          `Read-only external note "${sourceParent.title}" cannot be modified as a Sub-Agenda.`
        );
      }
      const allTasksMap = toTaskMap(Object.values(this.current.tasks));
      const linkIndex = buildTaskLinkIndex(allTasksMap);
      const directSet = new Set(
        getDirectLinkedTaskIds(sourceParent, allTasksMap, { includeDone: true, linkIndex })
      );
      const ordered = this.orderBatchInSource(taskIds, sourceParentId, {
        taskMap: allTasksMap,
        linkIndex
      }).filter((id) => directSet.has(id));
      if (ordered.length === 0) {
        return { elevatedTaskIds: [], destination };
      }
      if (destination.target === "parent") {
        const targetParent = getOwnTask4(this.current.tasks, destination.targetParentId);
        if (!targetParent) {
          throw new Error(`Destination parent task "${destination.targetParentId}" not found.`);
        }
        if (isExternalTask(targetParent)) {
          throw new Error(
            `Read-only external note "${targetParent.title}" cannot be modified as a Sub-Agenda.`
          );
        }
        if (destination.targetParentId === sourceParentId) {
          return { elevatedTaskIds: [], destination };
        }
      }
      const next = cloneState(this.current);
      const removeSet = new Set(ordered);
      setOwnTask3(
        next.tasks,
        sourceParentId,
        this.unlinkTasksFromParentNode(sourceParent, removeSet, allTasksMap, linkIndex)
      );
      if (destination.target === "parent") {
        let updatedTarget = cloneTaskNode(getOwnTask4(next.tasks, destination.targetParentId));
        const existingTargetDirect = new Set(
          getDirectLinkedTaskIds(updatedTarget, allTasksMap, { includeDone: true, linkIndex })
        );
        let afterId = destination.afterTaskId ?? sourceParentId;
        for (const childId of ordered) {
          const child = getOwnTask4(next.tasks, childId);
          if (!child) {
            continue;
          }
          if (childId === destination.targetParentId) {
            continue;
          }
          if (!existingTargetDirect.has(childId)) {
            updatedTarget = this.linkChildIntoParentNode(
              updatedTarget,
              child,
              allTasksMap,
              afterId ? { afterTaskId: afterId } : {},
              linkIndex
            );
            existingTargetDirect.add(childId);
          }
          afterId = childId;
        }
        setOwnTask3(next.tasks, destination.targetParentId, updatedTarget);
      } else {
        const placement = destination.placement ?? "after-parent";
        next.triageQueue = next.triageQueue.filter((id) => !removeSet.has(id));
        next.laterOrder = next.laterOrder.filter((id) => !removeSet.has(id));
        if (placement === "top") {
          const remainingNow = next.nowOrder.filter((id) => !removeSet.has(id));
          next.nowOrder = [...ordered, ...remainingNow];
        } else if (placement === "end") {
          const existingNow = new Set(next.nowOrder);
          next.nowOrder = [...next.nowOrder, ...ordered.filter((id) => !existingNow.has(id))];
        } else {
          const existingNow = new Set(next.nowOrder);
          const toInsert = ordered.filter((id) => !existingNow.has(id));
          const anchorId = destination.anchorTaskId ?? sourceParentId;
          const anchorIdx = anchorId ? next.nowOrder.indexOf(anchorId) : -1;
          if (anchorIdx !== -1) {
            next.nowOrder.splice(anchorIdx + 1, 0, ...toInsert);
          } else {
            next.nowOrder.push(...toInsert);
          }
        }
      }
      if (areStatesEqual(this.current, next)) {
        return { elevatedTaskIds: [], destination };
      }
      this.commit(next);
      return { elevatedTaskIds: ordered, destination };
    }
    /**
     * Ungroups (unpacks) all direct subtasks of `parentTaskId` into the surrounding container
     * (`containerParentId` sub-agenda or root Agenda) directly after `parentTaskId` in one atomic
     * Undo commit, leaving `parentTaskId` itself intact.
     */
    ungroupParentTask(parentTaskId, containerParentId) {
      const parent = getOwnTask4(this.current.tasks, parentTaskId);
      if (!parent) {
        throw new Error(`Parent task "${parentTaskId}" not found.`);
      }
      if (isExternalTask(parent)) {
        throw new Error(
          `Read-only external note "${parent.title}" cannot be ungrouped.`
        );
      }
      const allTasksMap = toTaskMap(Object.values(this.current.tasks));
      const linkIndex = this.buildLinkIndexIfNeeded(parent, allTasksMap);
      const directIds = getDirectLinkedTaskIds(parent, allTasksMap, {
        includeDone: true,
        linkIndex
      });
      if (directIds.length === 0) {
        return { parentTaskId, ungroupedTaskIds: [] };
      }
      const destination = containerParentId ? { target: "parent", targetParentId: containerParentId, afterTaskId: parentTaskId } : { target: "root", placement: "after-parent", anchorTaskId: parentTaskId };
      const result = this.elevateTasksFromSubAgenda(directIds, parentTaskId, destination);
      return {
        parentTaskId,
        ungroupedTaskIds: result.elevatedTaskIds
      };
    }
    /**
     * Computes the current Agenda timeline from `nowOrder` using all tasks for graph rollup lookup.
     */
    getTimeline(currentTime) {
      const agendaTasks = [];
      for (const id of this.current.nowOrder) {
        const task = getOwnTask4(this.current.tasks, id);
        if (task) {
          agendaTasks.push(task);
        }
      }
      const allTasks = Object.values(this.current.tasks);
      return calculateTimeline(agendaTasks, currentTime, allTasks, this.timeOptions);
    }
  };

  // src/core/settings.ts
  var DEFAULT_KEYBINDINGS = {
    "phase.dump": ["1"],
    "phase.triage": ["2"],
    "phase.agenda": ["3"],
    "phase.next": ["Tab"],
    "phase.prev": ["Shift+Tab"],
    "drawer.later": ["L"],
    "overlay.help": ["?"],
    "history.undo": ["u"],
    "history.redo": ["Ctrl+r"],
    "workspace.reload": ["R"],
    "app.quit": ["q"],
    "task.quickAdd": ["a"],
    "view.search": ["/"],
    "view.searchNext": ["n"],
    "view.searchPrev": ["N"],
    "agenda.export": ["E"],
    "agenda.clearDone": ["X"],
    "agenda.toggleHideDone": ["H"],
    "agenda.toggleArrangeMode": ["M"],
    "agenda.toggleSelect": ["v"],
    "agenda.remove": ["D", "Delete"],
    "agenda.loadFile": ["f"],
    "triage.loadFile": ["F"],
    "nav.down": ["j", "ArrowDown"],
    "nav.up": ["k", "ArrowUp"],
    "nav.halfPageDown": ["Ctrl+d", "PageDown"],
    "nav.halfPageUp": ["Ctrl+u", "PageUp"],
    "nav.top": ["g", "Home"],
    "nav.bottom": ["G", "End"],
    "triage.now": ["l", "ArrowRight"],
    "triage.later": ["h", "ArrowLeft"],
    "triage.acceptAll": ["A"],
    "task.reorderDown": ["J", "Shift+ArrowDown"],
    "task.reorderUp": ["K", "Shift+ArrowUp"],
    "task.durationUp": ["+", "=", "]"],
    "task.durationDown": ["-", "["],
    "task.toggleStone": ["s"],
    "task.setStoneTime": ["S"],
    "task.rename": ["r"],
    "task.done": ["x", "Space"],
    "task.defer": ["d"],
    "task.promote": ["l", "ArrowRight", "Enter"],
    "task.openEdit": ["o", "Enter"],
    "task.openSubAgenda": ["O", ">"],
    "subAgenda.back": ["<", "Backspace"],
    "task.group": ["p"],
    "task.elevate": ["U"],
    "task.elevateToRoot": ["T"],
    "task.inspect": ["i"],
    "ghost.materialize": ["m", "Enter"]
  };
  var ALL_CONTROL_ACTION_IDS = Object.keys(
    DEFAULT_KEYBINDINGS
  );
  var DEFAULT_MOUSE_CONTROLS = {
    titleClickAction: "open-edit",
    titleDoubleClickAction: "open-sub-agenda",
    middleClickAction: "open-sub-agenda",
    timeClickAction: "set-stone-time",
    enableHoverActions: true
  };
  var LATER_SWIPE_ACTIONS = [
    "promote",
    "remove",
    "done",
    "open-sub-agenda",
    "menu",
    "quick-add",
    "none"
  ];
  var LATER_LONG_PRESS_ACTIONS = [
    "menu",
    "promote",
    "remove",
    "done",
    "rename",
    "open-sub-agenda",
    "quick-add",
    "none"
  ];
  var MIN_SWIPE_THRESHOLD_PX_SETTING = 24;
  var MAX_SWIPE_THRESHOLD_PX_SETTING = 300;
  var MIN_TOUCH_EDGE_GUARD_PX = 0;
  var MAX_TOUCH_EDGE_GUARD_PX = 100;
  var MIN_DRAG_START_SLOP_PX = 2;
  var MAX_DRAG_START_SLOP_PX = 32;
  var DEFAULT_MOBILE_GESTURES = {
    swipeThresholdPx: 72,
    swipeRightAction: "now",
    swipeLeftAction: "later",
    touchEdgeGuardPx: 24,
    dragStartSlopPx: 6,
    twoTapTitleOpen: true,
    tapTitleAction: "open-edit",
    agendaSwipeRightAction: "done",
    agendaSwipeLeftAction: "remove",
    agendaLongPressAction: "menu",
    laterSwipeLeftAction: "promote",
    laterSwipeRightAction: "remove",
    laterLongPressAction: "menu"
  };
  var KEY_ALIASES = {
    esc: "Escape",
    escape: "Escape",
    enter: "Enter",
    return: "Enter",
    tab: "Tab",
    space: "Space",
    " ": "Space",
    bs: "Backspace",
    backspace: "Backspace",
    del: "Delete",
    delete: "Delete",
    up: "ArrowUp",
    arrowup: "ArrowUp",
    down: "ArrowDown",
    arrowdown: "ArrowDown",
    left: "ArrowLeft",
    arrowleft: "ArrowLeft",
    right: "ArrowRight",
    arrowright: "ArrowRight",
    pgup: "PageUp",
    pageup: "PageUp",
    pgdn: "PageDown",
    pagedown: "PageDown",
    home: "Home",
    end: "End"
  };
  function canonicalizeKeyToken(token) {
    if (token === " ") {
      return "Space";
    }
    const trimmed = token.trim();
    if (trimmed.length === 1) {
      return trimmed;
    }
    const lower = trimmed.toLowerCase();
    const alias = Object.prototype.hasOwnProperty.call(KEY_ALIASES, lower) ? KEY_ALIASES[lower] : void 0;
    return alias ?? trimmed;
  }
  function parseKeySpec(spec) {
    const raw = spec === " " ? "Space" : spec.trim();
    if (raw.length === 0) {
      return null;
    }
    if (raw === "+") {
      return { key: "+", ctrl: false, alt: false, meta: false, shift: false };
    }
    let ctrl = false;
    let alt = false;
    let meta = false;
    let shift = false;
    const endsWithDoublePlus = raw.endsWith("++");
    const parts = endsWithDoublePlus ? [...raw.slice(0, -2).split("+"), "+"] : raw.split("+");
    const keyPart = parts.pop();
    if (keyPart === void 0 || keyPart.length === 0) {
      return null;
    }
    for (const mod of parts) {
      const lower = mod.trim().toLowerCase();
      if (lower === "ctrl" || lower === "control" || lower === "^") {
        ctrl = true;
      } else if (lower === "alt" || lower === "opt" || lower === "option") {
        alt = true;
      } else if (lower === "meta" || lower === "cmd" || lower === "command" || lower === "super") {
        meta = true;
      } else if (lower === "shift" || lower === "s") {
        shift = true;
      }
    }
    const key = canonicalizeKeyToken(keyPart);
    return { key, ctrl, alt, meta, shift };
  }
  function normalizeKeySpec(spec) {
    const parsed = parseKeySpec(spec);
    if (!parsed) {
      return null;
    }
    const mods = [];
    if (parsed.ctrl) mods.push("Ctrl");
    if (parsed.alt) mods.push("Alt");
    if (parsed.meta) mods.push("Meta");
    if (parsed.shift) mods.push("Shift");
    return [...mods, parsed.key].join("+");
  }
  function isNamedNonPrintableKey(key) {
    return key.length > 1;
  }
  function matchesKeySpec(input, spec) {
    const parsed = parseKeySpec(spec);
    if (!parsed) {
      return false;
    }
    const inputKey = canonicalizeKeyToken(input.key);
    const inputCtrl = Boolean(input.ctrl);
    const inputAlt = Boolean(input.alt);
    const inputMeta = Boolean(input.meta);
    const inputShift = Boolean(input.shift);
    if (parsed.ctrl !== inputCtrl || parsed.alt !== inputAlt || parsed.meta !== inputMeta) {
      return false;
    }
    if (isNamedNonPrintableKey(parsed.key)) {
      return parsed.key === inputKey && parsed.shift === inputShift;
    }
    if (parsed.ctrl || parsed.alt || parsed.meta) {
      return parsed.key.toLowerCase() === inputKey.toLowerCase() && parsed.shift === inputShift;
    }
    if (parsed.shift) {
      return parsed.key.toLowerCase() === inputKey.toLowerCase() && inputShift;
    }
    return parsed.key === inputKey;
  }
  function matchesControlAction(input, keybindings, action) {
    const specs = keybindings[action];
    if (!specs || specs.length === 0) {
      return false;
    }
    for (const spec of specs) {
      if (matchesKeySpec(input, spec)) {
        return true;
      }
    }
    return false;
  }
  function formatKeySpecCompact(spec) {
    return spec.replace(/^Ctrl\+/i, "^").replace(/^Shift\+Tab$/i, "S-Tab").replace(/ArrowRight/g, "\u2192").replace(/ArrowLeft/g, "\u2190").replace(/ArrowUp/g, "\u2191").replace(/ArrowDown/g, "\u2193").replace(/Backspace/g, "BS");
  }
  function formatActionKeyLabel(keybindings, action, maxSpecs = 1, separator = "/") {
    const specs = keybindings[action] ?? DEFAULT_KEYBINDINGS[action];
    return specs.slice(0, maxSpecs).map(formatKeySpecCompact).join(separator);
  }
  function parseKeybindingListInput(raw) {
    const result = [];
    const seen = /* @__PURE__ */ new Set();
    for (const part of raw.split(",")) {
      const normalized = normalizeKeySpec(part);
      if (normalized && !seen.has(normalized)) {
        seen.add(normalized);
        result.push(normalized);
      }
    }
    return result;
  }
  function mergeKeybindings(overrides) {
    const merged = { ...DEFAULT_KEYBINDINGS };
    if (typeof overrides !== "object" || overrides === null) {
      return merged;
    }
    const record = overrides;
    for (const action of ALL_CONTROL_ACTION_IDS) {
      const raw = record[action];
      if (Array.isArray(raw)) {
        const cleaned = [];
        const seen = /* @__PURE__ */ new Set();
        for (const entry of raw) {
          if (typeof entry === "string") {
            const normalized = normalizeKeySpec(entry);
            if (normalized && !seen.has(normalized)) {
              seen.add(normalized);
              cleaned.push(normalized);
            }
          }
        }
        if (cleaned.length > 0) {
          merged[action] = cleaned;
        }
      } else if (typeof raw === "string") {
        const cleaned = parseKeybindingListInput(raw);
        if (cleaned.length > 0) {
          merged[action] = cleaned;
        }
      }
    }
    return merged;
  }
  function clampInt(value, min, max, fallback) {
    const num = typeof value === "number" ? value : Number.NaN;
    if (!Number.isFinite(num)) {
      return fallback;
    }
    return Math.max(min, Math.min(max, Math.round(num)));
  }
  function isOneOf(value, allowed) {
    return typeof value === "string" && allowed.includes(value);
  }
  function sanitizeMouseControls(raw, defaults = DEFAULT_MOUSE_CONTROLS) {
    if (typeof raw !== "object" || raw === null) {
      return { ...defaults };
    }
    const r = raw;
    return {
      titleClickAction: isOneOf(r.titleClickAction, ["open-edit", "open-sub-agenda", "select-only"]) ? r.titleClickAction : defaults.titleClickAction,
      titleDoubleClickAction: isOneOf(r.titleDoubleClickAction, [
        "open-edit",
        "open-sub-agenda",
        "rename",
        "none"
      ]) ? r.titleDoubleClickAction : defaults.titleDoubleClickAction,
      middleClickAction: isOneOf(r.middleClickAction, [
        "open-sub-agenda",
        "open-edit",
        "done",
        "none"
      ]) ? r.middleClickAction : defaults.middleClickAction,
      timeClickAction: isOneOf(r.timeClickAction, ["set-stone-time", "toggle-stone", "none"]) ? r.timeClickAction : defaults.timeClickAction,
      enableHoverActions: typeof r.enableHoverActions === "boolean" ? r.enableHoverActions : defaults.enableHoverActions
    };
  }
  function sanitizeMobileGestures(raw, defaults = DEFAULT_MOBILE_GESTURES, legacySwipeThresholdPx) {
    const r = typeof raw === "object" && raw !== null ? raw : {};
    const rawThreshold = typeof r.swipeThresholdPx === "number" ? r.swipeThresholdPx : legacySwipeThresholdPx;
    return {
      swipeThresholdPx: clampInt(
        rawThreshold,
        MIN_SWIPE_THRESHOLD_PX_SETTING,
        MAX_SWIPE_THRESHOLD_PX_SETTING,
        defaults.swipeThresholdPx
      ),
      swipeRightAction: isOneOf(r.swipeRightAction, ["now", "later", "done", "none"]) ? r.swipeRightAction : defaults.swipeRightAction,
      swipeLeftAction: isOneOf(r.swipeLeftAction, ["later", "now", "done", "none"]) ? r.swipeLeftAction : defaults.swipeLeftAction,
      touchEdgeGuardPx: clampInt(
        r.touchEdgeGuardPx,
        MIN_TOUCH_EDGE_GUARD_PX,
        MAX_TOUCH_EDGE_GUARD_PX,
        defaults.touchEdgeGuardPx
      ),
      dragStartSlopPx: clampInt(
        r.dragStartSlopPx,
        MIN_DRAG_START_SLOP_PX,
        MAX_DRAG_START_SLOP_PX,
        defaults.dragStartSlopPx
      ),
      twoTapTitleOpen: typeof r.twoTapTitleOpen === "boolean" ? r.twoTapTitleOpen : defaults.twoTapTitleOpen,
      tapTitleAction: isOneOf(r.tapTitleAction, ["open-edit", "open-sub-agenda"]) ? r.tapTitleAction : defaults.tapTitleAction,
      agendaSwipeRightAction: isOneOf(r.agendaSwipeRightAction, [
        "done",
        "remove",
        "defer",
        "toggle-stone",
        "open-sub-agenda",
        "group",
        "elevate",
        "menu",
        "quick-add",
        "none"
      ]) ? r.agendaSwipeRightAction : defaults.agendaSwipeRightAction,
      agendaSwipeLeftAction: isOneOf(r.agendaSwipeLeftAction, [
        "done",
        "remove",
        "defer",
        "toggle-stone",
        "open-sub-agenda",
        "group",
        "elevate",
        "menu",
        "quick-add",
        "none"
      ]) ? r.agendaSwipeLeftAction : defaults.agendaSwipeLeftAction,
      agendaLongPressAction: isOneOf(r.agendaLongPressAction, [
        "menu",
        "done",
        "toggle-stone",
        "rename",
        "open-sub-agenda",
        "group",
        "elevate",
        "quick-add",
        "none"
      ]) ? r.agendaLongPressAction : defaults.agendaLongPressAction,
      laterSwipeLeftAction: isOneOf(r.laterSwipeLeftAction, LATER_SWIPE_ACTIONS) ? r.laterSwipeLeftAction : defaults.laterSwipeLeftAction,
      laterSwipeRightAction: isOneOf(r.laterSwipeRightAction, LATER_SWIPE_ACTIONS) ? r.laterSwipeRightAction : defaults.laterSwipeRightAction,
      laterLongPressAction: isOneOf(r.laterLongPressAction, LATER_LONG_PRESS_ACTIONS) ? r.laterLongPressAction : defaults.laterLongPressAction
    };
  }

  // src/adapters/persistent-engine.ts
  var MAX_SAFE_TIMER_MS = 2147483647;
  function sanitizeTimerMs(value, fallback) {
    if (value === void 0 || !Number.isFinite(value)) {
      return fallback;
    }
    return Math.min(MAX_SAFE_TIMER_MS, Math.max(0, Math.floor(value)));
  }
  function getOwnTask5(tasks, id) {
    return Object.prototype.hasOwnProperty.call(tasks, id) ? tasks[id] : void 0;
  }
  function areStringArraysEqual2(a, b) {
    return a.length === b.length && a.every((item, idx) => item === b[idx]);
  }
  function areExternalTaskListsEqual(a, b) {
    const listA = a ?? [];
    const listB = b ?? [];
    if (listA.length !== listB.length) {
      return false;
    }
    const byId = /* @__PURE__ */ new Map();
    for (const item of listA) {
      byId.set(item.id, item);
    }
    for (const item of listB) {
      const prev = byId.get(item.id);
      if (!prev || prev.externalPath !== item.externalPath || prev.title !== item.title || prev.status !== item.status || prev.anchored !== item.anchored || prev.due !== item.due || prev.completedAt !== item.completedAt || prev.duration !== item.duration) {
        return false;
      }
    }
    return true;
  }
  function areEngineStatesEqual(a, b) {
    if (a.phase !== b.phase || !areStringArraysEqual2(a.triageQueue, b.triageQueue) || !areStringArraysEqual2(a.nowOrder, b.nowOrder) || !areStringArraysEqual2(a.laterOrder, b.laterOrder)) {
      return false;
    }
    const aIds = Object.keys(a.tasks);
    const bIds = Object.keys(b.tasks);
    if (aIds.length !== bIds.length) {
      return false;
    }
    return diffModifiedTasks(a, b).length === 0 && diffRemovedTaskIds(a, b).length === 0;
  }
  var PersistentEngine = class _PersistentEngine {
    constructor(machine, repository, options = {}, hasPersistedMeta = false) {
      this.repository = repository;
      this._machine = machine;
      this.machineOptions = options;
      this.hasPersistedMeta = hasPersistedMeta;
      this.metaDebounceMs = sanitizeTimerMs(options.metaDebounceMs, 0);
      this.metaMaxWaitMs = sanitizeTimerMs(
        options.metaMaxWaitMs,
        this.metaDebounceMs > 0 ? 1e3 : 0
      );
      this.recordAgendaHistory = options.recordAgendaHistory ?? false;
      this.nowFn = options.nowFn;
    }
    repository;
    writeQueue = Promise.resolve();
    reloadQueue = Promise.resolve();
    mutationGeneration = 0;
    hasPersistedMeta;
    _machine;
    machineOptions;
    metaDebounceMs;
    metaMaxWaitMs;
    metaDebounceTimer = null;
    metaMaxWaitTimer = null;
    pendingMetaToWrite = null;
    recordAgendaHistory;
    nowFn;
    historyCache = void 0;
    pendingHistoryEvents = [];
    /**
     * Tracks pre-existing user Markdown files adopted in-place during digestion so Undo
     * restores their pre-adoption content instead of unlinking the user's original note.
     */
    adoptedTaskOriginals = /* @__PURE__ */ new Map();
    /**
     * Configures or updates the clock provider used for default timestamps and `agenda-history.md` entries.
     */
    setNowFn(nowFn) {
      this.nowFn = nowFn;
    }
    resolveNowDate(explicit) {
      if (explicit instanceof Date && Number.isFinite(explicit.getTime())) {
        return explicit;
      }
      if (this.nowFn) {
        const candidate = this.nowFn();
        if (candidate instanceof Date && Number.isFinite(candidate.getTime())) {
          return candidate;
        }
      }
      return /* @__PURE__ */ new Date();
    }
    setRecordAgendaHistory(enabled) {
      if (this.recordAgendaHistory !== enabled) {
        this.recordAgendaHistory = enabled;
        this.historyCache = void 0;
        if (!enabled) {
          this.pendingHistoryEvents = [];
        }
      }
    }
    /**
     * Drops the cached `agenda-history.md` snapshot so the next history write reads fresh
     * disk/Vault content first (preventing stale-cache overwrites after external sync/edits).
     */
    invalidateHistoryCache() {
      this.historyCache = void 0;
    }
    get machine() {
      return this._machine;
    }
    static async open(repository, options = {}) {
      const [{ tasks, warnings }, meta] = await Promise.all([
        repository.loadTasks(),
        repository.loadWorkspaceMeta()
      ]);
      const machine = CoreStateMachine.fromStorage(tasks, meta, options);
      const engine = new _PersistentEngine(machine, repository, options, meta !== null);
      return { engine, warnings };
    }
    /**
     * Waits for any in-flight persistence writes to finish, then reloads all Markdown files
     * and workspace metadata from storage, reconciling external edits cleanly while preserving
     * and rebasing local Undo/Redo history.
     */
    async reload() {
      const executeReload = async () => {
        while (true) {
          await this.flush();
          this.historyCache = void 0;
          const gen = this.mutationGeneration;
          const prevState = this._machine.state;
          const [{ tasks, warnings }, meta] = await Promise.all([
            this.repository.loadTasks(),
            this.repository.loadWorkspaceMeta()
          ]);
          if (this.mutationGeneration !== gen) {
            continue;
          }
          this.hasPersistedMeta = meta !== null;
          const reconciled = reconcileEngineState(tasks, meta);
          const changed = !areEngineStatesEqual(prevState, reconciled);
          if (changed) {
            this._machine.syncExternalState(reconciled);
            this.mutationGeneration++;
          }
          return { state: this._machine.state, warnings, changed };
        }
      };
      const nextReload = this.reloadQueue.then(executeReload, executeReload);
      this.reloadQueue = nextReload.catch(() => {
      });
      return nextReload;
    }
    get state() {
      return this.machine.state;
    }
    get defaultDurationMinutes() {
      return this.machine.defaultDurationMinutes;
    }
    setDefaultDurationMinutes(minutes) {
      this.machine.setDefaultDurationMinutes(minutes);
    }
    get timeZone() {
      return this.machine.timeZone;
    }
    get locale() {
      return this.machine.locale;
    }
    get timeOptions() {
      return this.machine.timeOptions;
    }
    setTimeZone(timeZone) {
      this.machine.setTimeZone(timeZone);
    }
    setLocale(locale) {
      this.machine.setLocale(locale);
    }
    get canUndo() {
      return this.machine.canUndo;
    }
    get canRedo() {
      return this.machine.canRedo;
    }
    getTimeline(currentTime) {
      return this.machine.getTimeline(currentTime);
    }
    getSubAgendaTimeline(parentTaskId, currentTime) {
      return this.machine.getSubAgendaTimeline(parentTaskId, currentTime);
    }
    async persistDiff(prev, next) {
      if (prev === next) {
        return;
      }
      const modified = diffModifiedTasks(prev, next);
      const removedIds = diffRemovedTaskIds(prev, next);
      const managedModified = modified.filter((node) => !isExternalTask(node));
      const managedRemovedIds = removedIds.filter((id) => {
        const prevTask = getOwnTask5(prev.tasks, id);
        return !prevTask || !isExternalTask(prevTask);
      });
      const externalChanged = managedModified.length !== modified.length || managedRemovedIds.length !== removedIds.length;
      const externalSubAgendaLinksChanged = (() => {
        if (externalChanged) {
          return false;
        }
        const linksMutated = managedRemovedIds.some((id) => (getOwnTask5(prev.tasks, id)?.links.length ?? 0) > 0) || managedModified.some((node) => {
          const prevNode = getOwnTask5(prev.tasks, node.id);
          return !prevNode ? node.links.length > 0 : !areStringArraysEqual2(prevNode.links, node.links);
        });
        if (!linksMutated) {
          return false;
        }
        const hasAnyExternal = Object.values(next.tasks).some(isExternalTask) || Object.values(prev.tasks).some(isExternalTask);
        if (!hasAnyExternal) {
          return false;
        }
        return !areExternalTaskListsEqual(
          extractWorkspaceMeta(prev).externalTasks,
          extractWorkspaceMeta(next).externalTasks
        );
      })();
      const metaChanged = !this.hasPersistedMeta || externalChanged || externalSubAgendaLinksChanged || prev.phase !== next.phase || !areStringArraysEqual2(prev.triageQueue, next.triageQueue) || !areStringArraysEqual2(prev.nowOrder, next.nowOrder) || !areStringArraysEqual2(prev.laterOrder, next.laterOrder);
      const hasPendingMeta = this.pendingMetaToWrite !== null;
      const meta = metaChanged || hasPendingMeta ? this.machine.getWorkspaceMeta() : null;
      if (meta !== null && managedModified.length === 0 && managedRemovedIds.length === 0 && this.hasPersistedMeta && this.metaDebounceMs > 0) {
        this.pendingMetaToWrite = meta;
        this.scheduleDebouncedMetaWrite();
        return;
      }
      if (meta !== null) {
        this.cancelDebouncedMetaTimers();
        this.pendingMetaToWrite = null;
      }
      const ensureAdoptedPathBinding = (taskId) => {
        const adopted = this.adoptedTaskOriginals.get(taskId);
        if (!adopted) {
          return;
        }
        const repoWithBind = this.repository;
        repoWithBind.bindTaskFilePath?.(taskId, adopted.path);
      };
      const removeOrRestoreTask = (removedId) => {
        const adopted = this.adoptedTaskOriginals.get(removedId);
        if (adopted) {
          const repoWithWrite = this.repository;
          if (adopted.originalContent !== void 0 && repoWithWrite.writeMarkdownFile) {
            return repoWithWrite.writeMarkdownFile(adopted.path, adopted.originalContent, { exactPath: true }).then(() => {
            });
          }
          return null;
        }
        if (this.repository.deleteTask) {
          return this.repository.deleteTask(removedId);
        }
        return null;
      };
      const task = async () => {
        for (const node of managedModified) {
          ensureAdoptedPathBinding(node.id);
        }
        if (managedModified.length === 1 && managedRemovedIds.length === 0 && meta === null) {
          await this.repository.saveTask(managedModified[0]);
          await this.flushPendingHistory();
          return;
        }
        if (!this.hasPersistedMeta && managedModified.length > 0) {
          await this.repository.saveTask(managedModified[0]);
          const remainingWrites = [];
          for (let i = 1; i < managedModified.length; i++) {
            remainingWrites.push(this.repository.saveTask(managedModified[i]));
          }
          for (const removedId of managedRemovedIds) {
            const op = removeOrRestoreTask(removedId);
            if (op) {
              remainingWrites.push(op);
            }
          }
          if (meta !== null) {
            remainingWrites.push(
              this.repository.saveWorkspaceMeta(meta).then(() => {
                this.hasPersistedMeta = true;
              })
            );
          }
          if (remainingWrites.length > 0) {
            await Promise.all(remainingWrites);
          }
          await this.flushPendingHistory();
          return;
        }
        const writes = [];
        for (const node of managedModified) {
          writes.push(this.repository.saveTask(node));
        }
        for (const removedId of managedRemovedIds) {
          const op = removeOrRestoreTask(removedId);
          if (op) {
            writes.push(op);
          }
        }
        if (meta !== null) {
          writes.push(
            this.repository.saveWorkspaceMeta(meta).then(() => {
              this.hasPersistedMeta = true;
            })
          );
        }
        if (writes.length > 0) {
          await Promise.all(writes);
        }
        await this.flushPendingHistory();
      };
      const nextQueued = this.writeQueue.then(task, task);
      this.writeQueue = nextQueued.catch(() => {
      });
      await nextQueued;
    }
    scheduleDebouncedMetaWrite() {
      if (this.metaDebounceTimer !== null) {
        clearTimeout(this.metaDebounceTimer);
      }
      this.metaDebounceTimer = setTimeout(() => {
        this.metaDebounceTimer = null;
        void this.flushPendingDebouncedMeta()?.catch(() => {
        });
      }, this.metaDebounceMs);
      if (this.metaMaxWaitTimer === null && this.metaMaxWaitMs > 0) {
        this.metaMaxWaitTimer = setTimeout(() => {
          this.metaMaxWaitTimer = null;
          void this.flushPendingDebouncedMeta()?.catch(() => {
          });
        }, this.metaMaxWaitMs);
      }
    }
    cancelDebouncedMetaTimers() {
      if (this.metaDebounceTimer !== null) {
        clearTimeout(this.metaDebounceTimer);
        this.metaDebounceTimer = null;
      }
      if (this.metaMaxWaitTimer !== null) {
        clearTimeout(this.metaMaxWaitTimer);
        this.metaMaxWaitTimer = null;
      }
    }
    flushPendingDebouncedMeta() {
      this.cancelDebouncedMetaTimers();
      const meta = this.pendingMetaToWrite;
      if (meta === null) {
        return null;
      }
      this.pendingMetaToWrite = null;
      const writeTask = async () => {
        try {
          await this.repository.saveWorkspaceMeta(meta);
          this.hasPersistedMeta = true;
          await this.flushPendingHistory();
        } catch (err) {
          if (this.pendingMetaToWrite === null) {
            this.pendingMetaToWrite = meta;
          }
          throw err;
        }
      };
      const nextQueued = this.writeQueue.then(writeTask, writeTask);
      this.writeQueue = nextQueued.catch(() => {
      });
      return nextQueued;
    }
    async flushPendingHistory() {
      if (!this.recordAgendaHistory || !this.repository.saveAgendaHistory) {
        this.pendingHistoryEvents = [];
        return;
      }
      if (this.pendingHistoryEvents.length === 0) {
        return;
      }
      const events = this.pendingHistoryEvents;
      this.pendingHistoryEvents = [];
      try {
        if (this.historyCache === void 0) {
          this.historyCache = await this.repository.loadAgendaHistory?.() ?? null;
        }
        const updated = appendAgendaHistoryEntries(this.historyCache, events, this.timeOptions);
        await this.repository.saveAgendaHistory(updated);
        this.historyCache = updated;
      } catch {
        this.historyCache = void 0;
      }
    }
    /**
     * Waits for all queued persistence operations and any pending debounced
     * workspace metadata writes to settle on disk/Vault.
     */
    async flush() {
      const metaWrite = this.flushPendingDebouncedMeta();
      if (metaWrite) {
        await metaWrite;
      }
      if (this.pendingHistoryEvents.length > 0) {
        const nextQueued = this.writeQueue.then(
          () => this.flushPendingHistory(),
          () => this.flushPendingHistory()
        );
        this.writeQueue = nextQueued.catch(() => {
        });
        await nextQueued;
      }
      await this.writeQueue;
    }
    async run(mutate, onMutated, historyTimestamp) {
      const resolvedTimestamp = this.resolveNowDate(historyTimestamp);
      const prev = this.machine.state;
      const result = mutate();
      const next = this.machine.state;
      if (prev !== next) {
        this.mutationGeneration++;
        if (this.recordAgendaHistory && this.repository.saveAgendaHistory) {
          const events = deriveAgendaHistoryEvents(prev, next, resolvedTimestamp);
          if (events.length > 0) {
            this.pendingHistoryEvents.push(...events);
          }
        }
      }
      const persistPromise = this.persistDiff(prev, next);
      onMutated?.(result);
      await persistPromise;
      return result;
    }
    async captureThought(rawTitle, timestamp, onMutated) {
      const ts = this.resolveNowDate(timestamp);
      return this.run(() => this.machine.captureThought(rawTitle, ts), onMutated, ts);
    }
    async insertThought(rawTitle, placement, timestamp, onMutated) {
      const ts = this.resolveNowDate(timestamp);
      return this.run(
        () => this.machine.insertThought(rawTitle, placement, ts),
        onMutated,
        ts
      );
    }
    async appendThought(rawTitle, timestamp, placement = { target: "triage-next" }, onMutated) {
      const ts = this.resolveNowDate(timestamp);
      return this.run(
        () => this.machine.appendThought(rawTitle, ts, placement),
        onMutated,
        ts
      );
    }
    async readdExistingTask(taskId, placement = { target: "triage-next" }, options, onMutated) {
      return this.run(() => this.machine.readdExistingTask(taskId, placement, options), onMutated);
    }
    async addExternalNote(externalPath, options, onMutated) {
      return this.run(() => this.machine.addExternalNote(externalPath, options), onMutated);
    }
    async addExternalSubtaskToParent(parentTaskId, externalPath, options, onMutated) {
      return this.run(
        () => this.machine.addExternalSubtaskToParent(parentTaskId, externalPath, options),
        onMutated
      );
    }
    async addExistingSubtaskToParent(parentTaskId, childTaskId, options, onMutated) {
      return this.run(
        () => this.machine.addExistingSubtaskToParent(parentTaskId, childTaskId, options),
        onMutated
      );
    }
    async finishDump(onMutated) {
      return this.run(() => this.machine.finishDump(), onMutated);
    }
    async setPhase(phase, onMutated) {
      return this.run(() => this.machine.setPhase(phase), onMutated);
    }
    async triageNext(decision, onMutated) {
      return this.run(() => this.machine.triageNext(decision), onMutated);
    }
    async acceptAllTriage(onMutated) {
      return this.run(() => this.machine.acceptAllTriage(), onMutated);
    }
    async reorderNow(taskId, toIndex, onMutated) {
      return this.run(() => this.machine.reorderNow(taskId, toIndex), onMutated);
    }
    async deferNowToLater(taskId, onMutated) {
      return this.run(() => this.machine.deferNowToLater(taskId), onMutated);
    }
    async promoteLaterToNow(taskId, onMutated) {
      return this.run(() => this.machine.promoteLaterToNow(taskId), onMutated);
    }
    async stepTaskDuration(taskId, direction, onMutated) {
      return this.run(() => this.machine.stepTaskDuration(taskId, direction), onMutated);
    }
    async setAnchored(taskId, anchored, due, onMutated) {
      return this.run(() => this.machine.setAnchored(taskId, anchored, due), onMutated);
    }
    async anchorAtCurrentPosition(taskId, currentTime, onMutated) {
      return this.run(
        () => this.machine.anchorAtCurrentPosition(taskId, currentTime),
        onMutated,
        currentTime
      );
    }
    async anchorAtSubAgendaPosition(parentTaskId, taskId, currentTime, onMutated) {
      return this.run(
        () => this.machine.anchorAtSubAgendaPosition(parentTaskId, taskId, currentTime),
        onMutated,
        currentTime
      );
    }
    async addSubtaskToParent(parentTaskId, rawTitle, options = {}, timestamp, onMutated) {
      const ts = this.resolveNowDate(timestamp);
      return this.run(
        () => this.machine.addSubtaskToParent(parentTaskId, rawTitle, options, ts),
        onMutated,
        ts
      );
    }
    async materializeGhostInSubAgenda(parentTaskId, ghost, rawTitle, timestamp, onMutated) {
      const ts = this.resolveNowDate(timestamp);
      return this.run(
        () => this.machine.materializeGhostInSubAgenda(parentTaskId, ghost, rawTitle, ts),
        onMutated,
        ts
      );
    }
    async reorderSubtaskInParent(parentTaskId, taskId, delta, onMutated) {
      return this.run(
        () => this.machine.reorderSubtaskInParent(parentTaskId, taskId, delta),
        onMutated
      );
    }
    async groupTasksIntoParent(childTaskIds, targetParentId, options, onMutated) {
      return this.run(
        () => this.machine.groupTasksIntoParent(childTaskIds, targetParentId, options),
        onMutated
      );
    }
    async groupTasksIntoNewParent(childTaskIds, rawParentTitle, options, onMutated) {
      const ts = this.resolveNowDate(options?.timestamp);
      return this.run(
        () => this.machine.groupTasksIntoNewParent(childTaskIds, rawParentTitle, {
          ...options,
          timestamp: ts
        }),
        onMutated,
        ts
      );
    }
    async elevateTasksFromSubAgenda(taskIds, sourceParentId, destination, onMutated) {
      return this.run(
        () => this.machine.elevateTasksFromSubAgenda(taskIds, sourceParentId, destination),
        onMutated
      );
    }
    async ungroupParentTask(parentTaskId, containerParentId, onMutated) {
      return this.run(
        () => this.machine.ungroupParentTask(parentTaskId, containerParentId),
        onMutated
      );
    }
    exportSubAgendaMarkdown(parentTaskId, currentTime, options) {
      return this.machine.exportSubAgendaMarkdown(parentTaskId, currentTime, options);
    }
    async setStatus(taskId, status, onMutated, timestamp) {
      const ts = this.resolveNowDate(timestamp);
      return this.run(() => this.machine.setStatus(taskId, status, ts), onMutated, ts);
    }
    async clearDoneFromAgenda(parentTaskId, onMutated) {
      return this.run(() => this.machine.clearDoneFromAgenda(parentTaskId), onMutated);
    }
    async removeFromAgenda(taskId, parentTaskId, onMutated) {
      return this.run(() => this.machine.removeFromAgenda(taskId, parentTaskId), onMutated);
    }
    async removeFromLater(taskId, onMutated) {
      return this.run(() => this.machine.removeFromLater(taskId), onMutated);
    }
    async replaceAgenda(taskIds, onMutated) {
      return this.run(() => this.machine.replaceAgenda(taskIds), onMutated);
    }
    async createAgendaSnapshot(currentTime, taskIds, _options) {
      const resolvedTime = this.resolveNowDate(currentTime);
      const idsToSnapshot = taskIds ?? this.state.nowOrder;
      if (idsToSnapshot.length === 0) {
        return null;
      }
      const repoWithFiles = this.repository;
      const existingNames = repoWithFiles.listMarkdownFileNames ? await repoWithFiles.listMarkdownFileNames().catch(() => []) : [];
      const filename = buildAgendaSnapshotFilename(resolvedTime, existingNames, this.timeOptions);
      const markdown = this.exportAgendaMarkdown(resolvedTime, {
        taskIds: idsToSnapshot,
        includeDone: true
      });
      const repoWithWrite = this.repository;
      if (repoWithWrite.writeMarkdownFile) {
        return repoWithWrite.writeMarkdownFile(filename, markdown);
      }
      return filename;
    }
    async replaceAgendaWithSnapshot(taskIds, currentTime, onMutated, options) {
      const resolvedTime = this.resolveNowDate(currentTime);
      let snapshotPath = null;
      if (this.state.nowOrder.length > 0) {
        snapshotPath = await this.createAgendaSnapshot(resolvedTime, void 0, options).catch(
          () => null
        );
      }
      await this.run(() => this.machine.replaceAgenda(taskIds), onMutated, resolvedTime);
      return snapshotPath;
    }
    async updateTaskTitle(taskId, rawTitle, onMutated) {
      return this.run(() => this.machine.updateTaskTitle(taskId, rawTitle), onMutated);
    }
    async updateTaskBody(taskId, body, onMutated) {
      return this.run(() => this.machine.updateTaskBody(taskId, body), onMutated);
    }
    async materializeGhost(ghost, rawTitle, timestamp, onMutated) {
      const ts = this.resolveNowDate(timestamp);
      return this.run(
        () => this.machine.materializeGhost(ghost, rawTitle, ts),
        onMutated,
        ts
      );
    }
    bindAdoptedTaskPaths(adoptedTaskPaths, semiPreparedFiles) {
      if (!adoptedTaskPaths) {
        return;
      }
      const repoWithBind = this.repository;
      const findOriginalContent = (filePath) => {
        if (!semiPreparedFiles) {
          return void 0;
        }
        const entries = semiPreparedFiles instanceof Map ? semiPreparedFiles.values() : Object.values(semiPreparedFiles);
        for (const entry of entries) {
          if (entry.path === filePath) {
            return entry.content;
          }
        }
        return void 0;
      };
      for (const [taskId, filePath] of Object.entries(adoptedTaskPaths)) {
        if (!filePath) {
          continue;
        }
        if (!this.adoptedTaskOriginals.has(taskId)) {
          this.adoptedTaskOriginals.set(taskId, {
            path: filePath,
            originalContent: findOriginalContent(filePath)
          });
        }
        repoWithBind.bindTaskFilePath?.(taskId, filePath);
      }
    }
    getRepositoryTaskPath(taskId) {
      const repoWithPaths = this.repository;
      if (repoWithPaths.getTaskPath) {
        return repoWithPaths.getTaskPath(taskId);
      }
      if (repoWithPaths.getTaskFilePath) {
        return repoWithPaths.getTaskFilePath(taskId);
      }
      return toFilename(taskId);
    }
    async collectSemiPreparedFiles(markdown, sourcePath) {
      const repoWithRead = this.repository;
      if (!repoWithRead.readMarkdownFile) {
        return void 0;
      }
      const candidates = extractDigestCandidateTargets(markdown);
      if (candidates.length === 0) {
        return void 0;
      }
      const isSafeCandidateTarget = (raw) => {
        const trimmed = raw.trim();
        if (trimmed.length === 0 || trimmed.includes("\0") || trimmed === "~" || trimmed.startsWith("~/") || trimmed.startsWith("~\\") || trimmed.startsWith("/") || trimmed.startsWith("\\") || /^[a-zA-Z]:/.test(trimmed)) {
          return false;
        }
        const segments = trimmed.replace(/\\/g, "/").split("/");
        return !segments.some((seg) => seg === "..");
      };
      const taskMap = toTaskMap(Object.values(this.state.tasks));
      const linkIndex = buildTaskLinkIndex(taskMap);
      const map = /* @__PURE__ */ new Map();
      for (const rawTarget of candidates) {
        if (!isSafeCandidateTarget(rawTarget)) {
          continue;
        }
        if (resolveLinkedTask(rawTarget, taskMap, linkIndex)) {
          continue;
        }
        try {
          const readRes = await repoWithRead.readMarkdownFile(rawTarget, sourcePath);
          if (isWorkspaceMetaMarkdown(readRes.content) || isAgendaExportMarkdown(readRes.content) || isAgendaHistoryMarkdown(readRes.content) || isLinkListMarkdown(readRes.content)) {
            continue;
          }
          const path = readRes.vaultPath ?? readRes.resolvedPath;
          const isInTasksFolder = path && repoWithRead.isManagedMarkdownPath ? repoWithRead.isManagedMarkdownPath(path) : void 0;
          const externalPath = isInTasksFolder === false ? readRes.vaultPath !== void 0 ? normalizeExternalNotePath(readRes.vaultPath) : path && repoWithRead.toExternalNotePath ? repoWithRead.toExternalNotePath(path) : path : void 0;
          const entry = {
            content: readRes.content,
            path,
            ...externalPath ? { externalPath } : {},
            isInTasksFolder
          };
          map.set(rawTarget, entry);
          map.set(rawTarget.toLowerCase(), entry);
        } catch {
        }
      }
      return map.size > 0 ? map : void 0;
    }
    /**
     * Digests a parent task's Markdown file on-demand when opening it for Sub-Agenda view:
     * - Waits for any queued writes to settle before reading fresh external edits from disk/Vault
     * - Converts plain `- [ ] Title` / `- [x] Title` todos into real task `.md` files and `- [ ] [[id|Title]]` wikilinks
     * - Adopts existing semi-prepared `.md` files or creates new task `.md` files for uncreated subtask links
     * - Updates and persists `links: [...]` in the parent `.md` file's YAML frontmatter head.
     */
    async digestSubAgenda(parentTaskId, currentTime, onMutated) {
      const resolvedTime = this.resolveNowDate(currentTime);
      while (true) {
        await this.writeQueue;
        const gen = this.mutationGeneration;
        const existingParent = getOwnTask5(this.state.tasks, parentTaskId);
        if (!existingParent || isExternalTask(existingParent)) {
          return {
            parentTaskId,
            taskIds: [],
            createdTaskIds: [],
            adoptedTaskPaths: {},
            changed: false
          };
        }
        let freshMarkdown;
        const repoWithRead = this.repository;
        const taskPath = this.getRepositoryTaskPath(parentTaskId);
        if (repoWithRead.readMarkdownFile) {
          const unchangedOnDisk = repoWithRead.hasUnchangedCachedFiles ? await repoWithRead.hasUnchangedCachedFiles([taskPath]).catch(() => false) : false;
          if (!unchangedOnDisk) {
            try {
              const readRes = await repoWithRead.readMarkdownFile(taskPath);
              freshMarkdown = readRes.content;
            } catch {
              freshMarkdown = void 0;
            }
          }
        }
        const sourceMarkdown = freshMarkdown ?? serializeTaskMarkdown(existingParent);
        const semiPreparedFiles = await this.collectSemiPreparedFiles(sourceMarkdown, taskPath);
        if (this.mutationGeneration !== gen) {
          continue;
        }
        const prev = this.machine.state;
        const result = this.machine.digestSubAgenda(parentTaskId, {
          freshMarkdown,
          semiPreparedFiles,
          timestamp: resolvedTime
        });
        this.bindAdoptedTaskPaths(result.adoptedTaskPaths, semiPreparedFiles);
        const next = this.machine.state;
        if (prev !== next) {
          this.mutationGeneration++;
          if (!result.externalSyncOnly && this.recordAgendaHistory && this.repository.saveAgendaHistory) {
            const events = deriveAgendaHistoryEvents(prev, next, resolvedTime);
            if (events.length > 0) {
              this.pendingHistoryEvents.push(...events);
            }
          }
        }
        if (result.externalSyncOnly) {
          const syncedParent = getOwnTask5(this.state.tasks, parentTaskId);
          if (freshMarkdown !== void 0 && syncedParent) {
            repoWithRead.cacheParsedTask?.(taskPath, freshMarkdown, syncedParent);
          }
          onMutated?.(result);
          return result;
        }
        const persistPromise = this.persistDiff(prev, next);
        onMutated?.(result);
        await persistPromise;
        return result;
      }
    }
    async loadTaskIdsIntoPhase(taskIds, targetPhase, options, onMutated, currentTime) {
      const resolvedTime = this.resolveNowDate(currentTime);
      if (targetPhase === "agenda" && this.state.nowOrder.length > 0) {
        await this.createAgendaSnapshot(resolvedTime).catch(() => null);
      }
      return this.run(
        () => this.machine.loadTaskIdsIntoPhase(taskIds, targetPhase, options),
        onMutated,
        resolvedTime
      );
    }
    async loadFromLinkFile(markdown, targetPhase, options, onMutated, currentTime) {
      const resolvedTime = this.resolveNowDate(currentTime);
      if (isWorkspaceMetaMarkdown(markdown) || isAgendaHistoryMarkdown(markdown)) {
        const empty = this.machine.loadFromLinkFile(markdown, targetPhase, options);
        onMutated?.(empty);
        return empty;
      }
      await this.writeQueue;
      const semiPreparedFiles = options?.semiPreparedFiles ?? await this.collectSemiPreparedFiles(markdown, options?.sourcePath);
      const effectiveOptions = {
        ...options,
        semiPreparedFiles,
        timestamp: options?.timestamp ?? resolvedTime
      };
      if (targetPhase === "agenda" && options?.mode !== "append" && this.state.nowOrder.length > 0 && this.machine.previewLinkFile(markdown, targetPhase, effectiveOptions).taskIds.length > 0) {
        await this.createAgendaSnapshot(resolvedTime).catch(() => null);
      }
      const result = await this.run(
        () => {
          const r = this.machine.loadFromLinkFile(markdown, targetPhase, effectiveOptions);
          this.bindAdoptedTaskPaths(r.adoptedTaskPaths, effectiveOptions.semiPreparedFiles);
          return r;
        },
        onMutated,
        effectiveOptions.timestamp
      );
      const hasAppliedOrCreated = result.applied !== false || (result.createdTaskIds?.length ?? 0) > 0;
      if (hasAppliedOrCreated && options?.sourcePath && result.digestedContentChanged && result.digestedMarkdown) {
        const repoWithWrite = this.repository;
        if (repoWithWrite.writeMarkdownFile) {
          const normalizeComparablePath = (p) => {
            const resolved = repoWithWrite.resolveMarkdownPath ? repoWithWrite.resolveMarkdownPath(p) : p;
            return resolved.trim().replace(/\\/g, "/").replace(/^\.\//, "").replace(/^\/+/, "");
          };
          const cleanSource = normalizeComparablePath(options.sourcePath);
          const sourceBasenameLower = cleanSource.split("/").pop()?.toLowerCase() ?? "";
          const isReservedInternalFile = sourceBasenameLower === WORKSPACE_META_FILENAME || sourceBasenameLower === AGENDA_HISTORY_FILENAME;
          const isManagedTaskAlreadySaved = Object.keys(this.state.tasks).some(
            (id) => normalizeComparablePath(this.getRepositoryTaskPath(id)) === cleanSource
          );
          if (!isReservedInternalFile && !isManagedTaskAlreadySaved) {
            const writeSource = async () => {
              await repoWithWrite.writeMarkdownFile(options.sourcePath, result.digestedMarkdown, {
                exactPath: true
              }).catch(() => {
              });
            };
            const nextQueued = this.writeQueue.then(writeSource, writeSource);
            this.writeQueue = nextQueued.catch(() => {
            });
            await nextQueued;
          }
        }
      }
      return result;
    }
    exportAgendaMarkdown(currentTime, options) {
      return this.machine.exportAgendaMarkdown(currentTime, options);
    }
    async undo(onMutated) {
      return this.run(() => this.machine.undo(), onMutated);
    }
    async redo(onMutated) {
      return this.run(() => this.machine.redo(), onMutated);
    }
  };

  // src/obsidian/types.ts
  var OBSIDIAN_META_FILENAME = "stream-and-stones.md";
  var LEGACY_OBSIDIAN_META_FILENAME = ".stream-and-stones.json";
  var DEFAULT_OBSIDIAN_SETTINGS = {
    tasksFolder: "StreamAndStones",
    exportFolder: "",
    quickAddScope: "tasks-folder",
    quickAddFolders: [],
    quickAddExcludeFolders: [],
    tickIntervalMs: 5e3,
    swipeThresholdPx: DEFAULT_MOBILE_GESTURES.swipeThresholdPx,
    defaultDurationMinutes: DEFAULT_DURATION_MINUTES,
    recordAgendaHistory: false,
    locale: DEFAULT_LOCALE,
    timeZone: DEFAULT_TIME_ZONE,
    keybindings: DEFAULT_KEYBINDINGS,
    mouse: DEFAULT_MOUSE_CONTROLS,
    mobile: DEFAULT_MOBILE_GESTURES
  };

  // src/obsidian/vault-repository.ts
  function joinVaultPath(folder, filename) {
    const normalized = normalizeVaultFolder(folder);
    const cleanFile = filename.replace(/^\/+/, "");
    return normalized.length > 0 ? `${normalized}/${cleanFile}` : cleanFile;
  }
  function isDirectChildInFolder(filePath, folder) {
    const normalizedFolder = normalizeVaultFolder(folder);
    const cleanPath = filePath.replace(/^\/+/, "");
    if (normalizedFolder.length === 0) {
      return cleanPath.length > 0 && !cleanPath.includes("/");
    }
    const prefix = `${normalizedFolder}/`;
    if (!cleanPath.startsWith(prefix)) {
      return false;
    }
    const remainder = cleanPath.slice(prefix.length);
    return remainder.length > 0 && !remainder.includes("/");
  }
  function isTFile(file) {
    return file !== null && "extension" in file;
  }
  var READ_CONCURRENCY = 16;
  var SELF_DELETE_ECHO_WINDOW_MS = 2e3;
  var ObsidianVaultRepository = class {
    constructor(vault, tasksFolder) {
      this.vault = vault;
      this.tasksFolder = normalizeVaultFolder(tasksFolder);
    }
    vault;
    tasksFolder;
    idToPath = /* @__PURE__ */ new Map();
    activeWrites = /* @__PURE__ */ new Map();
    recentSelfDeletes = /* @__PURE__ */ new Map();
    parsedCache = /* @__PURE__ */ new Map();
    folderExistsVerified = false;
    legacyMetaCleaned = false;
    readFileFast(file) {
      return this.vault.cachedRead ? this.vault.cachedRead(file) : this.vault.read(file);
    }
    isReservedInternalPath(cleanPath) {
      const lower = cleanPath.replace(/^\/+/, "").toLowerCase();
      return lower === this.getMetaPath().toLowerCase() || lower === this.getHistoryPath().toLowerCase() || lower === this.getLegacyMetaPath().toLowerCase();
    }
    resolveSafeTaskPath(taskId) {
      const existingPath = this.idToPath.get(taskId);
      if (existingPath !== void 0 && !existingPath.includes("\0") && !existingPath.includes("\\") && this.isManagedMarkdownPath(existingPath) && !this.isReservedInternalPath(existingPath)) {
        return existingPath;
      }
      const trimmed = taskId.trim();
      if (trimmed.length === 0 || taskId !== trimmed || taskId === "." || taskId === ".." || taskId.includes("\0") || taskId.includes("/") || taskId.includes("\\")) {
        throw new Error(`Refusing unsafe task filename for task id "${taskId}".`);
      }
      const candidate = toFilename(taskId);
      const lowerCandidate = candidate.toLowerCase();
      const targetPath = joinVaultPath(this.tasksFolder, candidate);
      if (candidate.startsWith(".") || candidate.includes("/") || candidate.includes("\\") || candidate.includes("\0") || lowerCandidate === WORKSPACE_META_FILENAME || lowerCandidate === AGENDA_HISTORY_FILENAME || lowerCandidate === LEGACY_WORKSPACE_META_FILENAME || !this.isManagedMarkdownPath(targetPath) || this.isReservedInternalPath(targetPath)) {
        throw new Error(
          `Refusing unsafe or reserved task filename "${candidate}" for task id "${taskId}".`
        );
      }
      return targetPath;
    }
    getTaskPath(taskId) {
      return this.idToPath.get(taskId) ?? joinVaultPath(this.tasksFolder, toFilename(taskId));
    }
    /**
     * Associates `taskId` with an existing managed `.md` path inside `tasksFolder`
     * so an adopted semi-prepared Vault file is upgraded in-place rather than duplicated.
     */
    bindTaskFilePath(taskId, vaultPath) {
      const clean = vaultPath.trim().replace(/^\/+/, "");
      if (this.isManagedMarkdownPath(clean) && !this.isReservedInternalPath(clean)) {
        this.idToPath.set(taskId, clean);
      }
    }
    getMetaPath() {
      return joinVaultPath(this.tasksFolder, OBSIDIAN_META_FILENAME);
    }
    getHistoryPath() {
      return joinVaultPath(this.tasksFolder, AGENDA_HISTORY_FILENAME);
    }
    async listMarkdownFileNames() {
      return this.vault.getMarkdownFiles().filter((file) => this.isManagedMarkdownPath(file.path)).map(
        (file) => file.path.includes("/") ? file.path.slice(file.path.lastIndexOf("/") + 1) : file.path
      );
    }
    getLegacyMetaPath() {
      return joinVaultPath(this.tasksFolder, LEGACY_OBSIDIAN_META_FILENAME);
    }
    isManagedMarkdownPath(path) {
      if (!path || path.includes("\0") || path.includes("\\")) {
        return false;
      }
      const clean = path.replace(/^\/+/, "");
      if (!clean.toLowerCase().endsWith(".md")) {
        return false;
      }
      const filename = clean.includes("/") ? clean.slice(clean.lastIndexOf("/") + 1) : clean;
      if (filename.startsWith(".")) {
        return false;
      }
      return isDirectChildInFolder(clean, this.tasksFolder);
    }
    isSelfWrite(path) {
      return (this.activeWrites.get(path.replace(/^\/+/, "")) ?? 0) > 0;
    }
    /**
     * Returns true (and consumes the marker) if `path` was deleted by this repository
     * moments ago, allowing VaultSyncController to ignore delayed self-delete echoes
     * without missing genuine external deletions.
     */
    consumeRecentSelfDelete(path, nowMs = Date.now()) {
      if (!Number.isFinite(nowMs)) {
        return false;
      }
      const clean = path.replace(/^\/+/, "");
      const deletedAt = this.recentSelfDeletes.get(clean);
      if (deletedAt === void 0) {
        return false;
      }
      this.recentSelfDeletes.delete(clean);
      const elapsed = nowMs - deletedAt;
      return elapsed >= -1e3 && elapsed <= SELF_DELETE_ECHO_WINDOW_MS;
    }
    /**
     * Returns true iff every given vault path is currently cached in `parsedCache` AND
     * its current vault content is byte-for-byte identical to the cached copy.
     * Lets VaultSyncController skip expensive full-vault reloads on delayed self-write echoes.
     */
    async hasUnchangedCachedFiles(paths) {
      let checkedAny = false;
      const metaPathLower = this.getMetaPath().toLowerCase();
      const historyPathLower = this.getHistoryPath().toLowerCase();
      for (const rawPath of paths) {
        checkedAny = true;
        const clean = rawPath.replace(/^\/+/, "");
        const cached = this.parsedCache.get(clean);
        if (!cached) {
          return false;
        }
        const abstractFile = this.vault.getAbstractFileByPath(clean);
        const cleanLower = clean.toLowerCase();
        if (cleanLower === metaPathLower || cleanLower === historyPathLower) {
          if (isTFile(abstractFile) && abstractFile.stat && cached.mtime !== void 0 && cached.size !== void 0 && abstractFile.stat.mtime === cached.mtime && abstractFile.stat.size === cached.size) {
            continue;
          }
          try {
            const content = await this.vault.adapter.read(clean);
            if (content !== cached.raw) {
              return false;
            }
            if (isTFile(abstractFile) && abstractFile.stat) {
              this.parsedCache.set(clean, {
                raw: content,
                task: null,
                mtime: abstractFile.stat.mtime,
                size: abstractFile.stat.size
              });
            }
          } catch {
            return false;
          }
          continue;
        }
        if (!isTFile(abstractFile)) {
          return false;
        }
        if (abstractFile.stat && cached.mtime !== void 0 && cached.size !== void 0 && abstractFile.stat.mtime === cached.mtime && abstractFile.stat.size === cached.size) {
          continue;
        }
        try {
          const content = await this.readFileFast(abstractFile);
          if (content !== cached.raw) {
            return false;
          }
          if (abstractFile.stat) {
            this.parsedCache.set(clean, {
              raw: content,
              task: cached.task,
              mtime: abstractFile.stat.mtime,
              size: abstractFile.stat.size
            });
          }
        } catch {
          return false;
        }
      }
      return checkedAny;
    }
    async ensureFolderExists() {
      if (this.tasksFolder.length === 0) {
        return;
      }
      if (this.folderExistsVerified && this.vault.getAbstractFileByPath(this.tasksFolder)) {
        return;
      }
      const segments = this.tasksFolder.split("/").filter((s) => s.length > 0);
      let current = "";
      for (const segment of segments) {
        current = current.length > 0 ? `${current}/${segment}` : segment;
        const existing = this.vault.getAbstractFileByPath(current);
        if (!existing) {
          try {
            await this.vault.createFolder(current);
          } catch (err) {
            if (!this.vault.getAbstractFileByPath(current)) {
              throw err;
            }
          }
        }
      }
      this.folderExistsVerified = true;
    }
    cacheParsedTask(path, raw, task) {
      const clean = path.trim().replace(/^\/+/, "");
      if (!this.isManagedMarkdownPath(clean) || this.isReservedInternalPath(clean)) {
        return;
      }
      const existing = this.vault.getAbstractFileByPath(clean);
      const stat = isTFile(existing) ? existing.stat : void 0;
      this.parsedCache.set(clean, {
        raw,
        task: cloneTaskNode(task),
        mtime: stat?.mtime,
        size: stat?.size
      });
    }
    async withSelfWriteGuard(path, operation) {
      const clean = path.replace(/^\/+/, "");
      this.activeWrites.set(clean, (this.activeWrites.get(clean) ?? 0) + 1);
      try {
        return await operation();
      } finally {
        const nextCount = (this.activeWrites.get(clean) ?? 1) - 1;
        if (nextCount <= 0) {
          this.activeWrites.delete(clean);
        } else {
          this.activeWrites.set(clean, nextCount);
        }
      }
    }
    async loadTasks() {
      const tasks = [];
      const warnings = [];
      const nextIdToPath = /* @__PURE__ */ new Map();
      const nextIdToTaskIndex = /* @__PURE__ */ new Map();
      const metaPathLower = this.getMetaPath().toLowerCase();
      const historyPathLower = this.getHistoryPath().toLowerCase();
      const files = this.vault.getMarkdownFiles().map((file) => ({ file, cleanPath: file.path.replace(/^\/+/, "") })).filter(
        ({ cleanPath }) => this.isManagedMarkdownPath(cleanPath) && !this.isReservedInternalPath(cleanPath)
      ).sort((a, b) => a.cleanPath.localeCompare(b.cleanPath));
      const livePaths = /* @__PURE__ */ new Set();
      for (const { cleanPath } of files) {
        livePaths.add(cleanPath);
      }
      for (const cachedPath of this.parsedCache.keys()) {
        const lower = cachedPath.toLowerCase();
        if (lower !== metaPathLower && lower !== historyPathLower && !livePaths.has(cachedPath)) {
          this.parsedCache.delete(cachedPath);
        }
      }
      for (let offset = 0; offset < files.length; offset += READ_CONCURRENCY) {
        const batch = files.slice(offset, offset + READ_CONCURRENCY);
        const batchResults = await Promise.all(
          batch.map(async ({ file, cleanPath }) => {
            try {
              const cached = this.parsedCache.get(cleanPath);
              if (cached && file.stat && cached.mtime !== void 0 && cached.size !== void 0 && cached.mtime === file.stat.mtime && cached.size === file.stat.size) {
                return cached.task ? { task: cloneTaskNode(cached.task), path: cleanPath } : { path: cleanPath };
              }
              const content = await this.readFileFast(file);
              if (cached && cached.raw === content) {
                if (file.stat && (cached.mtime !== file.stat.mtime || cached.size !== file.stat.size)) {
                  this.parsedCache.set(cleanPath, {
                    raw: content,
                    task: cached.task,
                    mtime: file.stat.mtime,
                    size: file.stat.size
                  });
                }
                return cached.task ? { task: cloneTaskNode(cached.task), path: cleanPath } : { path: cleanPath };
              }
              if (isWorkspaceMetaMarkdown(content) || isAgendaExportMarkdown(content) || isAgendaHistoryMarkdown(content) || isLinkListMarkdown(content)) {
                this.parsedCache.set(cleanPath, {
                  raw: content,
                  task: null,
                  mtime: file.stat?.mtime,
                  size: file.stat?.size
                });
                return { path: cleanPath };
              }
              const task = parseTaskMarkdown(content);
              this.parsedCache.set(cleanPath, {
                raw: content,
                task: cloneTaskNode(task),
                mtime: file.stat?.mtime,
                size: file.stat?.size
              });
              return { task, path: cleanPath };
            } catch (err) {
              this.parsedCache.delete(cleanPath);
              const message = err instanceof Error ? err.message : String(err);
              return { warning: `Skipped "${cleanPath}": ${message}`, path: cleanPath };
            }
          })
        );
        for (const result of batchResults) {
          if (result.task) {
            const existingPath = nextIdToPath.get(result.task.id);
            if (existingPath !== void 0) {
              const canonicalPath = joinVaultPath(this.tasksFolder, toFilename(result.task.id));
              if (result.path === canonicalPath && existingPath !== canonicalPath) {
                const existingIdx = nextIdToTaskIndex.get(result.task.id);
                tasks[existingIdx] = result.task;
                nextIdToPath.set(result.task.id, result.path);
                warnings.push(
                  `Skipped "${existingPath}": duplicate task id "${result.task.id}" (preferring canonical "${result.path}").`
                );
              } else {
                warnings.push(
                  `Skipped "${result.path}": duplicate task id "${result.task.id}" (already loaded from "${existingPath}").`
                );
              }
              continue;
            }
            nextIdToPath.set(result.task.id, result.path);
            nextIdToTaskIndex.set(result.task.id, tasks.length);
            tasks.push(result.task);
          } else if (result.warning) {
            warnings.push(result.warning);
          }
        }
      }
      this.idToPath.clear();
      for (const [id, path] of nextIdToPath) {
        this.idToPath.set(id, path);
      }
      return { tasks, warnings };
    }
    async saveTask(task) {
      const targetPath = this.resolveSafeTaskPath(task.id);
      const markdown = serializeTaskMarkdown(task);
      await this.ensureFolderExists();
      await this.withSelfWriteGuard(targetPath, async () => {
        const existing = this.vault.getAbstractFileByPath(targetPath);
        if (isTFile(existing)) {
          await this.vault.modify(existing, markdown);
        } else {
          await this.vault.create(targetPath, markdown);
        }
      });
      this.idToPath.set(task.id, targetPath);
      this.recentSelfDeletes.delete(targetPath.replace(/^\/+/, ""));
      const saved = this.vault.getAbstractFileByPath(targetPath);
      const stat = isTFile(saved) ? saved.stat : void 0;
      let cachedTask;
      try {
        cachedTask = parseTaskMarkdown(markdown);
      } catch {
        cachedTask = cloneTaskNode(task);
      }
      this.parsedCache.set(targetPath, {
        raw: markdown,
        task: cachedTask,
        mtime: stat?.mtime,
        size: stat?.size
      });
    }
    async deleteTask(taskId) {
      const targetPath = this.resolveSafeTaskPath(taskId);
      const cleanPath = targetPath.replace(/^\/+/, "");
      const existing = this.vault.getAbstractFileByPath(targetPath);
      if (!existing) {
        this.idToPath.delete(taskId);
        this.parsedCache.delete(targetPath);
        return;
      }
      await this.withSelfWriteGuard(targetPath, async () => {
        await this.vault.delete(existing);
      });
      this.idToPath.delete(taskId);
      this.parsedCache.delete(targetPath);
      this.recentSelfDeletes.set(cleanPath, Date.now());
    }
    async loadWorkspaceMeta() {
      const metaPath = this.getMetaPath();
      const exists = await this.vault.adapter.exists(metaPath);
      if (exists) {
        const raw = await this.vault.adapter.read(metaPath);
        const parsed = parseWorkspaceMetaMarkdown(raw);
        if (parsed) {
          const file = this.vault.getAbstractFileByPath(metaPath);
          const stat = isTFile(file) ? file.stat : void 0;
          this.parsedCache.set(metaPath, {
            raw,
            task: null,
            mtime: stat?.mtime,
            size: stat?.size
          });
          return parsed;
        }
      }
      const legacyMetaPath = this.getLegacyMetaPath();
      const legacyExists = await this.vault.adapter.exists(legacyMetaPath);
      if (legacyExists) {
        this.legacyMetaCleaned = false;
        const legacyRaw = await this.vault.adapter.read(legacyMetaPath);
        return parseLegacyWorkspaceMetaJson(legacyRaw);
      }
      this.legacyMetaCleaned = true;
      return null;
    }
    async saveWorkspaceMeta(meta) {
      await this.ensureFolderExists();
      const metaPath = this.getMetaPath();
      const markdown = serializeWorkspaceMetaMarkdown(meta);
      await this.withSelfWriteGuard(metaPath, async () => {
        await this.vault.adapter.write(metaPath, markdown);
      });
      const saved = this.vault.getAbstractFileByPath(metaPath);
      const stat = isTFile(saved) ? saved.stat : void 0;
      this.parsedCache.set(metaPath, {
        raw: markdown,
        task: null,
        mtime: stat?.mtime,
        size: stat?.size
      });
      if (!this.legacyMetaCleaned) {
        this.legacyMetaCleaned = true;
        const legacyMetaPath = this.getLegacyMetaPath();
        try {
          const legacyExists = await this.vault.adapter.exists(legacyMetaPath);
          if (legacyExists && this.vault.adapter.remove) {
            await this.withSelfWriteGuard(legacyMetaPath, async () => {
              await this.vault.adapter.remove(legacyMetaPath);
            });
          }
        } catch {
        }
      }
    }
    async loadAgendaHistory() {
      const historyPath = this.getHistoryPath();
      const exists = await this.vault.adapter.exists(historyPath);
      if (!exists) {
        this.parsedCache.delete(historyPath);
        return null;
      }
      const raw = await this.vault.adapter.read(historyPath);
      const file = this.vault.getAbstractFileByPath(historyPath);
      const stat = isTFile(file) ? file.stat : void 0;
      this.parsedCache.set(historyPath, {
        raw,
        task: null,
        mtime: stat?.mtime,
        size: stat?.size
      });
      return raw;
    }
    async saveAgendaHistory(markdown) {
      await this.ensureFolderExists();
      const historyPath = this.getHistoryPath();
      await this.withSelfWriteGuard(historyPath, async () => {
        await this.vault.adapter.write(historyPath, markdown);
      });
      const saved = this.vault.getAbstractFileByPath(historyPath);
      const stat = isTFile(saved) ? saved.stat : void 0;
      this.parsedCache.set(historyPath, {
        raw: markdown,
        task: null,
        mtime: stat?.mtime,
        size: stat?.size
      });
    }
    async ensureParentFoldersForPath(vaultPath) {
      const clean = vaultPath.replace(/^\/+/, "");
      const slashIdx = clean.lastIndexOf("/");
      if (slashIdx === -1) {
        return;
      }
      const folder = clean.slice(0, slashIdx);
      const segments = folder.split("/").filter((s) => s.length > 0);
      let current = "";
      for (const segment of segments) {
        current = current.length > 0 ? `${current}/${segment}` : segment;
        if (!this.vault.getAbstractFileByPath(current)) {
          try {
            await this.vault.createFolder(current);
          } catch (err) {
            if (!this.vault.getAbstractFileByPath(current)) {
              throw err;
            }
          }
        }
      }
    }
    /**
     * Reads any single Markdown file in the Vault (accepting a full vault path, a path relative
     * to `fromPath`'s folder, a path relative to `tasksFolder`, or an Obsidian shortest-path basename,
     * with or without `.md`).
     */
    async readMarkdownFile(rawPath, fromPath) {
      const trimmed = rawPath.trim().replace(/^\/+/, "").replace(/^(?:\.\/)+/, "");
      if (trimmed.length === 0) {
        throw new Error("Markdown file path cannot be empty.");
      }
      const withExt = trimmed.toLowerCase().endsWith(".md") ? trimmed : `${trimmed}.md`;
      const candidates = [trimmed, withExt];
      if (fromPath) {
        const cleanFrom = fromPath.trim().replace(/^\/+/, "").replace(/^(?:\.\/)+/, "");
        const slashIdx = cleanFrom.lastIndexOf("/");
        if (slashIdx > 0) {
          const sourceFolder = cleanFrom.slice(0, slashIdx);
          if (!trimmed.startsWith(`${sourceFolder}/`)) {
            candidates.push(joinVaultPath(sourceFolder, trimmed));
            candidates.push(joinVaultPath(sourceFolder, withExt));
          }
        }
      }
      if (this.tasksFolder.length > 0 && !trimmed.startsWith(`${this.tasksFolder}/`)) {
        candidates.push(joinVaultPath(this.tasksFolder, trimmed));
        candidates.push(joinVaultPath(this.tasksFolder, withExt));
      }
      const seenCandidates = /* @__PURE__ */ new Set();
      for (const candidate of candidates) {
        if (seenCandidates.has(candidate)) {
          continue;
        }
        seenCandidates.add(candidate);
        const file = this.vault.getAbstractFileByPath(candidate);
        if (isTFile(file)) {
          const content = await this.vault.read(file);
          return { vaultPath: file.path, content };
        }
      }
      if (!trimmed.includes("/")) {
        const targetStem = trimmed.toLowerCase().endsWith(".md") ? trimmed.slice(0, -3) : trimmed;
        const lowerStem = targetStem.toLowerCase();
        const isOpaqueExtStem = /^ext-[0-9a-f]{8}-/.test(lowerStem);
        const metaPathLower = this.getMetaPath().toLowerCase();
        const historyPathLower = this.getHistoryPath().toLowerCase();
        let bestMatch = null;
        let bestScore = 0;
        for (const file of this.vault.getMarkdownFiles()) {
          const cleanFilePath = file.path.replace(/^\/+/, "");
          const lowerFilePath = cleanFilePath.toLowerCase();
          const lowerName = file.name.toLowerCase();
          if (lowerFilePath === metaPathLower || lowerFilePath === historyPathLower || lowerName === WORKSPACE_META_FILENAME || lowerName === AGENDA_HISTORY_FILENAME) {
            continue;
          }
          if (isOpaqueExtStem && buildExternalTaskId(cleanFilePath).toLowerCase() === lowerStem) {
            const content = await this.vault.read(file);
            return { vaultPath: file.path, content };
          }
          const exact = file.basename === targetStem;
          const ci = !exact && file.basename.toLowerCase() === lowerStem;
          if (!exact && !ci) {
            continue;
          }
          const inFolder = this.isManagedMarkdownPath(cleanFilePath) ? 2 : 0;
          const score = inFolder + (exact ? 2 : 1);
          if (score > bestScore || score === bestScore && bestMatch !== null && cleanFilePath.localeCompare(bestMatch.path.replace(/^\/+/, "")) < 0) {
            bestScore = score;
            bestMatch = file;
          }
        }
        if (bestMatch) {
          const content = await this.vault.read(bestMatch);
          return { vaultPath: bestMatch.path, content };
        }
      }
      throw new Error(`Markdown file not found in Vault: "${rawPath}".`);
    }
    /**
     * Writes a standalone Markdown file (such as an exported Agenda) into the Vault with self-write protection.
     */
    async writeMarkdownFile(rawPath, content, options) {
      if (rawPath.includes("\0") || rawPath.includes("\\")) {
        throw new Error(`Refusing unsafe Vault Markdown path: "${rawPath}".`);
      }
      const trimmed = rawPath.trim().replace(/^\/+/, "").replace(/^(?:\.\/)+/, "");
      if (trimmed.length === 0 || trimmed.endsWith("/") || trimmed.split("/").some((seg) => seg === ".." || seg === ".")) {
        throw new Error(`Refusing empty or unsafe Vault Markdown path: "${rawPath}".`);
      }
      const normalized = trimmed.toLowerCase().endsWith(".md") ? trimmed : `${trimmed}.md`;
      const vaultPath = options?.exactPath || normalized.includes("/") || this.tasksFolder.length === 0 ? normalized : joinVaultPath(this.tasksFolder, normalized);
      await this.ensureParentFoldersForPath(vaultPath);
      await this.withSelfWriteGuard(vaultPath, async () => {
        const existing = this.vault.getAbstractFileByPath(vaultPath);
        if (isTFile(existing)) {
          await this.vault.modify(existing, content);
        } else {
          await this.vault.create(vaultPath, content);
        }
      });
      if (this.isManagedMarkdownPath(vaultPath)) {
        if (this.isReservedInternalPath(vaultPath) || isWorkspaceMetaMarkdown(content) || isAgendaExportMarkdown(content) || isLinkListMarkdown(content) || isAgendaHistoryMarkdown(content)) {
          const saved = this.vault.getAbstractFileByPath(vaultPath);
          const stat = isTFile(saved) ? saved.stat : void 0;
          this.parsedCache.set(vaultPath, {
            raw: content,
            task: null,
            mtime: stat?.mtime,
            size: stat?.size
          });
        } else {
          this.parsedCache.delete(vaultPath);
        }
      }
      return vaultPath;
    }
  };

  // src/obsidian/view-model.ts
  function getOwnTask6(state, taskId) {
    return Object.prototype.hasOwnProperty.call(state.tasks, taskId) ? state.tasks[taskId] : void 0;
  }
  function resolveSwipeDecision(deltaX, thresholdPx = DEFAULT_OBSIDIAN_SETTINGS.swipeThresholdPx) {
    if (typeof deltaX !== "number" || !Number.isFinite(deltaX)) {
      return null;
    }
    const threshold = typeof thresholdPx === "number" && Number.isFinite(thresholdPx) && thresholdPx > 0 ? thresholdPx : DEFAULT_OBSIDIAN_SETTINGS.swipeThresholdPx;
    if (deltaX >= threshold) {
      return "now";
    }
    if (deltaX <= -threshold) {
      return "later";
    }
    return null;
  }
  var ObsidianViewModel = class {
    constructor(engine, options = {}) {
      this.engine = engine;
      this.nowFn = options.nowFn ?? (() => /* @__PURE__ */ new Date());
      if (options.nowFn && typeof this.engine.setNowFn === "function") {
        this.engine.setNowFn(() => this.getSafeNowDate());
      }
      this.warnings = options.initialWarnings ?? [];
      if (this.warnings.length > 0) {
        this.statusMessage = `Loaded with ${this.warnings.length} skipped file(s).`;
        this.statusTone = "error";
      }
    }
    engine;
    listeners = /* @__PURE__ */ new Set();
    nowFn;
    warnings;
    statusMessage = null;
    statusTone = "info";
    subAgendaStack = [];
    triageBaselineNowIds = null;
    pendingTriagePrompt = null;
    hideDone = false;
    arrangeMode = false;
    selectedTaskIds = [];
    lastEmittedMinuteMs = null;
    lastEmittedState = null;
    lastEmittedTimeZone = null;
    lastEmittedLocale = void 0;
    cachedDerived = null;
    cachedSnapshot = null;
    subscribe(listener) {
      this.listeners.add(listener);
      const snapshot = this.getSnapshot();
      this.lastEmittedMinuteMs = snapshot.now.getTime();
      this.lastEmittedState = this.engine.state;
      this.lastEmittedTimeZone = this.engine.timeZone;
      this.lastEmittedLocale = this.engine.locale;
      listener(snapshot);
      return () => {
        this.listeners.delete(listener);
      };
    }
    emit() {
      const snapshot = this.getSnapshot();
      this.lastEmittedMinuteMs = snapshot.now.getTime();
      this.lastEmittedState = this.engine.state;
      this.lastEmittedTimeZone = this.engine.timeZone;
      this.lastEmittedLocale = this.engine.locale;
      for (const listener of this.listeners) {
        listener(snapshot);
      }
    }
    refresh() {
      this.emit();
    }
    setStatus(message, tone = "info") {
      this.statusMessage = message;
      this.statusTone = tone;
    }
    /**
     * Surfaces a lightweight UI feedback message (e.g. search match count or ephemeral Ghost hint)
     * without mutating engine state or rebuilding the timeline.
     */
    setTransientStatus(message, tone = "info") {
      if (this.statusMessage === message && this.statusTone === tone) {
        return;
      }
      this.setStatus(message, tone);
      this.emit();
    }
    pruneSubAgendaStack(state = this.engine.state) {
      if (state.phase !== "agenda") {
        this.subAgendaStack = [];
        this.arrangeMode = false;
        this.selectedTaskIds = [];
        return;
      }
      if (this.subAgendaStack.length === 0) {
        return;
      }
      const missingIdx = this.subAgendaStack.findIndex((id) => {
        const task = getOwnTask6(state, id);
        return !task || isExternalTask(task);
      });
      if (missingIdx !== -1) {
        this.subAgendaStack = this.subAgendaStack.slice(0, missingIdx);
      }
    }
    get activeSubAgendaParentId() {
      this.pruneSubAgendaStack();
      return this.subAgendaStack.length > 0 ? this.subAgendaStack[this.subAgendaStack.length - 1] : null;
    }
    async openSubAgenda(taskId) {
      const task = getOwnTask6(this.engine.state, taskId);
      if (!task) {
        return;
      }
      if (isExternalTask(task)) {
        this.setTransientStatus(
          `Read-only external note "${task.title}" cannot be opened as a Sub-Agenda; use Open note (o) or Load .md file (f).`
        );
        return;
      }
      await this.engine.digestSubAgenda(taskId, this.getSafeNowDate());
      const freshTask = getOwnTask6(this.engine.state, taskId);
      if (!freshTask || isExternalTask(freshTask)) {
        return;
      }
      const existingIdx = this.subAgendaStack.indexOf(taskId);
      if (existingIdx !== -1) {
        this.subAgendaStack = this.subAgendaStack.slice(0, existingIdx + 1);
      } else {
        this.subAgendaStack = [...this.subAgendaStack, taskId];
      }
      this.pendingTriagePrompt = null;
      this.triageBaselineNowIds = null;
      this.selectedTaskIds = [];
      if (this.engine.state.phase !== "agenda") {
        await this.engine.setPhase("agenda");
      }
      const tr = this.getTranslator();
      this.setStatus(tr("status.openedSubAgenda", { title: freshTask.title }));
      this.emit();
    }
    closeSubAgenda() {
      this.pruneSubAgendaStack();
      if (this.subAgendaStack.length === 0) {
        return false;
      }
      this.subAgendaStack = this.subAgendaStack.slice(0, -1);
      this.selectedTaskIds = [];
      const parentId = this.activeSubAgendaParentId;
      const tr = this.getTranslator();
      const target = parentId ? getOwnTask6(this.engine.state, parentId)?.title ?? "Sub-agenda" : tr("phase.agenda");
      this.setStatus(tr("status.closedSubAgenda", { target }));
      this.emit();
      return true;
    }
    jumpToSubAgendaDepth(depth) {
      this.pruneSubAgendaStack();
      if (typeof depth !== "number" || !Number.isFinite(depth)) {
        return;
      }
      const clamped = Math.max(0, Math.min(this.subAgendaStack.length, Math.floor(depth)));
      if (clamped === this.subAgendaStack.length) {
        return;
      }
      this.subAgendaStack = this.subAgendaStack.slice(0, clamped);
      this.selectedTaskIds = [];
      const parentId = this.activeSubAgendaParentId;
      const tr = this.getTranslator();
      const target = parentId ? getOwnTask6(this.engine.state, parentId)?.title ?? "Sub-agenda" : tr("phase.agenda");
      this.setStatus(tr("status.closedSubAgenda", { target }));
      this.emit();
    }
    getTranslator() {
      return createTranslator(void 0, this.timeOptions.locale);
    }
    get timeOptions() {
      return this.engine.timeOptions;
    }
    getSafeNowDate() {
      const raw = this.nowFn();
      return raw instanceof Date && Number.isFinite(raw.getTime()) ? raw : /* @__PURE__ */ new Date();
    }
    getNow() {
      return floorToMinute(this.getSafeNowDate(), this.timeOptions);
    }
    getSnapshot() {
      const state = this.engine.state;
      this.pruneSubAgendaStack(state);
      const subAgendaKey = this.subAgendaStack.join("\0");
      const timeZone = this.engine.timeZone;
      const locale = this.engine.locale;
      const activeSubAgendaParentId = this.subAgendaStack.length > 0 ? this.subAgendaStack[this.subAgendaStack.length - 1] : null;
      const now = this.getNow();
      const minuteMs = now.getTime();
      const canUndo = this.engine.canUndo;
      const canRedo = this.engine.canRedo;
      const selectedTaskIdsKey = this.selectedTaskIds.join("\0");
      const cached = this.cachedSnapshot;
      if (cached !== null && cached.state === state && cached.minuteMs === minuteMs && cached.subAgendaKey === subAgendaKey && cached.timeZone === timeZone && cached.locale === locale && cached.canUndo === canUndo && cached.canRedo === canRedo && cached.warnings === this.warnings && cached.statusMessage === this.statusMessage && cached.statusTone === this.statusTone && cached.pendingTriagePrompt === this.pendingTriagePrompt && cached.hideDone === this.hideDone && cached.arrangeMode === this.arrangeMode && cached.selectedTaskIdsKey === selectedTaskIdsKey) {
        return cached.snapshot;
      }
      let derived = this.cachedDerived;
      if (derived === null || derived.state !== state || derived.minuteMs !== minuteMs || derived.subAgendaKey !== subAgendaKey || derived.timeZone !== timeZone || derived.locale !== locale) {
        const rawSlots = activeSubAgendaParentId ? this.engine.getSubAgendaTimeline(activeSubAgendaParentId, now) : this.engine.getTimeline(now);
        const timeOpts = this.timeOptions;
        const timeline = rawSlots.map((slot) => {
          if (slot.kind === "ghost") {
            return {
              kind: "ghost",
              ghost: slot,
              start: slot.start,
              end: slot.end,
              startFormatted: formatHHMM(slot.start, timeOpts),
              endFormatted: formatHHMM(slot.end, timeOpts),
              durationMinutes: slot.durationMinutes
            };
          }
          return {
            kind: "task",
            task: slot.task,
            start: slot.start,
            end: slot.end,
            startFormatted: formatHHMM(slot.start, timeOpts),
            endFormatted: formatHHMM(slot.end, timeOpts),
            ownDurationMinutes: slot.task.duration,
            rollupDurationMinutes: slot.durationMinutes,
            linkedTodoCount: slot.linkedTodoCount ?? 0,
            anchored: slot.anchored
          };
        });
        const topTriageId = state.triageQueue[0];
        const triageCard = topTriageId ? getOwnTask6(state, topTriageId) ?? null : null;
        const triageUpcoming = [];
        for (const id of state.triageQueue.slice(1, 6)) {
          const task = getOwnTask6(state, id);
          if (task) {
            triageUpcoming.push(task);
          }
        }
        const laterTasks = [];
        for (const id of state.laterOrder) {
          const task = getOwnTask6(state, id);
          if (task && task.status === "todo") {
            laterTasks.push(task);
          }
        }
        const subAgendaTrail = this.subAgendaStack.map((id) => ({
          id,
          title: getOwnTask6(state, id)?.title ?? id
        }));
        derived = {
          state,
          minuteMs,
          subAgendaKey,
          timeZone,
          locale,
          now,
          nowFormatted: formatHHMM(now, timeOpts),
          triageCard,
          triageCount: state.triageQueue.length,
          triageUpcoming,
          timeline,
          laterTasks,
          subAgendaTrail,
          activeSubAgendaParentId
        };
        this.cachedDerived = derived;
      }
      const hiddenDoneCount = this.hideDone ? derived.timeline.filter((s) => s.kind === "task" && s.task.status === "done").length : 0;
      const visibleTimeline = this.hideDone ? derived.timeline.filter((s) => !(s.kind === "task" && s.task.status === "done")) : derived.timeline;
      if (this.selectedTaskIds.length > 0) {
        const visibleIds = /* @__PURE__ */ new Set();
        for (const s of visibleTimeline) {
          if (s.kind === "task") {
            visibleIds.add(s.task.id);
          }
        }
        const pruned = this.selectedTaskIds.filter((id) => visibleIds.has(id));
        if (pruned.length !== this.selectedTaskIds.length) {
          this.selectedTaskIds = pruned;
        }
      }
      const effectiveSelectedIds = [...this.selectedTaskIds];
      const effectiveSelectedKey = effectiveSelectedIds.join("\0");
      const snapshot = {
        phase: state.phase,
        now: derived.now,
        nowFormatted: derived.nowFormatted,
        triageCard: derived.triageCard,
        triageCount: derived.triageCount,
        triageUpcoming: derived.triageUpcoming,
        timeline: visibleTimeline,
        laterTasks: derived.laterTasks,
        subAgendaTrail: derived.subAgendaTrail,
        activeSubAgendaParentId: derived.activeSubAgendaParentId,
        canUndo,
        canRedo,
        warnings: this.warnings,
        statusMessage: this.statusMessage,
        statusTone: this.statusTone,
        pendingTriagePrompt: this.pendingTriagePrompt,
        hideDone: this.hideDone,
        hiddenDoneCount,
        arrangeMode: this.arrangeMode,
        selectedTaskIds: effectiveSelectedIds
      };
      this.cachedSnapshot = {
        state,
        minuteMs,
        subAgendaKey,
        timeZone,
        locale,
        canUndo,
        canRedo,
        warnings: this.warnings,
        statusMessage: this.statusMessage,
        statusTone: this.statusTone,
        pendingTriagePrompt: this.pendingTriagePrompt,
        hideDone: this.hideDone,
        arrangeMode: this.arrangeMode,
        selectedTaskIdsKey: effectiveSelectedKey,
        snapshot
      };
      return snapshot;
    }
    /**
     * Triggers a timeline recalculation for present-time primacy ticks.
     * Skips redundant work when the floored minute, timezone, and engine state are unchanged,
     * eliminating ~92% of idle CPU/DOM churn on mobile and desktop.
     */
    tick() {
      const minuteMs = this.getNow().getTime();
      if (minuteMs === this.lastEmittedMinuteMs && this.engine.state === this.lastEmittedState && this.engine.timeZone === this.lastEmittedTimeZone && this.engine.locale === this.lastEmittedLocale) {
        return;
      }
      this.emit();
    }
    async submitDumpLine(rawLine) {
      const trimmed = rawLine.trim();
      if (trimmed.length === 0) {
        return null;
      }
      if (trimmed.toLowerCase() === "done") {
        await this.finishDump();
        return null;
      }
      let emitted = false;
      const task = await this.engine.captureThought(trimmed, this.getSafeNowDate(), (created) => {
        emitted = true;
        this.setStatus(`Captured "${created.title}" \u2192 ${created.id}.md`);
        this.emit();
      });
      if (!emitted) {
        this.setStatus(`Captured "${task.title}" \u2192 ${task.id}.md`);
        this.emit();
      }
      return task;
    }
    initTriageTracking() {
      if (this.triageBaselineNowIds === null) {
        this.triageBaselineNowIds = [...this.engine.state.nowOrder];
        this.pendingTriagePrompt = null;
      }
    }
    checkTriageFinishedPrompt() {
      if (this.engine.state.triageQueue.length > 0) {
        return;
      }
      if (this.triageBaselineNowIds !== null) {
        const baselineNowIds = this.triageBaselineNowIds.filter(
          (id) => Boolean(getOwnTask6(this.engine.state, id))
        );
        const baselineSet = new Set(baselineNowIds);
        const newNowIds = this.engine.state.nowOrder.filter((id) => !baselineSet.has(id));
        if (baselineNowIds.length > 0 && newNowIds.length > 0) {
          this.pendingTriagePrompt = {
            baselineCount: baselineNowIds.length,
            newCount: newNowIds.length,
            baselineNowIds,
            newNowIds
          };
          return;
        }
      }
      this.pendingTriagePrompt = null;
      this.triageBaselineNowIds = null;
    }
    async finishDump() {
      this.triageBaselineNowIds = this.engine.state.triageQueue.length > 0 ? [...this.engine.state.nowOrder] : null;
      this.pendingTriagePrompt = null;
      let emitted = false;
      await this.engine.finishDump(() => {
        emitted = true;
        this.setStatus(
          this.engine.state.phase === "triage" ? `Entered Triage (${this.engine.state.triageQueue.length} item(s)).` : "Entered Agenda."
        );
        this.emit();
      });
      if (!emitted) {
        this.setStatus(
          this.engine.state.phase === "triage" ? `Entered Triage (${this.engine.state.triageQueue.length} item(s)).` : "Entered Agenda."
        );
        this.emit();
      }
    }
    async setPhase(phase) {
      if (phase !== "agenda") {
        this.subAgendaStack = [];
        this.arrangeMode = false;
        this.selectedTaskIds = [];
      }
      if (phase === "triage") {
        this.initTriageTracking();
      } else {
        this.pendingTriagePrompt = null;
        this.triageBaselineNowIds = null;
      }
      let emitted = false;
      await this.engine.setPhase(phase, () => {
        emitted = true;
        this.emit();
      });
      if (!emitted) {
        this.emit();
      }
    }
    async triageDecision(decision, expectedTaskId) {
      const topId = this.engine.state.triageQueue[0];
      if (!topId) {
        return false;
      }
      if (expectedTaskId !== void 0 && topId !== expectedTaskId) {
        return false;
      }
      this.initTriageTracking();
      const title = getOwnTask6(this.engine.state, topId)?.title ?? topId;
      let emitted = false;
      await this.engine.triageNext(decision, () => {
        emitted = true;
        this.checkTriageFinishedPrompt();
        this.setStatus(decision === "now" ? `\u2192 Now: "${title}"` : `\u2190 Later: "${title}"`);
        this.emit();
      });
      if (!emitted) {
        this.checkTriageFinishedPrompt();
        this.setStatus(decision === "now" ? `\u2192 Now: "${title}"` : `\u2190 Later: "${title}"`);
        this.emit();
      }
      return true;
    }
    async handleSwipeEnd(deltaX, thresholdPx = DEFAULT_OBSIDIAN_SETTINGS.swipeThresholdPx) {
      const decision = resolveSwipeDecision(deltaX, thresholdPx);
      if (decision) {
        await this.triageDecision(decision);
      }
      return decision;
    }
    async acceptAllTriage() {
      this.initTriageTracking();
      const count = this.engine.state.triageQueue.length;
      if (count === 0) {
        await this.setPhase("agenda");
        return;
      }
      let emitted = false;
      await this.engine.acceptAllTriage(() => {
        emitted = true;
        this.checkTriageFinishedPrompt();
        this.setStatus(`Accepted all ${count} item(s) into Now.`);
        this.emit();
      });
      if (!emitted) {
        this.checkTriageFinishedPrompt();
        this.setStatus(`Accepted all ${count} item(s) into Now.`);
        this.emit();
      }
    }
    async commitTriageChoice(choice) {
      const prompt = this.pendingTriagePrompt;
      this.pendingTriagePrompt = null;
      this.triageBaselineNowIds = null;
      if (!prompt) {
        return;
      }
      if (choice !== "append") {
        const snapshotPath = choice === "replace-no-snapshot" ? null : await this.engine.createAgendaSnapshot(this.getSafeNowDate(), prompt.baselineNowIds).catch(() => null);
        const statusText = snapshotPath ? `Replaced Agenda with ${prompt.newCount} item(s) (snapshot saved to ${snapshotPath}).` : `Replaced Agenda with ${prompt.newCount} item(s).`;
        let emitted = false;
        await this.engine.replaceAgenda(prompt.newNowIds, () => {
          emitted = true;
          this.setStatus(statusText);
          this.emit();
        });
        if (!emitted) {
          this.setStatus(statusText);
          this.emit();
        }
      } else {
        this.setStatus(`Appended ${prompt.newCount} item(s) to Agenda.`);
        this.emit();
      }
    }
    async appendThought(rawTitle, placement = { target: "triage-next" }) {
      const trimmed = rawTitle.trim();
      if (trimmed.length === 0) {
        return null;
      }
      const tr = this.getTranslator();
      const subParentId = placement.target === "now-after" ? this.activeSubAgendaParentId : null;
      if (subParentId && placement.target === "now-after") {
        let emitted2 = false;
        const child = await this.engine.addSubtaskToParent(
          subParentId,
          trimmed,
          {
            afterTaskId: placement.afterTaskId,
            beforeTaskId: placement.beforeTaskId
          },
          this.getSafeNowDate(),
          (created) => {
            emitted2 = true;
            this.setStatus(tr("status.addedSubtask", { title: created.title }));
            this.emit();
          }
        );
        if (!emitted2) {
          this.setStatus(tr("status.addedSubtask", { title: child.title }));
          this.emit();
        }
        return child;
      }
      let emitted = false;
      const task = await this.engine.insertThought(trimmed, placement, this.getSafeNowDate(), (created) => {
        emitted = true;
        this.setStatus(formatQuickAddStatus(created.title, placement, tr));
        this.emit();
      });
      if (!emitted) {
        this.setStatus(formatQuickAddStatus(task.title, placement, tr));
        this.emit();
      }
      return task;
    }
    async readdExistingTask(taskId, placement = { target: "triage-next" }, options) {
      const task = getOwnTask6(this.engine.state, taskId);
      if (!task) {
        return null;
      }
      const subParentId = placement.target === "now-after" ? this.activeSubAgendaParentId : null;
      if (subParentId && placement.target === "now-after") {
        try {
          let emitted2 = false;
          await this.engine.addExistingSubtaskToParent(
            subParentId,
            taskId,
            {
              afterTaskId: placement.afterTaskId,
              beforeTaskId: placement.beforeTaskId,
              reopen: options?.reopen
            },
            () => {
              emitted2 = true;
              this.setStatus(`Re-added "${task.title}" to sub-agenda.`);
              this.emit();
            }
          );
          if (!emitted2) {
            this.setStatus(`Re-added "${task.title}" to sub-agenda.`);
            this.emit();
          }
          return getOwnTask6(this.engine.state, taskId) ?? task;
        } catch (err) {
          this.setStatus(err instanceof Error ? err.message : String(err), "error");
          this.emit();
          return null;
        }
      }
      let emitted = false;
      await this.engine.readdExistingTask(taskId, placement, options, () => {
        emitted = true;
        const targetLabel = placement.target === "now-after" ? "Agenda" : placement.target === "later-after" ? "Later" : "Triage";
        this.setStatus(`Re-added "${task.title}" to ${targetLabel}.`);
        this.emit();
      });
      if (!emitted) {
        const targetLabel = placement.target === "now-after" ? "Agenda" : placement.target === "later-after" ? "Later" : "Triage";
        this.setStatus(`Re-added "${task.title}" to ${targetLabel}.`);
        this.emit();
      }
      return getOwnTask6(this.engine.state, taskId) ?? task;
    }
    async addExternalNote(externalPath, placement = { target: "triage-next" }, options) {
      const subParentId = placement.target === "now-after" ? this.activeSubAgendaParentId : null;
      if (subParentId && placement.target === "now-after") {
        let emitted2 = false;
        const added = await this.engine.addExternalSubtaskToParent(
          subParentId,
          externalPath,
          {
            ...options,
            afterTaskId: placement.afterTaskId,
            beforeTaskId: placement.beforeTaskId,
            reopen: true
          },
          (created) => {
            emitted2 = true;
            this.setStatus(`Added external note "${created.title}" to sub-agenda.`);
            this.emit();
          }
        );
        if (!emitted2) {
          this.setStatus(`Added external note "${added.title}" to sub-agenda.`);
          this.emit();
        }
        return getOwnTask6(this.engine.state, added.id) ?? added;
      }
      let emitted = false;
      const node = await this.engine.addExternalNote(
        externalPath,
        { ...options, placement },
        (created) => {
          emitted = true;
          const targetLabel = placement.target === "now-after" ? "Agenda" : placement.target === "later-after" ? "Later" : "Triage";
          this.setStatus(`Added "${created.title}" to ${targetLabel}.`);
          this.emit();
        }
      );
      if (!emitted) {
        const targetLabel = placement.target === "now-after" ? "Agenda" : placement.target === "later-after" ? "Later" : "Triage";
        this.setStatus(`Added "${node.title}" to ${targetLabel}.`);
        this.emit();
      }
      return getOwnTask6(this.engine.state, node.id) ?? node;
    }
    async reorderLiquid(taskId, delta, keyLabels) {
      const state = this.engine.state;
      const target = getOwnTask6(state, taskId);
      if (!target) {
        return;
      }
      if (target.anchored) {
        const timeKey = keyLabels?.setStoneTimeKey ?? "S";
        const toggleKey = keyLabels?.toggleStoneKey ?? "s";
        this.setTransientStatus(
          `Stones are ordered chronologically by due time (press ${timeKey} to reschedule or ${toggleKey} to unanchor).`
        );
        return;
      }
      if (isPinnedDoneTask(target)) {
        this.setTransientStatus("Completed task is pinned at completion time.");
        return;
      }
      const subParentId = this.activeSubAgendaParentId;
      if (subParentId) {
        const steps = getSubAgendaLiquidReorderSteps(state, subParentId, taskId, delta);
        if (steps === null) {
          this.setTransientStatus(
            delta < 0 ? "Already at top of sub-agenda." : "Already at bottom of sub-agenda."
          );
          return;
        }
        let emitted2 = false;
        await this.engine.reorderSubtaskInParent(subParentId, taskId, steps, () => {
          emitted2 = true;
          this.setStatus(`Moved "${target.title}" ${delta > 0 ? "down" : "up"}.`);
          this.emit();
        });
        if (!emitted2) {
          this.setStatus(`Moved "${target.title}" ${delta > 0 ? "down" : "up"}.`);
          this.emit();
        }
        return;
      }
      const targetNowIndex = getLiquidReorderTargetIndex(state, taskId, delta);
      if (targetNowIndex === null) {
        this.setTransientStatus(
          delta < 0 ? "Already at top of liquid stream." : "Already at bottom of liquid stream."
        );
        return;
      }
      let emitted = false;
      await this.engine.reorderNow(taskId, targetNowIndex, () => {
        emitted = true;
        this.setStatus(`Moved "${target.title}" ${delta > 0 ? "down" : "up"}.`);
        this.emit();
      });
      if (!emitted) {
        this.setStatus(`Moved "${target.title}" ${delta > 0 ? "down" : "up"}.`);
        this.emit();
      }
    }
    async stepDuration(taskId, direction) {
      const prevDuration = getOwnTask6(this.engine.state, taskId)?.duration;
      let emitted = false;
      const applyStatus = () => {
        const updated = getOwnTask6(this.engine.state, taskId);
        if (updated) {
          if (prevDuration !== void 0 && updated.duration === prevDuration) {
            this.setStatus(
              direction === "up" ? `Already at maximum duration (${formatDuration(updated.duration)}).` : `Already at minimum duration (${formatDuration(updated.duration)}).`
            );
          } else {
            this.setStatus(`Duration of "${updated.title}" \u2192 ${formatDuration(updated.duration)}.`);
          }
        }
        this.emit();
      };
      await this.engine.stepTaskDuration(taskId, direction, () => {
        emitted = true;
        applyStatus();
      });
      if (!emitted) {
        applyStatus();
      }
    }
    async anchorStoneAtCurrentPosition(taskId) {
      try {
        const subParentId = this.activeSubAgendaParentId;
        let emitted = false;
        const applyStatus = () => {
          const updated = getOwnTask6(this.engine.state, taskId);
          const title = updated?.title ?? taskId;
          const hhmm = updated?.due ? formatHHMM(
            new Date(parseTimestampInTimeZone(updated.due, this.timeOptions)),
            this.timeOptions
          ) : "";
          this.setStatus(`Anchored "${title}" as Stone at ${hhmm}.`);
          this.emit();
        };
        if (subParentId) {
          await this.engine.anchorAtSubAgendaPosition(subParentId, taskId, this.getNow(), () => {
            emitted = true;
            applyStatus();
          });
        } else {
          await this.engine.anchorAtCurrentPosition(taskId, this.getNow(), () => {
            emitted = true;
            applyStatus();
          });
        }
        if (!emitted) {
          applyStatus();
        }
      } catch (err) {
        this.setStatus(err instanceof Error ? err.message : String(err), "error");
        this.emit();
        throw err;
      }
    }
    async anchorStone(taskId, rawDueInput, referenceDate) {
      try {
        const now = this.getNow();
        let refDate = referenceDate;
        if (!refDate) {
          const subParentId = this.activeSubAgendaParentId;
          const slots = subParentId ? this.engine.getSubAgendaTimeline(subParentId, now) : this.engine.getTimeline(now);
          const slot = slots.find((s) => s.kind === "task" && s.task.id === taskId);
          refDate = slot?.kind === "task" ? slot.start : now;
        }
        const dueIso = parseDueInput(rawDueInput, refDate, this.timeOptions);
        const hhmm = formatHHMM(
          new Date(parseTimestampInTimeZone(dueIso, this.timeOptions)),
          this.timeOptions
        );
        let emitted = false;
        await this.engine.setAnchored(taskId, true, dueIso, () => {
          emitted = true;
          const title = getOwnTask6(this.engine.state, taskId)?.title ?? taskId;
          this.setStatus(`Anchored "${title}" as Stone at ${hhmm}.`);
          this.emit();
        });
        if (!emitted) {
          const title = getOwnTask6(this.engine.state, taskId)?.title ?? taskId;
          this.setStatus(`Anchored "${title}" as Stone at ${hhmm}.`);
          this.emit();
        }
      } catch (err) {
        this.setStatus(err instanceof Error ? err.message : String(err), "error");
        this.emit();
        throw err;
      }
    }
    async unanchorStone(taskId) {
      let emitted = false;
      await this.engine.setAnchored(taskId, false, void 0, () => {
        emitted = true;
        const title = getOwnTask6(this.engine.state, taskId)?.title ?? taskId;
        this.setStatus(`Unanchored "${title}" back to Liquid.`);
        this.emit();
      });
      if (!emitted) {
        const title = getOwnTask6(this.engine.state, taskId)?.title ?? taskId;
        this.setStatus(`Unanchored "${title}" back to Liquid.`);
        this.emit();
      }
    }
    async materializeGhost(ghost, rawTitle) {
      const subParentId = this.activeSubAgendaParentId;
      let emitted = false;
      const onCreated = (created) => {
        emitted = true;
        this.setStatus(`Materialized Ghost (${formatDuration(created.duration)}) \u2192 "${created.title}".`);
        this.emit();
      };
      const task = subParentId ? await this.engine.materializeGhostInSubAgenda(
        subParentId,
        ghost,
        rawTitle,
        this.getSafeNowDate(),
        onCreated
      ) : await this.engine.materializeGhost(ghost, rawTitle, this.getSafeNowDate(), onCreated);
      if (!emitted) {
        onCreated(task);
      }
      return task;
    }
    async setTaskStatus(taskId, status) {
      const wasInTriage = status === "done" && this.engine.state.phase === "triage" && this.engine.state.triageQueue.includes(taskId);
      if (wasInTriage) {
        this.initTriageTracking();
      }
      const title = getOwnTask6(this.engine.state, taskId)?.title ?? taskId;
      let emitted = false;
      await this.engine.setStatus(
        taskId,
        status,
        () => {
          emitted = true;
          if (wasInTriage) {
            this.checkTriageFinishedPrompt();
          }
          this.setStatus(status === "done" ? `Marked "${title}" done.` : `Reopened "${title}".`);
          this.emit();
        },
        this.getSafeNowDate()
      );
      if (!emitted) {
        if (wasInTriage) {
          this.checkTriageFinishedPrompt();
        }
        this.setStatus(status === "done" ? `Marked "${title}" done.` : `Reopened "${title}".`);
        this.emit();
      }
    }
    toggleHideDone() {
      this.hideDone = !this.hideDone;
      this.setStatus(
        this.hideDone ? "Completed tasks hidden in Agenda (press H to show)." : "Showing completed tasks in Agenda."
      );
      this.emit();
      return this.hideDone;
    }
    toggleArrangeMode() {
      this.arrangeMode = !this.arrangeMode;
      this.setStatus(
        this.arrangeMode ? "Arrange mode: drag \u2261 to reorder or onto a card to group \xB7 tap \u25CB to mark \xB7 scroll on right." : "Scroll mode restored."
      );
      this.emit();
      return this.arrangeMode;
    }
    setArrangeMode(enabled) {
      if (this.arrangeMode === enabled) {
        return;
      }
      this.arrangeMode = enabled;
      this.emit();
    }
    toggleTaskSelection(taskId) {
      if (!getOwnTask6(this.engine.state, taskId)) {
        return false;
      }
      const idx = this.selectedTaskIds.indexOf(taskId);
      let nowSelected;
      if (idx !== -1) {
        this.selectedTaskIds = this.selectedTaskIds.filter((id) => id !== taskId);
        nowSelected = false;
      } else {
        const snap = this.getSnapshot();
        const isVisibleInAgenda = snap.phase === "agenda" && snap.timeline.some((s) => s.kind === "task" && s.task.id === taskId);
        if (!isVisibleInAgenda) {
          return false;
        }
        this.selectedTaskIds = [...this.selectedTaskIds, taskId];
        nowSelected = true;
      }
      const count = this.selectedTaskIds.length;
      this.setStatus(
        count === 0 ? "Marked selection cleared." : `${count} task(s) marked (press p to group${this.activeSubAgendaParentId ? ", U to elevate, T for root top" : ""}).`
      );
      this.emit();
      return nowSelected;
    }
    clearTaskSelection() {
      if (this.selectedTaskIds.length === 0) {
        return;
      }
      const cleared = this.selectedTaskIds.length;
      this.selectedTaskIds = [];
      this.setStatus(`Cleared ${cleared} marked task(s).`);
      this.emit();
    }
    async groupTasksIntoParent(childTaskIds, targetParentId) {
      try {
        const targetTitle = getOwnTask6(this.engine.state, targetParentId)?.title ?? targetParentId;
        let emitted = false;
        const result = await this.engine.groupTasksIntoParent(
          childTaskIds,
          targetParentId,
          { sourceParentId: this.activeSubAgendaParentId },
          (res) => {
            emitted = true;
            this.selectedTaskIds = [];
            this.setStatus(
              res.groupedTaskIds.length > 0 ? `Grouped ${res.groupedTaskIds.length} task(s) into "${targetTitle}".` : `No tasks grouped into "${targetTitle}".`
            );
            this.emit();
          }
        );
        if (!emitted) {
          this.selectedTaskIds = [];
          this.setStatus(
            result.groupedTaskIds.length > 0 ? `Grouped ${result.groupedTaskIds.length} task(s) into "${targetTitle}".` : `No tasks grouped into "${targetTitle}".`
          );
          this.emit();
        }
        return result;
      } catch (err) {
        this.setStatus(err instanceof Error ? err.message : String(err), "error");
        this.emit();
        return null;
      }
    }
    async groupTasksIntoNewParent(childTaskIds, rawParentTitle) {
      try {
        const title = rawParentTitle.trim();
        let emitted = false;
        const result = await this.engine.groupTasksIntoNewParent(
          childTaskIds,
          title,
          {
            sourceParentId: this.activeSubAgendaParentId,
            timestamp: this.getSafeNowDate()
          },
          (res) => {
            emitted = true;
            this.selectedTaskIds = [];
            this.setStatus(
              `Grouped ${res.groupedTaskIds.length} task(s) into new sub-agenda "${title}".`
            );
            this.emit();
          }
        );
        if (!emitted) {
          this.selectedTaskIds = [];
          this.setStatus(
            `Grouped ${result.groupedTaskIds.length} task(s) into new sub-agenda "${title}".`
          );
          this.emit();
        }
        return result;
      } catch (err) {
        this.setStatus(err instanceof Error ? err.message : String(err), "error");
        this.emit();
        return null;
      }
    }
    async elevateTasksUpOneLevel(taskIds) {
      const subParentId = this.activeSubAgendaParentId;
      if (!subParentId) {
        this.setTransientStatus("Already at root Agenda.");
        return null;
      }
      return this.elevateTasksToSubAgendaDepth(taskIds, this.subAgendaStack.length - 1);
    }
    async elevateTasksToSubAgendaDepth(taskIds, targetDepth) {
      this.pruneSubAgendaStack();
      const subParentId = this.activeSubAgendaParentId;
      if (!subParentId) {
        this.setTransientStatus("Already at root Agenda.");
        return null;
      }
      if (typeof targetDepth !== "number" || !Number.isFinite(targetDepth)) {
        return null;
      }
      const clampedDepth = Math.max(0, Math.min(this.subAgendaStack.length - 1, Math.floor(targetDepth)));
      const targetParentId = clampedDepth > 0 ? this.subAgendaStack[clampedDepth - 1] : null;
      const anchorInTarget = this.subAgendaStack[clampedDepth] ?? subParentId;
      const destination = targetParentId ? { target: "parent", targetParentId, afterTaskId: anchorInTarget } : { target: "root", placement: "after-parent", anchorTaskId: anchorInTarget };
      const targetLabel = targetParentId ? `"${getOwnTask6(this.engine.state, targetParentId)?.title ?? targetParentId}"` : "root Agenda";
      try {
        let emitted = false;
        const result = await this.engine.elevateTasksFromSubAgenda(
          taskIds,
          subParentId,
          destination,
          (res) => {
            emitted = true;
            this.selectedTaskIds = [];
            this.setStatus(
              res.elevatedTaskIds.length > 0 ? `Elevated ${res.elevatedTaskIds.length} task(s) to ${targetLabel}.` : "No subtasks elevated."
            );
            this.emit();
          }
        );
        if (!emitted) {
          this.selectedTaskIds = [];
          this.setStatus(
            result.elevatedTaskIds.length > 0 ? `Elevated ${result.elevatedTaskIds.length} task(s) to ${targetLabel}.` : "No subtasks elevated."
          );
          this.emit();
        }
        return result;
      } catch (err) {
        this.setStatus(err instanceof Error ? err.message : String(err), "error");
        this.emit();
        return null;
      }
    }
    async elevateTasksToRootTop(taskIds) {
      const subParentId = this.activeSubAgendaParentId;
      if (!subParentId) {
        this.setTransientStatus("Already at root Agenda.");
        return null;
      }
      try {
        let emitted = false;
        const result = await this.engine.elevateTasksFromSubAgenda(
          taskIds,
          subParentId,
          { target: "root", placement: "top" },
          (res) => {
            emitted = true;
            this.selectedTaskIds = [];
            this.setStatus(
              res.elevatedTaskIds.length > 0 ? `Elevated ${res.elevatedTaskIds.length} task(s) to top of root Agenda.` : "No subtasks elevated."
            );
            this.emit();
          }
        );
        if (!emitted) {
          this.selectedTaskIds = [];
          this.setStatus(
            result.elevatedTaskIds.length > 0 ? `Elevated ${result.elevatedTaskIds.length} task(s) to top of root Agenda.` : "No subtasks elevated."
          );
          this.emit();
        }
        return result;
      } catch (err) {
        this.setStatus(err instanceof Error ? err.message : String(err), "error");
        this.emit();
        return null;
      }
    }
    async ungroupParentTask(parentTaskId) {
      const parentTitle = getOwnTask6(this.engine.state, parentTaskId)?.title ?? parentTaskId;
      try {
        let emitted = false;
        const result = await this.engine.ungroupParentTask(
          parentTaskId,
          this.activeSubAgendaParentId,
          (res) => {
            emitted = true;
            this.selectedTaskIds = [];
            this.setStatus(
              res.ungroupedTaskIds.length > 0 ? `Ungrouped ${res.ungroupedTaskIds.length} subtask(s) out of "${parentTitle}".` : `"${parentTitle}" has no direct subtasks to ungroup.`
            );
            this.emit();
          }
        );
        if (!emitted) {
          this.selectedTaskIds = [];
          this.setStatus(
            result.ungroupedTaskIds.length > 0 ? `Ungrouped ${result.ungroupedTaskIds.length} subtask(s) out of "${parentTitle}".` : `"${parentTitle}" has no direct subtasks to ungroup.`
          );
          this.emit();
        }
        return result;
      } catch (err) {
        this.setStatus(err instanceof Error ? err.message : String(err), "error");
        this.emit();
        return null;
      }
    }
    async reorderLiquidToSlot(taskId, dropBeforeSlotIndex) {
      if (typeof dropBeforeSlotIndex !== "number" || !Number.isFinite(dropBeforeSlotIndex)) {
        return false;
      }
      const state = this.engine.state;
      const target = getOwnTask6(state, taskId);
      if (!target || target.anchored || isPinnedDoneTask(target)) {
        return false;
      }
      const snap = this.getSnapshot();
      const descriptors = snap.timeline.map(
        (s) => s.kind === "task" ? {
          kind: "task",
          taskId: s.task.id,
          anchored: s.anchored,
          done: s.task.status === "done"
        } : { kind: "ghost" }
      );
      const subParentId = this.activeSubAgendaParentId;
      if (subParentId) {
        const parent = getOwnTask6(state, subParentId);
        if (!parent) {
          return false;
        }
        const directIds = getDirectLinkedTaskIds(parent, Object.values(state.tasks), {
          includeDone: true
        });
        const steps = computeSubAgendaLiquidDropSteps(
          descriptors,
          directIds,
          taskId,
          dropBeforeSlotIndex
        );
        if (steps === 0) {
          return false;
        }
        let emitted2 = false;
        await this.engine.reorderSubtaskInParent(subParentId, taskId, steps, () => {
          emitted2 = true;
          this.setStatus(`Moved "${target.title}".`);
          this.emit();
        });
        if (!emitted2) {
          this.setStatus(`Moved "${target.title}".`);
          this.emit();
        }
        return true;
      }
      const targetNowIndex = computeLiquidDropTargetIndex(
        descriptors,
        state.nowOrder,
        taskId,
        dropBeforeSlotIndex
      );
      if (targetNowIndex === null) {
        return false;
      }
      let emitted = false;
      await this.engine.reorderNow(taskId, targetNowIndex, () => {
        emitted = true;
        this.setStatus(`Moved "${target.title}".`);
        this.emit();
      });
      if (!emitted) {
        this.setStatus(`Moved "${target.title}".`);
        this.emit();
      }
      return true;
    }
    async clearDoneFromAgenda() {
      const subParentId = this.activeSubAgendaParentId;
      const snap = this.getSnapshot();
      const doneCount = snap.hiddenDoneCount + snap.timeline.filter((s) => s.kind === "task" && s.task.status === "done").length;
      const tr = this.getTranslator();
      if (doneCount === 0) {
        this.setTransientStatus(tr("status.noDoneToClear"));
        return 0;
      }
      let emitted = false;
      await this.engine.clearDoneFromAgenda(subParentId, () => {
        emitted = true;
        this.setStatus(tr("status.clearedDone", { count: doneCount }));
        this.emit();
      });
      if (!emitted) {
        this.setStatus(tr("status.clearedDone", { count: doneCount }));
        this.emit();
      }
      return doneCount;
    }
    async removeFromAgenda(taskId) {
      const subParentId = this.activeSubAgendaParentId;
      const task = getOwnTask6(this.engine.state, taskId);
      const title = task?.title ?? taskId;
      let emitted = false;
      await this.engine.removeFromAgenda(taskId, subParentId, () => {
        emitted = true;
        this.setStatus(
          subParentId ? `Removed "${title}" from sub-agenda (press Mod+Z to undo).` : `Removed "${title}" from Agenda (press Mod+Z to undo).`
        );
        this.emit();
      });
      if (!emitted) {
        this.setStatus(
          subParentId ? `Removed "${title}" from sub-agenda (press Mod+Z to undo).` : `Removed "${title}" from Agenda (press Mod+Z to undo).`
        );
        this.emit();
      }
    }
    async removeFromLater(taskId) {
      const title = getOwnTask6(this.engine.state, taskId)?.title ?? taskId;
      const message = `Removed "${title}" from Later (press Mod+Z to undo).`;
      let emitted = false;
      await this.engine.removeFromLater(taskId, () => {
        emitted = true;
        this.setStatus(message);
        this.emit();
      });
      if (!emitted) {
        this.emit();
      }
    }
    async deferToLater(taskId, subAgendaBackKey = "<") {
      if (!this.engine.state.nowOrder.includes(taskId)) {
        this.setTransientStatus(`Subtask is not in root Now agenda (${subAgendaBackKey} to return).`);
        return;
      }
      const existing = getOwnTask6(this.engine.state, taskId);
      if (existing?.status === "done") {
        this.setTransientStatus(
          `Cannot defer completed task "${existing.title}" to Later (reopen or clear it instead).`,
          "error"
        );
        return;
      }
      const title = existing?.title ?? taskId;
      let emitted = false;
      await this.engine.deferNowToLater(taskId, () => {
        emitted = true;
        this.setStatus(`Deferred "${title}" to Later.`);
        this.emit();
      });
      if (!emitted) {
        this.setStatus(`Deferred "${title}" to Later.`);
        this.emit();
      }
    }
    async promoteToNow(taskId) {
      const title = getOwnTask6(this.engine.state, taskId)?.title ?? taskId;
      let emitted = false;
      await this.engine.promoteLaterToNow(taskId, () => {
        emitted = true;
        this.setStatus(`Promoted "${title}" to Now.`);
        this.emit();
      });
      if (!emitted) {
        this.setStatus(`Promoted "${title}" to Now.`);
        this.emit();
      }
    }
    async renameTask(taskId, rawTitle) {
      try {
        const trimmed = rawTitle.trim();
        const existing = getOwnTask6(this.engine.state, taskId);
        if (existing && existing.title === trimmed) {
          this.emit();
          return;
        }
        let emitted = false;
        await this.engine.updateTaskTitle(taskId, rawTitle, () => {
          emitted = true;
          this.setStatus(`Renamed task \u2192 "${trimmed}".`);
          this.emit();
        });
        if (!emitted) {
          this.setStatus(`Renamed task \u2192 "${trimmed}".`);
          this.emit();
        }
      } catch (err) {
        this.setStatus(err instanceof Error ? err.message : String(err), "error");
        this.emit();
        throw err;
      }
    }
    async updateTaskBody(taskId, body) {
      let emitted = false;
      await this.engine.updateTaskBody(taskId, body, () => {
        emitted = true;
        this.emit();
      });
      if (!emitted) {
        this.emit();
      }
    }
    async undo() {
      const tr = this.getTranslator();
      if (!this.engine.canUndo) {
        this.setTransientStatus(tr("status.nothingToUndo"));
        return;
      }
      this.pendingTriagePrompt = null;
      let emitted = false;
      await this.engine.undo(() => {
        emitted = true;
        this.pruneSubAgendaStack();
        this.setStatus(tr("status.undid"));
        this.emit();
      });
      if (!emitted) {
        this.pruneSubAgendaStack();
        this.setStatus(tr("status.undid"));
        this.emit();
      }
    }
    async redo() {
      const tr = this.getTranslator();
      if (!this.engine.canRedo) {
        this.setTransientStatus(tr("status.nothingToRedo"));
        return;
      }
      this.pendingTriagePrompt = null;
      let emitted = false;
      await this.engine.redo(() => {
        emitted = true;
        this.pruneSubAgendaStack();
        this.setStatus(tr("status.redid"));
        this.emit();
      });
      if (!emitted) {
        this.pruneSubAgendaStack();
        this.setStatus(tr("status.redid"));
        this.emit();
      }
    }
    /**
     * Loads single-layer wikilinks from a single Markdown file into Triage or Agenda
     * without moving any files.
     */
    async loadFromLinkFile(markdown, targetPhase, sourceLabel) {
      const baselineNowIds = targetPhase === "agenda" ? [...this.engine.state.nowOrder] : [];
      const shouldPromptReplaceOrAppend = targetPhase === "agenda" && baselineNowIds.length > 0;
      const result = await this.engine.loadFromLinkFile(
        markdown,
        targetPhase,
        sourceLabel || shouldPromptReplaceOrAppend ? {
          ...sourceLabel ? { sourcePath: sourceLabel } : {},
          ...shouldPromptReplaceOrAppend ? { mode: "append" } : {}
        } : void 0,
        void 0,
        this.getSafeNowDate()
      );
      if (result.applied !== false) {
        this.subAgendaStack = [];
        this.selectedTaskIds = [];
        if (targetPhase !== "agenda") {
          this.arrangeMode = false;
        }
        this.triageBaselineNowIds = null;
        const appliedIds = result.appliedTaskIds ?? [];
        if (shouldPromptReplaceOrAppend && appliedIds.length > 0) {
          this.pendingTriagePrompt = {
            baselineCount: baselineNowIds.length,
            newCount: appliedIds.length,
            baselineNowIds,
            newNowIds: [...appliedIds],
            sourceLabel: result.sourceTitle ?? sourceLabel ?? "file"
          };
        } else {
          this.pendingTriagePrompt = null;
        }
      }
      const tr = this.getTranslator();
      const status = formatLinkFileLoadStatus(result, {
        source: result.sourceTitle ?? sourceLabel ?? "file",
        phase: targetPhase === "triage" ? tr("phase.triage") : tr("phase.agenda"),
        translate: tr
      });
      this.setStatus(status.message, status.level === "warning" ? "error" : "info");
      this.emit();
      return result;
    }
    /**
     * Generates standalone Markdown for the current Agenda (or active Sub-agenda) timeline
     * so it can be saved and reloaded later into Triage or Agenda.
     */
    exportAgendaMarkdown(title) {
      const subParentId = this.activeSubAgendaParentId;
      if (subParentId) {
        return this.engine.exportSubAgendaMarkdown(
          subParentId,
          this.getNow(),
          title ? { title } : void 0
        );
      }
      return this.engine.exportAgendaMarkdown(this.getNow(), title ? { title } : void 0);
    }
    /**
     * Flushes all queued persistence operations and any pending debounced workspace state writes.
     */
    async flush() {
      await this.engine.flush();
    }
    async reloadFromVault(options = {}) {
      const prevWarnings = this.warnings;
      const { warnings, changed } = await this.engine.reload();
      this.warnings = warnings;
      const warningsChanged = warnings.length !== prevWarnings.length || warnings.some((w, idx) => w !== prevWarnings[idx]);
      if (changed) {
        this.pruneSubAgendaStack();
        if (this.pendingTriagePrompt !== null) {
          this.pendingTriagePrompt = null;
          this.triageBaselineNowIds = null;
        } else if (this.triageBaselineNowIds !== null && this.engine.state.phase !== "triage") {
          this.triageBaselineNowIds = null;
        }
      }
      if (options.silentIfUnchanged && !changed && !warningsChanged) {
        return;
      }
      if (warnings.length > 0) {
        this.setStatus(`Synced from Vault (${warnings.length} skipped file(s)).`, "error");
      } else if (!options.silentStatusOnSuccess) {
        this.setStatus("Synced with Obsidian Vault.");
      }
      this.emit();
    }
  };

  // src/obsidian/vault-sync.ts
  var VaultSyncController = class {
    constructor(vault, repository, viewModel, options = {}) {
      this.vault = vault;
      this.repository = repository;
      this.viewModel = viewModel;
      const rawDebounce = options.debounceMs;
      this.debounceMs = typeof rawDebounce === "number" && Number.isFinite(rawDebounce) && rawDebounce >= 0 ? Math.min(6e4, Math.floor(rawDebounce)) : 150;
    }
    vault;
    repository;
    viewModel;
    eventRefs = [];
    debounceMs;
    pendingPaths = /* @__PURE__ */ new Set();
    requiresFullReload = false;
    isReloading = false;
    rerunRequested = false;
    timer = null;
    disposed = false;
    start() {
      if (this.eventRefs.length > 0 || this.disposed) {
        return;
      }
      const isHistoryPath = (path) => {
        const clean = path.replace(/^\/+/, "").toLowerCase();
        return clean === this.repository.getHistoryPath().toLowerCase();
      };
      const handleWriteEvent = (file) => {
        if (!file || typeof file.path !== "string") {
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
        this.pendingPaths.add(file.path.replace(/^\/+/, ""));
        this.scheduleReload();
      };
      const handleDeleteEvent = (file) => {
        if (!file || typeof file.path !== "string") {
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
        this.vault.on("create", handleWriteEvent),
        this.vault.on("modify", handleWriteEvent),
        this.vault.on("delete", handleDeleteEvent),
        this.vault.on("rename", (file, oldPath) => {
          if (!file || typeof file.path !== "string" || typeof oldPath !== "string") {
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
        })
      );
    }
    scheduleReload() {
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
    async drainReloadQueue() {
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
      } finally {
        this.isReloading = false;
        if (!this.disposed && (this.rerunRequested || this.requiresFullReload || this.pendingPaths.size > 0) && this.timer === null) {
          this.scheduleReload();
        }
      }
    }
    dispose() {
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
  };

  // src/obsidian/views/dom-utils.ts
  function createEmptyDomRefs() {
    return {
      rootEl: null,
      bodyEl: null,
      clockEl: null,
      dumpPromptEl: null,
      dumpInputEl: null,
      dumpCountEl: null,
      footerStatusEl: null,
      triageTabEl: null,
      triageCountBadgeEl: null,
      laterToggleBtnEl: null,
      undoBtnEl: null,
      redoBtnEl: null,
      activeInlineInputEl: null,
      slotCardEls: [],
      slotTimeEls: [],
      slotDurationEls: [],
      slotGhostLabelEls: [],
      renderedSlotKeys: [],
      renderedSlotDurations: [],
      subAgendaDropTargets: [],
      laterItemEls: [],
      laterDrawerEl: null,
      inspectorEl: null,
      triagePromptBannerEl: null,
      helpDialogEl: null,
      keyhintsEl: null,
      lastRenderedPhase: null,
      lastRenderedState: null,
      lastRenderedSubAgendaParentId: null,
      lastRenderedLaterOpen: false,
      lastRenderedInspectorOpen: false,
      lastRenderedHelpOpen: false,
      lastRenderedArrangeMode: false,
      lastRenderedHideDone: false,
      lastRenderedSelectedTaskIdsKey: "",
      lastRenderedPendingTriagePrompt: null,
      lastRenderedStatusMessage: null,
      lastRenderedStatusTone: "info",
      lastRenderedLocale: void 0,
      lastRenderedTimeZone: void 0,
      cleanupCallbacks: []
    };
  }
  function getSwipeToneForAction(action) {
    switch (action) {
      case "done":
      case "promote":
        return "positive";
      case "remove":
        return "destructive";
      default:
        return "accent";
    }
  }
  function clearElement(el) {
    while (el.firstChild) {
      el.removeChild(el.firstChild);
    }
  }
  function scrollElementIntoContainer(container, target, options = {}) {
    if (!target) {
      return;
    }
    if (container && typeof container.getBoundingClientRect === "function" && typeof target.getBoundingClientRect === "function" && typeof container.scrollTop === "number" && Number.isFinite(container.scrollTop) && typeof container.clientHeight === "number" && Number.isFinite(container.clientHeight) && container.clientHeight > 0) {
      const containerRect = container.getBoundingClientRect();
      const targetRect = target.getBoundingClientRect();
      if (containerRect && targetRect && Number.isFinite(containerRect.top) && Number.isFinite(containerRect.bottom) && Number.isFinite(containerRect.height) && Number.isFinite(targetRect.top) && Number.isFinite(targetRect.bottom) && Number.isFinite(targetRect.height) && containerRect.height > 0 && targetRect.height > 0) {
        if (targetRect.top < containerRect.top) {
          container.scrollTop = Math.max(0, container.scrollTop + (targetRect.top - containerRect.top));
        } else if (targetRect.bottom > containerRect.bottom) {
          const delta = options.alignTopIfTaller && targetRect.height > containerRect.height ? targetRect.top - containerRect.top : targetRect.bottom - containerRect.bottom;
          container.scrollTop = Math.max(0, container.scrollTop + delta);
        }
        return;
      }
    }
    target.scrollIntoView?.({ block: "nearest" });
  }
  function ghostKey(ghost) {
    return `${ghost.beforeStoneTaskId}:${ghost.beforeLiquidTaskId ?? ""}`;
  }
  function slotKey(slot) {
    return slot.kind === "task" ? `task:${slot.task.id}` : `ghost:${ghostKey(slot.ghost)}`;
  }
  function isEditableTarget(target) {
    if (!target || typeof target.tagName !== "string") {
      return false;
    }
    const tag = target.tagName.toUpperCase();
    return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
  }
  function isCoarseTouchDevice() {
    if (typeof globalThis.matchMedia === "function" && globalThis.matchMedia("(hover: none) and (pointer: coarse)").matches) {
      return true;
    }
    const doc = globalThis.document;
    return Boolean(doc?.body?.classList?.contains?.("is-mobile"));
  }
  function isClientXAtScreenEdge(clientX, edgeGuardPx) {
    if (!Number.isFinite(clientX) || !Number.isFinite(edgeGuardPx) || edgeGuardPx <= 0) {
      return false;
    }
    if (clientX <= edgeGuardPx) {
      return true;
    }
    const viewportWidth = typeof globalThis.innerWidth === "number" && Number.isFinite(globalThis.innerWidth) && globalThis.innerWidth > 0 ? globalThis.innerWidth : null;
    if (viewportWidth !== null && clientX >= viewportWidth - edgeGuardPx) {
      return true;
    }
    return false;
  }
  function isTouchEdgeGesture(ev, edgeGuardPx) {
    if (ev.pointerType !== "touch") {
      return false;
    }
    return isClientXAtScreenEdge(ev.clientX, edgeGuardPx);
  }
  function handleInlineInputEditShortcuts(ev, input, setDraft) {
    const rawKey = typeof ev.key === "string" ? ev.key : "";
    const lower = rawKey.toLowerCase();
    const isCtrlEdit = Boolean(
      ev.ctrlKey && !ev.metaKey && !ev.altKey && (lower === "u" || lower === "w" || lower === "k")
    );
    const isAltForwardDelete = Boolean(
      ev.altKey && !ev.ctrlKey && !ev.metaKey && (lower === "d" || ev.code === "KeyD")
    );
    if (!isCtrlEdit && !isAltForwardDelete) {
      return false;
    }
    ev.preventDefault?.();
    ev.stopPropagation?.();
    const text = input.value ?? "";
    const cursor = typeof input.selectionStart === "number" && Number.isFinite(input.selectionStart) ? Math.max(0, Math.min(text.length, Math.trunc(input.selectionStart))) : text.length;
    const next = isAltForwardDelete ? deleteWordAfterCursor(text, cursor) : lower === "u" ? deleteToLineStart(text, cursor) : lower === "k" ? deleteToLineEnd(text, cursor) : deleteWordBeforeCursor(text, cursor);
    setDraft(next.text);
    input.value = next.text;
    if (typeof input.setSelectionRange === "function") {
      try {
        input.setSelectionRange(next.cursor, next.cursor);
      } catch {
      }
    }
    return true;
  }
  function normalizeDomKeyEvent(ev) {
    const rawKey = typeof ev.key === "string" ? ev.key : "";
    return {
      key: rawKey === " " ? "Space" : rawKey,
      ctrl: Boolean(ev.ctrlKey),
      alt: Boolean(ev.altKey),
      meta: Boolean(ev.metaKey),
      shift: Boolean(ev.shiftKey)
    };
  }
  function isPrintableDomKey(ev) {
    if (ev.ctrlKey || ev.metaKey || ev.altKey) {
      return false;
    }
    return typeof ev.key === "string" && ev.key.length === 1;
  }
  function getAltPhaseShortcut(ev) {
    if (!ev.altKey || ev.ctrlKey || ev.metaKey) {
      return null;
    }
    if (ev.key === "1" || ev.code === "Digit1") {
      return "dump";
    }
    if (ev.key === "2" || ev.code === "Digit2") {
      return "triage";
    }
    if (ev.key === "3" || ev.code === "Digit3") {
      return "agenda";
    }
    return null;
  }
  function createDomElement(doc, tag, className, text, attrs) {
    const node = doc.createElement(tag);
    if (className) {
      node.className = className;
    }
    if (text !== void 0) {
      node.textContent = text;
    }
    if (attrs) {
      for (const [key, value] of Object.entries(attrs)) {
        node.setAttribute(key, value);
      }
    }
    return node;
  }
  function createDomButton(doc, isDisposed, label, className, action, onClick, options = {}) {
    const btn = createDomElement(doc, "button", className, label, {
      "data-action": action,
      ...options.extraAttrs
    });
    btn.type = "button";
    btn.disabled = Boolean(options.disabled);
    if (options.title) {
      btn.title = options.title;
    }
    btn.addEventListener("click", (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      if (!btn.disabled && !isDisposed()) {
        onClick(ev);
      }
    });
    return btn;
  }
  function createDomKeyedAction(doc, isDisposed, shortcut, label, className, action, onClick) {
    const btn = createDomElement(doc, "button", className, void 0, { "data-action": action });
    btn.type = "button";
    btn.appendChild(createDomElement(doc, "kbd", "sns-kbd", shortcut));
    btn.appendChild(createDomElement(doc, "span", void 0, label));
    btn.addEventListener("click", (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      if (!isDisposed()) {
        onClick();
      }
    });
    return btn;
  }
  function safeSetPointerCapture(el, pointerId) {
    try {
      el.setPointerCapture?.(pointerId);
    } catch {
    }
  }
  function safeReleasePointerCapture(el, pointerId) {
    try {
      el.releasePointerCapture?.(pointerId);
    } catch {
    }
  }
  function arePendingTriagePromptsEqual(a, b) {
    if (a === b) {
      return true;
    }
    if (a === null || b === null) {
      return false;
    }
    if (a.baselineCount !== b.baselineCount || a.newCount !== b.newCount || a.baselineNowIds.length !== b.baselineNowIds.length || a.newNowIds.length !== b.newNowIds.length) {
      return false;
    }
    for (let i = 0; i < a.baselineNowIds.length; i++) {
      if (a.baselineNowIds[i] !== b.baselineNowIds[i]) {
        return false;
      }
    }
    for (let i = 0; i < a.newNowIds.length; i++) {
      if (a.newNowIds[i] !== b.newNowIds[i]) {
        return false;
      }
    }
    return true;
  }

  // src/obsidian/views/keyboard.ts
  var HALF_PAGE_STEP = 10;
  function matchesDomAction(host, ev, action) {
    return matchesControlAction(normalizeDomKeyEvent(ev), host.keybindings, action);
  }
  function handleRendererKeyDown(host, ev) {
    if (host.disposed) {
      return;
    }
    if (!ev || typeof ev.key !== "string") {
      return;
    }
    if (isEditableTarget(ev.target)) {
      return;
    }
    const key = ev.key;
    const mod = Boolean(ev.ctrlKey || ev.metaKey);
    const targetTag = typeof ev.target?.tagName === "string" ? ev.target.tagName.toUpperCase() : void 0;
    if ((targetTag === "BUTTON" || targetTag === "A") && !mod && !ev.altKey && (key === "Enter" || key === " ")) {
      return;
    }
    const snapshot = host.viewModel.getSnapshot();
    if (host.helpOpen) {
      const dialog = host.dom.helpDialogEl;
      if (!mod && !ev.altKey && (key === "Escape" || key === "q") || matchesDomAction(host, ev, "overlay.help")) {
        ev.preventDefault();
        host.toggleHelpOverlay(snapshot);
      } else if (dialog && typeof dialog.scrollTop === "number") {
        if (matchesDomAction(host, ev, "nav.down")) {
          ev.preventDefault();
          dialog.scrollTop += 48;
        } else if (matchesDomAction(host, ev, "nav.up")) {
          ev.preventDefault();
          dialog.scrollTop = Math.max(0, dialog.scrollTop - 48);
        } else if (matchesDomAction(host, ev, "nav.halfPageDown")) {
          ev.preventDefault();
          dialog.scrollTop += 180;
        } else if (matchesDomAction(host, ev, "nav.halfPageUp")) {
          ev.preventDefault();
          dialog.scrollTop = Math.max(0, dialog.scrollTop - 180);
        } else if (matchesDomAction(host, ev, "nav.top")) {
          ev.preventDefault();
          dialog.scrollTop = 0;
        } else if (matchesDomAction(host, ev, "nav.bottom")) {
          ev.preventDefault();
          dialog.scrollTop = dialog.scrollHeight ?? 1e4;
        }
      }
      return;
    }
    const isDumpInsertVisible = snapshot.phase === "dump" && !host.dumpNormalMode && !host.laterDrawerOpen && !host.helpOpen;
    if (mod && key.toLowerCase() === "z") {
      ev.preventDefault();
      const canRun = ev.shiftKey ? snapshot.canRedo : snapshot.canUndo;
      if (canRun) {
        host.pendingFocusTarget = isDumpInsertVisible ? "dump" : "root";
      }
      host.runAsync(() => ev.shiftKey ? host.viewModel.redo() : host.viewModel.undo());
      return;
    }
    if (matchesDomAction(host, ev, "history.redo")) {
      ev.preventDefault();
      if (snapshot.canRedo) {
        host.pendingFocusTarget = isDumpInsertVisible ? "dump" : "root";
      }
      host.runAsync(() => host.viewModel.redo());
      return;
    }
    if (snapshot.pendingTriagePrompt && !snapshot.activeSubAgendaParentId && !host.laterDrawerOpen) {
      if (!mod && !ev.altKey) {
        const lower = key.toLowerCase();
        const choice = lower === "r" || lower === "t" ? "replace" : lower === "n" ? "replace-no-snapshot" : lower === "a" || key === "Enter" || key === "Escape" ? "append" : null;
        if (choice) {
          ev.preventDefault();
          host.pendingFocusTarget = "root";
          host.runAsync(() => host.viewModel.commitTriageChoice(choice));
          return;
        }
      }
    }
    if (ev.ctrlKey && !ev.metaKey && !ev.altKey && key.toLowerCase() === "d" && snapshot.phase === "dump" && !host.laterDrawerOpen) {
      ev.preventDefault();
      host.dumpNormalMode = false;
      host.pendingFocusTarget = "root";
      host.runAsync(() => host.viewModel.finishDump());
      return;
    }
    if (host.laterDrawerOpen || snapshot.phase === "agenda") {
      if (matchesDomAction(host, ev, "nav.halfPageDown")) {
        ev.preventDefault();
        if (host.laterDrawerOpen) {
          host.selectLaterAt(host.laterSelectedIndex + HALF_PAGE_STEP, snapshot);
        } else {
          host.selectSlotAt(host.selectedIndex + HALF_PAGE_STEP, snapshot);
        }
        return;
      }
      if (matchesDomAction(host, ev, "nav.halfPageUp")) {
        ev.preventDefault();
        if (host.laterDrawerOpen) {
          host.selectLaterAt(host.laterSelectedIndex - HALF_PAGE_STEP, snapshot);
        } else {
          host.selectSlotAt(host.selectedIndex - HALF_PAGE_STEP, snapshot);
        }
        return;
      }
    }
    const altPhase = getAltPhaseShortcut(ev);
    if (altPhase && !host.helpOpen) {
      ev.preventDefault();
      host.switchToPhase(altPhase);
      return;
    }
    if (!host.hasOpenInlineEditor()) {
      if (matchesDomAction(host, ev, "phase.prev")) {
        ev.preventDefault();
        host.cyclePhase(snapshot.phase, -1);
        return;
      }
      if (matchesDomAction(host, ev, "phase.next")) {
        ev.preventDefault();
        host.cyclePhase(snapshot.phase, 1);
        return;
      }
    }
    const isCustomBound = (action) => matchesDomAction(host, ev, action);
    if (isCustomBound("overlay.help")) {
      ev.preventDefault();
      host.toggleHelpOverlay(snapshot);
      return;
    }
    if (isCustomBound("phase.dump")) {
      ev.preventDefault();
      if (snapshot.phase === "dump" && !host.laterDrawerOpen && host.dumpNormalMode) {
        host.setDumpNormalMode(false, snapshot);
        host.dom.dumpInputEl?.focus?.();
        return;
      }
      host.switchToPhase("dump");
      return;
    }
    if (isCustomBound("phase.triage")) {
      ev.preventDefault();
      host.switchToPhase("triage");
      return;
    }
    if (isCustomBound("phase.agenda")) {
      ev.preventDefault();
      host.switchToPhase("agenda");
      return;
    }
    if (isCustomBound("history.undo")) {
      ev.preventDefault();
      if (snapshot.canUndo) {
        host.pendingFocusTarget = isDumpInsertVisible ? "dump" : "root";
      }
      host.runAsync(() => host.viewModel.undo());
      return;
    }
    if (isCustomBound("workspace.reload")) {
      ev.preventDefault();
      host.pendingFocusTarget = isDumpInsertVisible ? "dump" : "root";
      host.runAsync(() => host.viewModel.reloadFromVault());
      return;
    }
    if (isCustomBound("drawer.later")) {
      ev.preventDefault();
      host.toggleLaterDrawer(snapshot);
      return;
    }
    if (isCustomBound("agenda.export") && host.onExportAgenda) {
      ev.preventDefault();
      host.runAsync(async () => host.onExportAgenda());
      return;
    }
    if (host.onLoadFile && !host.hasOpenInlineEditor()) {
      if (isCustomBound("agenda.loadFile")) {
        ev.preventDefault();
        host.runAsync(async () => host.onLoadFile("agenda"));
        return;
      }
      if (isCustomBound("triage.loadFile")) {
        ev.preventDefault();
        host.runAsync(async () => host.onLoadFile("triage"));
        return;
      }
    }
    if (isCustomBound("agenda.clearDone") && snapshot.phase === "agenda" && !host.laterDrawerOpen) {
      ev.preventDefault();
      const hasDone = snapshot.hiddenDoneCount > 0 || snapshot.timeline.some((s) => s.kind === "task" && s.task.status === "done");
      if (hasDone) {
        host.pendingFocusTarget = "root";
      }
      host.runAsync(() => host.viewModel.clearDoneFromAgenda());
      return;
    }
    if (isCustomBound("agenda.toggleHideDone") && snapshot.phase === "agenda" && !host.laterDrawerOpen) {
      ev.preventDefault();
      host.pendingFocusTarget = "root";
      host.viewModel.toggleHideDone();
      return;
    }
    if (isCustomBound("agenda.toggleArrangeMode") && snapshot.phase === "agenda" && !host.laterDrawerOpen) {
      ev.preventDefault();
      host.pendingFocusTarget = "root";
      host.viewModel.toggleArrangeMode();
      return;
    }
    if (host.laterDrawerOpen) {
      if (isCustomBound("task.quickAdd")) {
        ev.preventDefault();
        host.openAppendEditor(snapshot);
        return;
      }
      handleLaterKeyDown(host, ev, snapshot);
      return;
    }
    if (isCustomBound("task.quickAdd") && snapshot.phase !== "dump") {
      ev.preventDefault();
      host.openAppendEditor(snapshot);
      return;
    }
    if (snapshot.phase === "dump") {
      if (mod || ev.altKey) {
        return;
      }
      if (key === "Escape" && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
        ev.preventDefault();
        host.dumpNormalMode = false;
        host.pendingFocusTarget = "root";
        host.runAsync(() => host.viewModel.finishDump());
      } else if (key === "i" || key === "a" || key === "I" || key === "A" || key === "Enter") {
        ev.preventDefault();
        host.setDumpNormalMode(false, snapshot);
        if (host.dom.dumpInputEl && host.dom.dumpInputEl.isConnected !== false) {
          host.dom.dumpInputEl.focus?.();
          if ((key === "I" || key === "A") && typeof host.dom.dumpInputEl.setSelectionRange === "function") {
            const pos = key === "I" ? 0 : (host.dom.dumpInputEl.value ?? "").length;
            try {
              host.dom.dumpInputEl.setSelectionRange(pos, pos);
            } catch {
            }
          }
        } else {
          host.pendingFocusTarget = "dump";
          host.renderSnapshot(snapshot);
        }
      }
      return;
    }
    if (snapshot.phase === "triage") {
      handleTriageKeyDown(host, ev, snapshot);
      return;
    }
    handleAgendaKeyDown(host, ev, snapshot);
  }
  function handleLaterKeyDown(host, ev, snapshot) {
    const key = ev.key;
    const tasks = snapshot.laterTasks;
    if (key === "Escape" && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
      ev.preventDefault();
      if (host.searchQuery.length > 0) {
        host.searchQuery = "";
        host.pendingFocusTarget = "root";
        host.renderSnapshot(snapshot);
        return;
      }
      if (host.inspectorOpen) {
        host.toggleInspector(snapshot);
        return;
      }
      host.toggleLaterDrawer(snapshot);
      return;
    }
    if (matchesDomAction(host, ev, "task.inspect")) {
      ev.preventDefault();
      host.toggleInspector(snapshot);
      return;
    }
    if (matchesDomAction(host, ev, "view.search")) {
      ev.preventDefault();
      host.openSearchEditor();
      return;
    }
    if (matchesDomAction(host, ev, "view.searchNext") && host.searchQuery.length > 0) {
      ev.preventDefault();
      host.jumpToSearchMatch(snapshot, 1, false);
      return;
    }
    if (matchesDomAction(host, ev, "view.searchPrev") && host.searchQuery.length > 0) {
      ev.preventDefault();
      host.jumpToSearchMatch(snapshot, -1, false);
      return;
    }
    if (matchesDomAction(host, ev, "nav.down")) {
      ev.preventDefault();
      host.selectLaterAt(host.laterSelectedIndex + 1, snapshot);
      return;
    }
    if (matchesDomAction(host, ev, "nav.up")) {
      ev.preventDefault();
      host.selectLaterAt(host.laterSelectedIndex - 1, snapshot);
      return;
    }
    if (matchesDomAction(host, ev, "nav.top")) {
      ev.preventDefault();
      host.selectLaterAt(0, snapshot);
      return;
    }
    if (matchesDomAction(host, ev, "nav.bottom")) {
      ev.preventDefault();
      host.selectLaterAt(tasks.length - 1, snapshot);
      return;
    }
    const selected = tasks[host.laterSelectedIndex];
    if (!selected) {
      return;
    }
    if (matchesDomAction(host, ev, "task.promote")) {
      ev.preventDefault();
      host.pendingFocusTarget = "root";
      host.runAsync(() => host.viewModel.promoteToNow(selected.id));
      return;
    }
    if (matchesDomAction(host, ev, "agenda.remove")) {
      ev.preventDefault();
      host.pendingFocusTarget = "root";
      host.runAsync(() => host.viewModel.removeFromLater(selected.id));
      return;
    }
    if (matchesDomAction(host, ev, "task.done")) {
      ev.preventDefault();
      host.pendingFocusTarget = "root";
      host.runAsync(() => host.viewModel.setTaskStatus(selected.id, "done"));
      return;
    }
    if (matchesDomAction(host, ev, "task.durationUp")) {
      ev.preventDefault();
      if (stepDurationUp(selected.duration) !== selected.duration) {
        host.pendingFocusTarget = "root";
      }
      host.runAsync(() => host.viewModel.stepDuration(selected.id, "up"));
      return;
    }
    if (matchesDomAction(host, ev, "task.durationDown")) {
      ev.preventDefault();
      if (stepDurationDown(selected.duration) !== selected.duration) {
        host.pendingFocusTarget = "root";
      }
      host.runAsync(() => host.viewModel.stepDuration(selected.id, "down"));
      return;
    }
    if (matchesDomAction(host, ev, "task.toggleStone")) {
      ev.preventDefault();
      if (selected.anchored) {
        host.pendingFocusTarget = "root";
        host.runAsync(() => host.viewModel.unanchorStone(selected.id));
      } else {
        const promoteKey = formatActionKeyLabel(host.keybindings, "task.promote", 1);
        host.viewModel.setTransientStatus(
          `Promote to Now (${promoteKey}) to anchor as a Stone on the timeline.`
        );
      }
      return;
    }
    if (matchesDomAction(host, ev, "task.setStoneTime")) {
      ev.preventDefault();
      const promoteKey = formatActionKeyLabel(host.keybindings, "task.promote", 1);
      host.viewModel.setTransientStatus(
        `Promote to Now (${promoteKey}) to schedule as a Stone on the timeline.`
      );
      return;
    }
    if (matchesDomAction(host, ev, "task.rename")) {
      ev.preventDefault();
      host.openRenameEditorForTask(selected, false);
      return;
    }
    if (matchesDomAction(host, ev, "task.openSubAgenda")) {
      ev.preventDefault();
      host.openSubAgenda(selected.id);
      return;
    }
    if (matchesDomAction(host, ev, "task.openEdit") && host.onOpenTask) {
      ev.preventDefault();
      host.runAsync(async () => host.onOpenTask(selected.id));
    }
  }
  function handleTriageKeyDown(host, ev, snapshot) {
    const key = ev.key;
    if (key === "Escape" && !ev.ctrlKey && !ev.metaKey && !ev.altKey && host.inspectorOpen) {
      ev.preventDefault();
      host.toggleInspector(snapshot);
      return;
    }
    if (matchesDomAction(host, ev, "task.inspect")) {
      ev.preventDefault();
      host.toggleInspector(snapshot);
      return;
    }
    if (matchesDomAction(host, ev, "triage.now")) {
      ev.preventDefault();
      if (snapshot.triageCard) {
        host.pendingFocusTarget = "root";
        host.runAsync(() => host.viewModel.triageDecision("now"));
      }
      return;
    }
    if (matchesDomAction(host, ev, "triage.later")) {
      ev.preventDefault();
      if (snapshot.triageCard) {
        host.pendingFocusTarget = "root";
        host.runAsync(() => host.viewModel.triageDecision("later"));
      }
      return;
    }
    if (matchesDomAction(host, ev, "triage.acceptAll")) {
      ev.preventDefault();
      host.pendingFocusTarget = "root";
      host.runAsync(() => host.viewModel.acceptAllTriage());
      return;
    }
    if (matchesDomAction(host, ev, "task.durationUp") && snapshot.triageCard) {
      ev.preventDefault();
      if (stepDurationUp(snapshot.triageCard.duration) !== snapshot.triageCard.duration) {
        host.pendingFocusTarget = "root";
      }
      host.runAsync(() => host.viewModel.stepDuration(snapshot.triageCard.id, "up"));
      return;
    }
    if (matchesDomAction(host, ev, "task.durationDown") && snapshot.triageCard) {
      ev.preventDefault();
      if (stepDurationDown(snapshot.triageCard.duration) !== snapshot.triageCard.duration) {
        host.pendingFocusTarget = "root";
      }
      host.runAsync(() => host.viewModel.stepDuration(snapshot.triageCard.id, "down"));
      return;
    }
    if (matchesDomAction(host, ev, "task.toggleStone") && snapshot.triageCard) {
      ev.preventDefault();
      if (snapshot.triageCard.anchored) {
        host.pendingFocusTarget = "root";
        host.runAsync(() => host.viewModel.unanchorStone(snapshot.triageCard.id));
      } else {
        const nowKey = formatActionKeyLabel(host.keybindings, "triage.now", 1);
        host.viewModel.setTransientStatus(
          `Send to Now (${nowKey}) to anchor as a Stone on the timeline.`
        );
      }
      return;
    }
    if (matchesDomAction(host, ev, "task.setStoneTime") && snapshot.triageCard) {
      ev.preventDefault();
      const nowKey = formatActionKeyLabel(host.keybindings, "triage.now", 1);
      host.viewModel.setTransientStatus(
        `Send to Now (${nowKey}) to schedule as a Stone on the timeline.`
      );
      return;
    }
    if (matchesDomAction(host, ev, "task.done") && snapshot.triageCard) {
      ev.preventDefault();
      host.pendingFocusTarget = "root";
      host.runAsync(() => host.viewModel.setTaskStatus(snapshot.triageCard.id, "done"));
      return;
    }
    if (matchesDomAction(host, ev, "task.rename") && snapshot.triageCard) {
      ev.preventDefault();
      host.openRenameEditorForTask(snapshot.triageCard, false);
      return;
    }
    if (matchesDomAction(host, ev, "task.openSubAgenda") && snapshot.triageCard) {
      ev.preventDefault();
      host.openSubAgenda(snapshot.triageCard.id);
      return;
    }
    if (key === "Enter" && !ev.ctrlKey && !ev.metaKey && !ev.altKey && !snapshot.triageCard) {
      ev.preventDefault();
      host.switchToPhase("agenda");
      return;
    }
    if (matchesDomAction(host, ev, "task.openEdit") && key !== "Enter" && snapshot.triageCard && host.onOpenTask) {
      ev.preventDefault();
      host.runAsync(async () => host.onOpenTask(snapshot.triageCard.id));
    }
  }
  function runArrangeGroupIntoTarget(host, childTaskIds, targetTaskId) {
    const prevSelectedKey = host.selectedSlotKey;
    host.selectedSlotKey = `task:${targetTaskId}`;
    host.pendingFocusTarget = "root";
    host.runAsync(async () => {
      const res = await host.viewModel.groupTasksIntoParent(childTaskIds, targetTaskId);
      if ((!res || res.groupedTaskIds.length === 0) && !host.disposed) {
        host.selectedSlotKey = prevSelectedKey;
        const fresh = host.viewModel.getSnapshot();
        const prevIdx = prevSelectedKey ? fresh.timeline.findIndex((s) => slotKey(s) === prevSelectedKey) : -1;
        if (prevIdx !== -1) {
          host.selectSlotAt(prevIdx, fresh);
        }
      }
    });
  }
  function handleAgendaKeyDown(host, ev, snapshot) {
    const key = ev.key;
    const timeline = snapshot.timeline;
    if (key === "Escape" && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
      if (host.searchQuery.length > 0) {
        ev.preventDefault();
        host.searchQuery = "";
        host.pendingFocusTarget = "root";
        host.renderSnapshot(snapshot);
        return;
      }
      if (snapshot.selectedTaskIds.length > 0) {
        ev.preventDefault();
        host.pendingFocusTarget = "root";
        host.viewModel.clearTaskSelection();
        return;
      }
      if (snapshot.arrangeMode) {
        ev.preventDefault();
        host.pendingFocusTarget = "root";
        host.viewModel.setArrangeMode(false);
        return;
      }
      if (host.inspectorOpen) {
        ev.preventDefault();
        host.toggleInspector(snapshot);
        return;
      }
      if (snapshot.activeSubAgendaParentId) {
        ev.preventDefault();
        host.closeSubAgenda();
        return;
      }
    }
    if (matchesDomAction(host, ev, "task.inspect")) {
      ev.preventDefault();
      host.toggleInspector(snapshot);
      return;
    }
    if (matchesDomAction(host, ev, "subAgenda.back") && snapshot.activeSubAgendaParentId) {
      ev.preventDefault();
      host.closeSubAgenda();
      return;
    }
    if (matchesDomAction(host, ev, "view.search")) {
      ev.preventDefault();
      host.openSearchEditor();
      return;
    }
    if (matchesDomAction(host, ev, "view.searchNext") && host.searchQuery.length > 0) {
      ev.preventDefault();
      host.jumpToSearchMatch(snapshot, 1, false);
      return;
    }
    if (matchesDomAction(host, ev, "view.searchPrev") && host.searchQuery.length > 0) {
      ev.preventDefault();
      host.jumpToSearchMatch(snapshot, -1, false);
      return;
    }
    if (matchesDomAction(host, ev, "nav.down")) {
      ev.preventDefault();
      host.selectSlotAt(host.selectedIndex + 1, snapshot);
      return;
    }
    if (matchesDomAction(host, ev, "nav.up")) {
      ev.preventDefault();
      host.selectSlotAt(host.selectedIndex - 1, snapshot);
      return;
    }
    if (matchesDomAction(host, ev, "nav.top")) {
      ev.preventDefault();
      host.selectSlotAt(0, snapshot);
      return;
    }
    if (matchesDomAction(host, ev, "nav.bottom")) {
      ev.preventDefault();
      host.selectSlotAt(timeline.length - 1, snapshot);
      return;
    }
    const selected = timeline[host.selectedIndex];
    if (snapshot.arrangeMode && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
      const isRight = key === "ArrowRight" || key === "l";
      const isLeft = key === "ArrowLeft" || key === "h";
      const isEnter = key === "Enter";
      if ((isRight || isEnter) && snapshot.selectedTaskIds.length > 0) {
        ev.preventDefault();
        const groupKey = formatActionKeyLabel(host.keybindings, "task.group", 1);
        if (selected?.kind !== "task") {
          host.viewModel.setTransientStatus(
            `Move cursor to an unmarked task to group, or press ${groupKey}.`,
            "error"
          );
          return;
        }
        if (snapshot.selectedTaskIds.includes(selected.task.id)) {
          host.viewModel.setTransientStatus(
            `Cannot group into a marked task \u2014 move to another task or press ${groupKey}.`,
            "error"
          );
          return;
        }
        if (isExternalTask(selected.task)) {
          host.viewModel.setTransientStatus(
            `Read-only external note "${selected.task.title}" cannot be used as a Sub-Agenda group \u2014 move to an editable task or press ${groupKey}.`,
            "error"
          );
          return;
        }
        runArrangeGroupIntoTarget(host, snapshot.selectedTaskIds, selected.task.id);
        return;
      }
      if (isRight && snapshot.selectedTaskIds.length === 0 && selected?.kind === "task") {
        ev.preventDefault();
        const groupKey = formatActionKeyLabel(host.keybindings, "task.group", 1);
        let prevTask = null;
        for (let i = host.selectedIndex - 1; i >= 0; i--) {
          const candidate = timeline[i];
          if (candidate?.kind === "task") {
            prevTask = candidate;
            break;
          }
        }
        if (prevTask?.kind !== "task") {
          host.viewModel.setTransientStatus(
            `No task above to nest into (press ${groupKey} to choose or create a group).`
          );
          return;
        }
        if (isExternalTask(prevTask.task)) {
          host.viewModel.setTransientStatus(
            `Read-only external note "${prevTask.task.title}" cannot be used as a Sub-Agenda group (press ${groupKey} to choose or create a group).`,
            "error"
          );
          return;
        }
        runArrangeGroupIntoTarget(host, [selected.task.id], prevTask.task.id);
        return;
      }
      if (isLeft) {
        ev.preventDefault();
        if (!snapshot.activeSubAgendaParentId) {
          host.viewModel.setTransientStatus("Already at root Agenda.");
          return;
        }
        const batch = snapshot.selectedTaskIds.length > 0 ? snapshot.selectedTaskIds : selected?.kind === "task" ? [selected.task.id] : [];
        if (batch.length > 0) {
          host.pendingFocusTarget = "root";
          host.runAsync(() => host.viewModel.elevateTasksUpOneLevel(batch));
        }
        return;
      }
    }
    if (matchesDomAction(host, ev, "agenda.toggleSelect")) {
      ev.preventDefault();
      if (selected?.kind === "task") {
        const wasMarked = snapshot.selectedTaskIds.includes(selected.task.id);
        if (!wasMarked && host.selectedIndex < timeline.length - 1) {
          host.selectedIndex++;
          const nextSlot = timeline[host.selectedIndex];
          host.selectedSlotKey = nextSlot ? slotKey(nextSlot) : null;
        } else {
          host.selectedSlotKey = slotKey(selected);
        }
        host.pendingFocusTarget = "root";
        host.viewModel.toggleTaskSelection(selected.task.id);
      }
      return;
    }
    if (matchesDomAction(host, ev, "task.group")) {
      ev.preventDefault();
      const batch = snapshot.selectedTaskIds.length > 0 ? snapshot.selectedTaskIds : selected?.kind === "task" ? [selected.task.id] : [];
      if (batch.length === 0) {
        host.viewModel.setTransientStatus("Select or mark a task to group into a sub-agenda.");
        return;
      }
      host.openGroupEditor(batch, snapshot);
      return;
    }
    if (matchesDomAction(host, ev, "task.elevate")) {
      ev.preventDefault();
      if (snapshot.activeSubAgendaParentId) {
        const batch = snapshot.selectedTaskIds.length > 0 ? snapshot.selectedTaskIds : selected?.kind === "task" ? [selected.task.id] : [];
        if (batch.length === 0) {
          host.viewModel.setTransientStatus("Select or mark a subtask to elevate.");
          return;
        }
        host.pendingFocusTarget = "root";
        host.runAsync(() => host.viewModel.elevateTasksUpOneLevel(batch));
        return;
      }
      if (snapshot.selectedTaskIds.length === 0 && selected?.kind === "task") {
        host.selectedSlotKey = `task:${selected.task.id}`;
        host.pendingFocusTarget = "root";
        host.runAsync(() => host.viewModel.ungroupParentTask(selected.task.id));
        return;
      }
      host.viewModel.setTransientStatus(
        "Open a sub-agenda to elevate tasks, or highlight a parent task to ungroup."
      );
      return;
    }
    if (matchesDomAction(host, ev, "task.elevateToRoot")) {
      ev.preventDefault();
      if (!snapshot.activeSubAgendaParentId) {
        host.viewModel.setTransientStatus("Already at root Agenda.");
        return;
      }
      const batch = snapshot.selectedTaskIds.length > 0 ? snapshot.selectedTaskIds : selected?.kind === "task" ? [selected.task.id] : [];
      if (batch.length === 0) {
        host.viewModel.setTransientStatus("Select or mark a subtask to elevate to root Agenda.");
        return;
      }
      host.pendingFocusTarget = "root";
      host.runAsync(() => host.viewModel.elevateTasksToRootTop(batch));
      return;
    }
    if (!selected) {
      return;
    }
    if (selected.kind === "ghost") {
      if (matchesDomAction(host, ev, "ghost.materialize")) {
        ev.preventDefault();
        host.openGhostEditor(selected);
      } else if (matchesDomAction(host, ev, "task.reorderDown") || matchesDomAction(host, ev, "task.reorderUp") || matchesDomAction(host, ev, "task.durationUp") || matchesDomAction(host, ev, "task.durationDown") || matchesDomAction(host, ev, "task.toggleStone") || matchesDomAction(host, ev, "task.setStoneTime") || matchesDomAction(host, ev, "task.done") || matchesDomAction(host, ev, "task.defer") || matchesDomAction(host, ev, "agenda.remove") || matchesDomAction(host, ev, "task.rename") || matchesDomAction(host, ev, "task.openEdit") || matchesDomAction(host, ev, "task.openSubAgenda")) {
        ev.preventDefault();
        const fillKeys = formatActionKeyLabel(host.keybindings, "ghost.materialize", 2, " or ");
        host.viewModel.setTransientStatus(
          `Ghost slot is ephemeral \u2014 press ${fillKeys} to materialize it.`
        );
      }
      return;
    }
    const task = selected.task;
    const canReorder = (delta) => {
      if (!snapshot.activeSubAgendaParentId) {
        return canReorderLiquidTask(host.viewModel.engine.state, task.id, delta);
      }
      const engineState = host.viewModel.engine.state;
      const parentId = snapshot.activeSubAgendaParentId;
      const parent = Object.prototype.hasOwnProperty.call(engineState.tasks, parentId) ? engineState.tasks[parentId] : void 0;
      if (!parent) {
        return false;
      }
      const { taskMap, linkIndex } = host.getStateLookup();
      const directIds = getDirectLinkedTaskIds(parent, taskMap, { includeDone: true, linkIndex });
      return canReorderSubAgendaLiquidTask(engineState, parentId, task.id, delta, directIds);
    };
    if (matchesDomAction(host, ev, "task.reorderDown")) {
      ev.preventDefault();
      if (!selected.anchored && canReorder(1)) {
        host.selectedSlotKey = `task:${task.id}`;
        host.pendingFocusTarget = "root";
      }
      const stoneKeyLabels = {
        setStoneTimeKey: formatActionKeyLabel(host.keybindings, "task.setStoneTime", 1),
        toggleStoneKey: formatActionKeyLabel(host.keybindings, "task.toggleStone", 1)
      };
      host.runAsync(() => host.viewModel.reorderLiquid(task.id, 1, stoneKeyLabels));
      return;
    }
    if (matchesDomAction(host, ev, "task.reorderUp")) {
      ev.preventDefault();
      if (!selected.anchored && canReorder(-1)) {
        host.selectedSlotKey = `task:${task.id}`;
        host.pendingFocusTarget = "root";
      }
      const stoneKeyLabels = {
        setStoneTimeKey: formatActionKeyLabel(host.keybindings, "task.setStoneTime", 1),
        toggleStoneKey: formatActionKeyLabel(host.keybindings, "task.toggleStone", 1)
      };
      host.runAsync(() => host.viewModel.reorderLiquid(task.id, -1, stoneKeyLabels));
      return;
    }
    if (matchesDomAction(host, ev, "task.durationUp")) {
      ev.preventDefault();
      if (stepDurationUp(task.duration) !== task.duration) {
        host.selectedSlotKey = `task:${task.id}`;
        host.pendingFocusTarget = "root";
      }
      host.runAsync(() => host.viewModel.stepDuration(task.id, "up"));
      return;
    }
    if (matchesDomAction(host, ev, "task.durationDown")) {
      ev.preventDefault();
      if (stepDurationDown(task.duration) !== task.duration) {
        host.selectedSlotKey = `task:${task.id}`;
        host.pendingFocusTarget = "root";
      }
      host.runAsync(() => host.viewModel.stepDuration(task.id, "down"));
      return;
    }
    if (matchesDomAction(host, ev, "task.setStoneTime")) {
      ev.preventDefault();
      host.openAnchorEditor(selected);
      return;
    }
    if (matchesDomAction(host, ev, "task.toggleStone")) {
      ev.preventDefault();
      host.selectedSlotKey = `task:${task.id}`;
      host.pendingFocusTarget = "root";
      if (selected.anchored) {
        host.runAsync(() => host.viewModel.unanchorStone(task.id));
      } else {
        host.runAsync(() => host.viewModel.anchorStoneAtCurrentPosition(task.id));
      }
      return;
    }
    if (matchesDomAction(host, ev, "task.rename")) {
      ev.preventDefault();
      host.openRenameEditor(selected);
      return;
    }
    if (matchesDomAction(host, ev, "task.done")) {
      ev.preventDefault();
      const nextStatus = task.status === "done" ? "todo" : "done";
      host.selectedSlotKey = `task:${task.id}`;
      host.pendingFocusTarget = "root";
      host.runAsync(() => host.viewModel.setTaskStatus(task.id, nextStatus));
      return;
    }
    if (matchesDomAction(host, ev, "agenda.remove")) {
      ev.preventDefault();
      host.selectedSlotKey = null;
      host.pendingFocusTarget = "root";
      host.runAsync(() => host.viewModel.removeFromAgenda(task.id));
      return;
    }
    if (matchesDomAction(host, ev, "task.defer")) {
      ev.preventDefault();
      if (task.status !== "done" && host.viewModel.engine.state.nowOrder.includes(task.id)) {
        host.selectedSlotKey = null;
        host.pendingFocusTarget = "root";
      }
      const backKey = formatActionKeyLabel(host.keybindings, "subAgenda.back", 1);
      host.runAsync(() => host.viewModel.deferToLater(task.id, backKey));
      return;
    }
    if (matchesDomAction(host, ev, "task.openSubAgenda")) {
      ev.preventDefault();
      host.openSubAgenda(task.id);
      return;
    }
    if (matchesDomAction(host, ev, "task.openEdit")) {
      if (host.onOpenTask) {
        ev.preventDefault();
        host.runAsync(async () => host.onOpenTask(task.id));
      }
    }
  }

  // src/obsidian/views/phase-agenda.ts
  function updateAgendaClockInPlace(dom, snapshot) {
    if (dom.slotCardEls.length === 0 && snapshot.timeline.length === 0) {
      if (dom.clockEl && dom.clockEl.textContent !== snapshot.nowFormatted) {
        dom.clockEl.textContent = snapshot.nowFormatted;
      }
      return true;
    }
    if (dom.slotCardEls.length === 0 || dom.slotCardEls.length !== snapshot.timeline.length || dom.slotTimeEls.length !== snapshot.timeline.length || dom.slotDurationEls.length !== snapshot.timeline.length || dom.slotGhostLabelEls.length !== snapshot.timeline.length || dom.renderedSlotKeys.length !== snapshot.timeline.length || dom.renderedSlotDurations.length !== snapshot.timeline.length) {
      return false;
    }
    for (let i = 0; i < snapshot.timeline.length; i++) {
      const slot = snapshot.timeline[i];
      if (slotKey(slot) !== dom.renderedSlotKeys[i]) {
        return false;
      }
      if (slot.kind === "task" && slot.rollupDurationMinutes !== dom.renderedSlotDurations[i]) {
        return false;
      }
      if (slot.kind === "task" && dom.slotCardEls[i]?.classList.contains("is-done") !== (slot.task.status === "done")) {
        return false;
      }
    }
    if (dom.clockEl && dom.clockEl.textContent !== snapshot.nowFormatted) {
      dom.clockEl.textContent = snapshot.nowFormatted;
    }
    for (let i = 0; i < snapshot.timeline.length; i++) {
      const slot = snapshot.timeline[i];
      const nextTime = slot.startFormatted;
      const timeEl = dom.slotTimeEls[i];
      if (timeEl.textContent !== nextTime) {
        timeEl.textContent = nextTime;
      }
      if (slot.kind === "ghost" && slot.durationMinutes !== dom.renderedSlotDurations[i]) {
        dom.renderedSlotDurations[i] = slot.durationMinutes;
        const ghostLabelEl = dom.slotGhostLabelEls[i];
        if (ghostLabelEl) {
          ghostLabelEl.textContent = `${formatDuration(slot.durationMinutes)} gap`;
        }
        const durationEl = dom.slotDurationEls[i];
        durationEl.textContent = formatDuration(slot.durationMinutes);
      }
    }
    return true;
  }
  function renderAgendaPhase(host, snapshot, focusTargets) {
    const section = host.el("div", "sns-agenda-section", void 0, { "data-role": "agenda-view" });
    const k = (action, maxSpecs = 1) => formatActionKeyLabel(host.keybindings, action, maxSpecs, " / ");
    if (snapshot.pendingTriagePrompt && !snapshot.activeSubAgendaParentId) {
      const prompt = snapshot.pendingTriagePrompt;
      const banner = host.el("div", "sns-triage-prompt-banner", void 0, {
        "data-role": "triage-prompt-banner"
      });
      host.dom.triagePromptBannerEl = banner;
      const message = host.el(
        "div",
        "sns-triage-prompt-msg",
        prompt.sourceLabel ? `Agenda has ${prompt.baselineCount} item(s). Replace with ${prompt.newCount} item(s) from "${prompt.sourceLabel}" (saves snapshot) or append?` : `Agenda has ${prompt.baselineCount} item(s). Replace with ${prompt.newCount} newly triaged item(s) (saves snapshot) or append?`
      );
      banner.appendChild(message);
      const btnGroup = host.el("div", "sns-triage-prompt-actions");
      const promptButtons = [];
      const promptSpecs = [
        {
          label: "Replace (save snapshot)",
          cls: "sns-ghost-btn is-destructive",
          role: "triage-prompt-replace",
          choice: "replace",
          title: "Replace existing Agenda and export timestamped snapshot (agenda-YYYY-MM-DD-HH-mm-ss.md) (R)"
        },
        {
          label: "Replace (no export)",
          cls: "sns-ghost-btn is-destructive",
          role: "triage-prompt-replace-no-snapshot",
          choice: "replace-no-snapshot",
          title: "Replace existing Agenda without saving a snapshot (N)"
        },
        {
          label: "Append",
          cls: "sns-ghost-btn is-accent",
          role: "triage-prompt-append",
          choice: "append",
          title: "Append new items to existing Agenda (A / Enter)"
        }
      ];
      for (const spec of promptSpecs) {
        const btn = host.button(
          spec.label,
          spec.cls,
          spec.role,
          () => {
            for (const other of promptButtons) {
              other.disabled = true;
            }
            host.pendingFocusTarget = "root";
            host.runAsync(() => host.viewModel.commitTriageChoice(spec.choice));
          },
          { title: spec.title }
        );
        promptButtons.push(btn);
        btnGroup.appendChild(btn);
      }
      banner.appendChild(btnGroup);
      section.appendChild(banner);
    } else {
      host.dom.triagePromptBannerEl = null;
    }
    if (snapshot.subAgendaTrail.length > 0) {
      const bar = host.el("div", "sns-sub-agenda-bar", void 0, { "data-role": "sub-agenda-bar" });
      const backBtn = host.button(
        "\u2190 Back",
        "sns-ghost-btn sns-btn-compact",
        "sub-agenda-back",
        () => {
          host.closeSubAgenda();
        },
        { title: `Return to parent agenda (${k("subAgenda.back", 2)})` }
      );
      host.dom.subAgendaDropTargets.push({
        el: backBtn,
        targetDepth: snapshot.subAgendaTrail.length - 1
      });
      bar.appendChild(backBtn);
      const trail = host.el("div", "sns-sub-agenda-trail");
      const tr = createTranslator(void 0, host.viewModel.timeOptions.locale);
      const rootCrumb = host.button(
        tr("phase.agenda"),
        "sns-breadcrumb-btn",
        "sub-agenda-root",
        () => {
          host.jumpToSubAgendaDepth(0);
        },
        { title: "Return to root Agenda (or drop task here in Arrange mode to elevate to root)" }
      );
      host.dom.subAgendaDropTargets.push({ el: rootCrumb, targetDepth: 0 });
      trail.appendChild(rootCrumb);
      for (let i = 0; i < snapshot.subAgendaTrail.length; i++) {
        const crumb = snapshot.subAgendaTrail[i];
        trail.appendChild(host.el("span", "sns-breadcrumb-sep", "\u203A"));
        if (i === snapshot.subAgendaTrail.length - 1) {
          trail.appendChild(host.el("span", "sns-breadcrumb-current", crumb.title));
        } else {
          const depth = i + 1;
          const crumbBtn = host.button(
            crumb.title,
            "sns-breadcrumb-btn",
            "sub-agenda-jump",
            () => {
              host.jumpToSubAgendaDepth(depth);
            },
            {
              title: `Jump to ${crumb.title} (or drop task here in Arrange mode to elevate)`,
              extraAttrs: { "data-depth": String(depth) }
            }
          );
          host.dom.subAgendaDropTargets.push({ el: crumbBtn, targetDepth: depth });
          trail.appendChild(crumbBtn);
        }
      }
      bar.appendChild(trail);
      section.appendChild(bar);
    }
    if (snapshot.timeline.length === 0) {
      const emptyWrap = host.el("div", "sns-empty-state");
      if (snapshot.activeSubAgendaParentId) {
        emptyWrap.appendChild(
          host.el(
            "div",
            "sns-empty",
            snapshot.hiddenDoneCount > 0 ? `All ${snapshot.hiddenDoneCount} completed subtask(s) hidden.` : "No linked subtasks yet."
          )
        );
        if (snapshot.hiddenDoneCount > 0) {
          emptyWrap.appendChild(
            host.button(
              `Show done (${snapshot.hiddenDoneCount})`,
              "sns-ghost-btn is-accent",
              "agenda-show-done",
              () => {
                host.viewModel.toggleHideDone();
              },
              { title: `Show completed subtasks (${k("agenda.toggleHideDone")})` }
            )
          );
          if (host.onExportAgenda) {
            emptyWrap.appendChild(
              host.button(
                "Export .md",
                "sns-ghost-btn",
                "agenda-export",
                () => {
                  host.runAsync(async () => host.onExportAgenda());
                },
                { title: `Export sub-agenda to Markdown (${k("agenda.export")})` }
              )
            );
          }
        }
        emptyWrap.appendChild(
          host.button(
            "Add subtask",
            "sns-ghost-btn is-accent",
            "sub-agenda-add",
            () => {
              host.openAppendEditor(host.viewModel.getSnapshot());
            },
            { title: `Add linked subtask (${k("task.quickAdd")})` }
          )
        );
      } else {
        emptyWrap.appendChild(
          host.el(
            "div",
            "sns-empty",
            snapshot.hiddenDoneCount > 0 ? `All ${snapshot.hiddenDoneCount} completed task(s) hidden.` : "Stream is clear."
          )
        );
        if (snapshot.hiddenDoneCount > 0) {
          emptyWrap.appendChild(
            host.button(
              `Show done (${snapshot.hiddenDoneCount})`,
              "sns-ghost-btn is-accent",
              "agenda-show-done",
              () => {
                host.viewModel.toggleHideDone();
              },
              { title: `Show completed tasks (${k("agenda.toggleHideDone")})` }
            )
          );
        }
        emptyWrap.appendChild(
          host.button(
            "Capture a thought",
            "sns-ghost-btn is-accent",
            "phase-dump",
            () => {
              host.switchToPhase("dump");
            },
            { title: `Switch to Brain Dump (${k("phase.dump")})` }
          )
        );
        emptyWrap.appendChild(
          host.button(
            "+ Quick-add task",
            "sns-ghost-btn",
            "agenda-empty-add",
            () => {
              host.openAppendEditor(host.viewModel.getSnapshot());
            },
            { title: `Quick-add task (${k("task.quickAdd")})` }
          )
        );
        if (snapshot.hiddenDoneCount > 0 && host.onExportAgenda) {
          emptyWrap.appendChild(
            host.button(
              "Export .md",
              "sns-ghost-btn",
              "agenda-export",
              () => {
                host.runAsync(async () => host.onExportAgenda());
              },
              { title: `Export Agenda to Markdown (${k("agenda.export")})` }
            )
          );
        }
        if (host.onLoadFile) {
          emptyWrap.appendChild(
            host.button(
              "Load .md file\u2026",
              "sns-ghost-btn",
              "agenda-load-file",
              () => {
                host.runAsync(async () => host.onLoadFile("agenda"));
              },
              { title: `Load a Markdown file into Agenda (${k("agenda.loadFile")})` }
            )
          );
        }
      }
      section.appendChild(emptyWrap);
      return section;
    }
    const modeBar = host.el("div", "sns-agenda-mode-bar", void 0, {
      "data-role": "agenda-mode-bar"
    });
    modeBar.appendChild(
      host.button(
        snapshot.arrangeMode ? "Done arranging" : "Arrange",
        `sns-ghost-btn sns-btn-compact${snapshot.arrangeMode ? " is-active" : ""}`,
        "toggle-arrange-mode",
        () => {
          host.clearInlineEditors();
          host.pendingFocusTarget = "root";
          host.viewModel.toggleArrangeMode();
        },
        { title: `Toggle Arrange & Group mode (${k("agenda.toggleArrangeMode")})` }
      )
    );
    const markedCount = snapshot.selectedTaskIds.length;
    if (markedCount > 0) {
      const selActions = host.el("div", "sns-selection-actions", void 0, {
        "data-role": "selection-actions"
      });
      selActions.appendChild(
        host.button(
          `Group (${markedCount})\u2026`,
          "sns-ghost-btn sns-btn-compact is-accent",
          "group-selected",
          () => {
            const fresh = host.viewModel.getSnapshot();
            if (fresh.selectedTaskIds.length > 0) {
              host.openGroupEditor(fresh.selectedTaskIds, fresh);
            }
          },
          { title: `Group marked task(s) into a sub-agenda (${k("task.group")})` }
        )
      );
      if (snapshot.activeSubAgendaParentId) {
        selActions.appendChild(
          host.button(
            "\u2191 Up",
            "sns-ghost-btn sns-btn-compact",
            "elevate-selected",
            () => {
              host.clearInlineEditors();
              host.pendingFocusTarget = "root";
              const ids = host.viewModel.getSnapshot().selectedTaskIds;
              if (ids.length > 0) {
                host.runAsync(() => host.viewModel.elevateTasksUpOneLevel(ids));
              }
            },
            { title: `Elevate marked task(s) up one level (${k("task.elevate")})` }
          )
        );
        selActions.appendChild(
          host.button(
            "\u2912 Root",
            "sns-ghost-btn sns-btn-compact",
            "elevate-root-selected",
            () => {
              host.clearInlineEditors();
              host.pendingFocusTarget = "root";
              const ids = host.viewModel.getSnapshot().selectedTaskIds;
              if (ids.length > 0) {
                host.runAsync(() => host.viewModel.elevateTasksToRootTop(ids));
              }
            },
            { title: `Elevate marked task(s) to top of root Agenda (${k("task.elevateToRoot")})` }
          )
        );
      }
      selActions.appendChild(
        host.button(
          "Clear",
          "sns-ghost-btn sns-btn-compact",
          "clear-selection",
          () => {
            host.pendingFocusTarget = "root";
            host.viewModel.clearTaskSelection();
          },
          { title: "Clear marked selection (Esc)" }
        )
      );
      modeBar.appendChild(selActions);
    } else if (snapshot.arrangeMode) {
      modeBar.appendChild(
        host.el(
          "span",
          "sns-agenda-mode-hint",
          snapshot.activeSubAgendaParentId ? "Drag \u2261 to reorder, onto card to group, or breadcrumb to elevate" : "Drag \u2261 to reorder or onto card to group \xB7 Scroll on right"
        )
      );
    }
    section.appendChild(modeBar);
    const list = host.el("div", "sns-timeline-list", void 0, { "data-role": "timeline-list" });
    const nowOrderSet = new Set(host.viewModel.engine.state.nowOrder);
    const markedSet = new Set(snapshot.selectedTaskIds);
    const isSubAgenda = Boolean(snapshot.activeSubAgendaParentId);
    const subParentId = snapshot.activeSubAgendaParentId;
    const engineState = host.viewModel.engine.state;
    const subParentNode = isSubAgenda && subParentId && Object.prototype.hasOwnProperty.call(engineState.tasks, subParentId) ? engineState.tasks[subParentId] : void 0;
    let subDirectIds;
    if (subParentNode) {
      if (subParentNode.links.length > 0 || subParentNode.body !== void 0 && subParentNode.body.length > 0) {
        const { taskMap, linkIndex } = host.getStateLookup();
        subDirectIds = getDirectLinkedTaskIds(subParentNode, taskMap, {
          includeDone: true,
          linkIndex
        });
      } else {
        subDirectIds = [];
      }
    }
    for (let i = 0; i < snapshot.timeline.length; i++) {
      const slot = snapshot.timeline[i];
      const isSelected = !host.laterDrawerOpen && i === host.selectedIndex;
      let cardEl;
      if (slot.kind === "ghost") {
        cardEl = renderGhostCard(host, slot, i, isSelected, focusTargets);
      } else {
        const canMoveUp = !slot.anchored && (isSubAgenda && subParentId ? canReorderSubAgendaLiquidTask(engineState, subParentId, slot.task.id, -1, subDirectIds) : canReorderLiquidTask(engineState, slot.task.id, -1));
        const canMoveDown = !slot.anchored && (isSubAgenda && subParentId ? canReorderSubAgendaLiquidTask(engineState, subParentId, slot.task.id, 1, subDirectIds) : canReorderLiquidTask(engineState, slot.task.id, 1));
        cardEl = renderTaskCard(
          host,
          slot,
          i,
          isSelected,
          {
            canMoveUp,
            canMoveDown,
            inRootNowOrder: nowOrderSet.has(slot.task.id),
            isSubAgenda,
            arrangeMode: snapshot.arrangeMode,
            isMarked: markedSet.has(slot.task.id),
            hasAnyMarked: markedSet.size > 0
          },
          focusTargets
        );
      }
      host.dom.slotCardEls.push(cardEl);
      host.dom.renderedSlotKeys.push(slotKey(slot));
      host.dom.renderedSlotDurations.push(
        slot.kind === "ghost" ? slot.durationMinutes : slot.rollupDurationMinutes
      );
      list.appendChild(cardEl);
    }
    section.appendChild(list);
    const addWrap = host.el("div", "sns-agenda-add-wrap");
    addWrap.appendChild(
      host.button(
        "+ Quick-add task",
        "sns-ghost-btn sns-agenda-add-btn",
        "agenda-quick-add",
        () => {
          host.openAppendEditor(host.viewModel.getSnapshot());
        },
        { title: `Quick-add task (${k("task.quickAdd")})` }
      )
    );
    if (host.onExportAgenda) {
      addWrap.appendChild(
        host.button(
          "Export .md",
          "sns-ghost-btn sns-agenda-add-btn",
          "agenda-export",
          () => {
            host.runAsync(async () => host.onExportAgenda());
          },
          {
            title: snapshot.activeSubAgendaParentId ? `Export sub-agenda to Markdown (${k("agenda.export")})` : `Export Agenda to Markdown (${k("agenda.export")})`
          }
        )
      );
    }
    if (!snapshot.activeSubAgendaParentId && host.onLoadFile) {
      addWrap.appendChild(
        host.button(
          "Load .md file\u2026",
          "sns-ghost-btn sns-agenda-add-btn",
          "agenda-load-file",
          () => {
            host.runAsync(async () => host.onLoadFile("agenda"));
          },
          { title: `Load a Markdown file into Agenda (${k("agenda.loadFile")})` }
        )
      );
    }
    section.appendChild(addWrap);
    return section;
  }
  function executeAgendaGestureAction(host, slot, reorder, action, pos) {
    switch (action) {
      case "done": {
        const nextStatus = slot.task.status === "done" ? "todo" : "done";
        host.clearInlineEditors();
        host.selectedSlotKey = `task:${slot.task.id}`;
        host.pendingFocusTarget = "root";
        host.runAsync(() => host.viewModel.setTaskStatus(slot.task.id, nextStatus));
        break;
      }
      case "remove": {
        host.clearInlineEditors();
        host.selectedSlotKey = null;
        host.pendingFocusTarget = "root";
        host.runAsync(() => host.viewModel.removeFromAgenda(slot.task.id));
        break;
      }
      case "defer": {
        const inRootNowOrder = reorder.inRootNowOrder ?? host.viewModel.engine.state.nowOrder.includes(slot.task.id);
        const backKey = formatActionKeyLabel(host.keybindings, "subAgenda.back", 1);
        if (inRootNowOrder && slot.task.status !== "done") {
          host.clearInlineEditors();
          host.selectedSlotKey = null;
          host.pendingFocusTarget = "root";
        }
        host.runAsync(() => host.viewModel.deferToLater(slot.task.id, backKey));
        break;
      }
      case "toggle-stone": {
        host.clearInlineEditors();
        host.selectedSlotKey = `task:${slot.task.id}`;
        host.pendingFocusTarget = "root";
        if (slot.anchored) {
          host.runAsync(() => host.viewModel.unanchorStone(slot.task.id));
        } else {
          host.runAsync(() => host.viewModel.anchorStoneAtCurrentPosition(slot.task.id));
        }
        break;
      }
      case "rename": {
        host.openRenameEditor(slot);
        break;
      }
      case "open-sub-agenda": {
        host.openSubAgenda(slot.task.id);
        break;
      }
      case "group": {
        const fresh = host.viewModel.getSnapshot();
        const batch = fresh.selectedTaskIds.includes(slot.task.id) ? fresh.selectedTaskIds : [slot.task.id];
        host.openGroupEditor(batch, fresh);
        break;
      }
      case "elevate": {
        const fresh = host.viewModel.getSnapshot();
        host.clearInlineEditors();
        host.pendingFocusTarget = "root";
        if (fresh.activeSubAgendaParentId) {
          const batch = fresh.selectedTaskIds.includes(slot.task.id) ? fresh.selectedTaskIds : [slot.task.id];
          host.runAsync(() => host.viewModel.elevateTasksUpOneLevel(batch));
        } else {
          host.runAsync(() => host.viewModel.ungroupParentTask(slot.task.id));
        }
        break;
      }
      case "quick-add": {
        host.laterDrawerOpen = false;
        host.clearInlineEditors();
        host.selectedSlotKey = `task:${slot.task.id}`;
        const fresh = host.viewModel.getSnapshot();
        const idx = fresh.timeline.findIndex(
          (s) => s.kind === "task" && s.task.id === slot.task.id
        );
        if (idx !== -1) {
          host.selectSlotAt(idx, fresh);
        }
        host.openAppendEditor(fresh);
        break;
      }
      case "menu": {
        host.openTaskMenu(slot, pos);
        break;
      }
      case "none":
      default:
        break;
    }
  }
  function renderTaskCard(host, slot, index, isSelected, reorder, focusTargets) {
    const k = (action, maxSpecs = 1) => formatActionKeyLabel(host.keybindings, action, maxSpecs, " / ");
    const isDone = slot.task.status === "done";
    const isArrangeMode = Boolean(reorder.arrangeMode);
    const isMarked = Boolean(reorder.isMarked);
    const showMarkToggle = isArrangeMode || Boolean(reorder.hasAnyMarked);
    const isDragLocked = slot.anchored || isPinnedDoneTask(slot.task);
    const isEditing = !host.laterDrawerOpen && (host.anchoringTaskId === slot.task.id || host.renamingTaskId === slot.task.id);
    const isSearchMatch = host.searchQuery.length > 0 && slot.task.title.toLowerCase().includes(host.searchQuery.toLowerCase());
    const classes = [
      "sns-slot-card",
      slot.anchored ? "is-stone" : "is-liquid",
      isDone ? "is-done" : "",
      isSelected ? "is-selected" : "",
      isEditing ? "is-editing" : "",
      isSearchMatch ? "is-search-match" : "",
      isArrangeMode ? "is-arrange-mode" : "",
      isMarked ? "is-marked" : ""
    ].filter(Boolean).join(" ");
    const card = host.el("div", classes, void 0, {
      "data-slot-kind": "task",
      "data-task-id": slot.task.id,
      "data-status": slot.task.status,
      "data-anchored": String(slot.anchored),
      "data-selected": String(isSelected),
      "data-marked": String(isMarked),
      "data-ignore-swipe": "true"
    });
    let activePointerId = null;
    let longPressPointerId = null;
    let activeTouchAllowed = false;
    let startX = 0;
    let startY = 0;
    let lastClientX = 0;
    let lastClientY = 0;
    let pendingDeltaX = 0;
    let dragLock = "pending";
    let longPressTriggered = false;
    let horizontalDragCommitted = false;
    let longPressTimer = null;
    let gestureResetTimer = null;
    let autoScrollRafId = null;
    let arrangeScrollEl = null;
    let initialScrollTop = 0;
    let arrangeDropTarget = null;
    let arrangeDragCache = null;
    const cancelAutoScrollRaf = () => {
      if (autoScrollRafId !== null && typeof globalThis.cancelAnimationFrame === "function") {
        globalThis.cancelAnimationFrame(autoScrollRafId);
        autoScrollRafId = null;
      }
    };
    const clearDropIndicators = () => {
      for (const el of host.dom.slotCardEls) {
        el.classList.remove("is-drop-before", "is-drop-after", "is-drop-into");
      }
      for (const target of host.dom.subAgendaDropTargets) {
        target.el.classList.remove("is-drop-elevate");
      }
    };
    const findScrollContainer = () => {
      const candidates = [host.dom.bodyEl, host.dom.rootEl];
      for (const el of candidates) {
        if (el && (el.scrollHeight ?? 0) > (el.clientHeight ?? 0)) {
          return el;
        }
      }
      return host.dom.bodyEl ?? host.dom.rootEl;
    };
    const getDraggedBatchIds = () => {
      const selected = host.viewModel.getSnapshot().selectedTaskIds;
      return selected.includes(slot.task.id) ? selected : [slot.task.id];
    };
    const updateDropTarget = (clientX, clientY) => {
      const cards = host.dom.slotCardEls;
      clearDropIndicators();
      if (reorder.isSubAgenda && host.dom.subAgendaDropTargets.length > 0) {
        for (const target of host.dom.subAgendaDropTargets) {
          const rect = target.el.getBoundingClientRect?.();
          if (!rect || rect.height <= 0) {
            continue;
          }
          const inY = clientY >= rect.top && clientY <= rect.bottom;
          const hasXBounds = typeof rect.left === "number" && typeof rect.right === "number" && rect.right > rect.left;
          const inX = !hasXBounds || clientX >= rect.left && clientX <= rect.right;
          if (inY && inX) {
            arrangeDropTarget = { kind: "elevate", targetDepth: target.targetDepth };
            target.el.classList.add("is-drop-elevate");
            return;
          }
        }
      }
      if (cards.length === 0) {
        arrangeDropTarget = null;
        return;
      }
      const dragCache = arrangeDragCache;
      const timeline = dragCache ? dragCache.timeline : host.viewModel.getSnapshot().timeline;
      const blockedGroupTargetIds = dragCache ? dragCache.blockedGroupTargetIds : new Set(getDraggedBatchIds());
      const canGroupIntoTarget = (targetTask) => !isExternalTask(targetTask) && !blockedGroupTargetIds.has(targetTask.id);
      let nextDropIdx = cards.length;
      for (let i = 0; i < cards.length; i++) {
        if (i === index) {
          continue;
        }
        const rect = cards[i]?.getBoundingClientRect?.();
        if (!rect) {
          continue;
        }
        if (clientY < rect.top) {
          nextDropIdx = i;
          break;
        }
        if (clientY <= rect.bottom) {
          const targetSlot = timeline[i];
          const canGroupInto = targetSlot?.kind === "task" ? canGroupIntoTarget(targetSlot.task) : false;
          const zone = computeArrangeCardDropZone(clientY, rect.top, rect.height, canGroupInto);
          if (zone === "into" && targetSlot?.kind === "task") {
            arrangeDropTarget = { kind: "group", targetTaskId: targetSlot.task.id };
            cards[i]?.classList.add("is-drop-into");
            return;
          }
          nextDropIdx = zone === "before" ? i : i + 1;
          break;
        }
      }
      arrangeDropTarget = { kind: "reorder", beforeSlotIndex: nextDropIdx };
      if (nextDropIdx === index || nextDropIdx === index + 1) {
        return;
      }
      if (nextDropIdx < cards.length) {
        cards[nextDropIdx]?.classList.add("is-drop-before");
      } else {
        cards[cards.length - 1]?.classList.add("is-drop-after");
      }
    };
    const stepAutoScroll = () => {
      autoScrollRafId = null;
      if (dragLock !== "arrange" || activePointerId === null || host.disposed || !arrangeScrollEl) {
        return;
      }
      const rect = arrangeScrollEl.getBoundingClientRect?.();
      if (!rect || !Number.isFinite(rect.top) || !Number.isFinite(rect.bottom) || typeof arrangeScrollEl.scrollTop !== "number" || !Number.isFinite(arrangeScrollEl.scrollTop)) {
        return;
      }
      const edgePx = 48;
      let scrollDelta = 0;
      if (lastClientY < rect.top + edgePx) {
        const ratio = Math.min(1, Math.max(0, (rect.top + edgePx - lastClientY) / edgePx));
        scrollDelta = -Math.max(3, Math.round(ratio * 12));
      } else if (lastClientY > rect.bottom - edgePx) {
        const ratio = Math.min(1, Math.max(0, (lastClientY - (rect.bottom - edgePx)) / edgePx));
        scrollDelta = Math.max(3, Math.round(ratio * 12));
      }
      if (scrollDelta === 0) {
        return;
      }
      const maxScroll = Math.max(
        0,
        (arrangeScrollEl.scrollHeight ?? 0) - (arrangeScrollEl.clientHeight ?? 0)
      );
      const prevScroll = arrangeScrollEl.scrollTop;
      const nextScroll = Math.max(0, Math.min(maxScroll, prevScroll + scrollDelta));
      if (nextScroll !== prevScroll) {
        arrangeScrollEl.scrollTop = nextScroll;
        const dy = lastClientY - startY + (nextScroll - initialScrollTop);
        card.style.transform = `translate3d(0, ${dy}px, 0)`;
        updateDropTarget(lastClientX, lastClientY);
      }
      if (typeof globalThis.requestAnimationFrame === "function") {
        autoScrollRafId = globalThis.requestAnimationFrame(stepAutoScroll);
      }
    };
    const clearLongPress = () => {
      if (longPressTimer !== null) {
        clearTimeout(longPressTimer);
        longPressTimer = null;
      }
    };
    const clearGestureResetTimer = () => {
      if (gestureResetTimer !== null) {
        clearTimeout(gestureResetTimer);
        gestureResetTimer = null;
      }
    };
    const scheduleGestureFlagReset = () => {
      clearGestureResetTimer();
      gestureResetTimer = setTimeout(() => {
        gestureResetTimer = null;
        longPressTriggered = false;
        horizontalDragCommitted = false;
      }, 60);
    };
    const cancelSwipeRaf = () => {
      if (host.swipeRafId !== null && typeof globalThis.cancelAnimationFrame === "function") {
        globalThis.cancelAnimationFrame(host.swipeRafId);
        host.swipeRafId = null;
      }
    };
    host.dom?.cleanupCallbacks?.push(() => {
      clearLongPress();
      clearGestureResetTimer();
      cancelAutoScrollRaf();
      cancelSwipeRaf();
      if (activePointerId !== null) {
        if (dragLock === "horizontal" || dragLock === "arrange") {
          safeReleasePointerCapture(card, activePointerId);
        }
        activePointerId = null;
      }
      longPressPointerId = null;
      dragLock = "pending";
      arrangeScrollEl = null;
      arrangeDropTarget = null;
      arrangeDragCache = null;
      longPressTriggered = false;
      horizontalDragCommitted = false;
    });
    const applyAgendaDragFrame = (dx) => {
      const rightAction = host.mobile.agendaSwipeRightAction;
      const leftAction = host.mobile.agendaSwipeLeftAction;
      const rightEnabled = rightAction !== "none";
      const leftEnabled = leftAction !== "none";
      const visualDx = dx > 0 && !rightEnabled || dx < 0 && !leftEnabled ? 0 : dx;
      const rightActive = rightEnabled && dx >= host.swipeThresholdPx;
      const leftActive = leftEnabled && dx <= -host.swipeThresholdPx;
      const activeTone = rightActive ? getSwipeToneForAction(rightAction) : leftActive ? getSwipeToneForAction(leftAction) : null;
      card.style.transform = visualDx === 0 ? "" : `translate3d(${visualDx}px, 0, 0)`;
      card.classList.toggle("swipe-right-active", rightActive);
      card.classList.toggle("swipe-left-active", leftActive);
      card.classList.toggle("swipe-tone-positive", activeTone === "positive");
      card.classList.toggle("swipe-tone-destructive", activeTone === "destructive");
      card.classList.toggle("swipe-tone-accent", activeTone === "accent");
    };
    card.addEventListener("click", (ev) => {
      if (longPressTriggered || horizontalDragCommitted) {
        ev.stopPropagation?.();
        ev.preventDefault?.();
        return;
      }
      if (!host.disposed && !isEditing) {
        host.selectSlotAt(index, host.viewModel.getSnapshot());
      }
    });
    if (isArrangeMode) {
      if (!isDragLocked) {
        const handle = host.el("button", "sns-drag-handle", "\u2261", {
          type: "button",
          "data-role": "drag-handle",
          "data-task-id": slot.task.id,
          "data-ignore-swipe": "true",
          "aria-label": `Drag ${slot.task.title} to reorder`,
          title: "Drag to reorder"
        });
        card.appendChild(handle);
      } else {
        const lockedHandle = host.el(
          "span",
          "sns-drag-handle is-locked",
          slot.anchored ? "\u2693" : "\u2713",
          {
            "data-role": "drag-handle-locked",
            "aria-hidden": "true",
            title: slot.anchored ? "Stone is anchored to due time" : "Pinned at completion time"
          }
        );
        card.appendChild(lockedHandle);
      }
    }
    if (showMarkToggle) {
      card.appendChild(
        host.button(
          isMarked ? "\u25CF" : "\u25CB",
          `sns-mark-btn${isMarked ? " is-marked" : ""}`,
          "toggle-mark",
          () => {
            host.pendingFocusTarget = "root";
            host.viewModel.toggleTaskSelection(slot.task.id);
          },
          {
            title: isMarked ? `Unmark task (${k("agenda.toggleSelect")})` : `Mark task for grouping/elevating (${k("agenda.toggleSelect")})`,
            extraAttrs: {
              "data-role": "mark-toggle",
              "data-task-id": slot.task.id,
              "data-ignore-swipe": "true",
              "aria-pressed": String(isMarked)
            }
          }
        )
      );
    }
    const main = host.el("div", "sns-slot-main", void 0, { "data-ignore-swipe": "true" });
    const timeBtn = host.el(
      "button",
      "sns-slot-time",
      slot.startFormatted,
      {
        "data-role": "slot-time",
        "data-action": "reschedule-anchor",
        "data-task-id": slot.task.id,
        "data-ignore-swipe": "true"
      }
    );
    host.dom.slotTimeEls.push(timeBtn);
    timeBtn.type = "button";
    timeBtn.title = `Set / reschedule Stone time (${k("task.setStoneTime")})`;
    timeBtn.addEventListener("click", (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      if (longPressTriggered || horizontalDragCommitted) {
        return;
      }
      if (host.disposed || host.mouse.timeClickAction === "none") {
        return;
      }
      const timeline = host.viewModel.getSnapshot().timeline;
      const freshIdx = timeline.findIndex((s) => s.kind === "task" && s.task.id === slot.task.id);
      const freshSlot = freshIdx !== -1 ? timeline[freshIdx] : void 0;
      host.selectedIndex = freshIdx !== -1 ? freshIdx : index;
      if (host.mouse.timeClickAction === "toggle-stone") {
        host.clearInlineEditors();
        host.selectedSlotKey = `task:${slot.task.id}`;
        host.pendingFocusTarget = "root";
        if (slot.anchored) {
          host.runAsync(() => host.viewModel.unanchorStone(slot.task.id));
        } else {
          host.runAsync(() => host.viewModel.anchorStoneAtCurrentPosition(slot.task.id));
        }
        return;
      }
      host.openAnchorEditor(freshSlot?.kind === "task" ? freshSlot : slot);
    });
    main.appendChild(timeBtn);
    if (slot.anchored) {
      const tr = createTranslator(void 0, host.viewModel.timeOptions.locale);
      main.appendChild(host.el("span", "sns-badge-stone", "\u25C6", { title: tr("badge.stoneTitle") }));
    }
    if (isDone) {
      main.appendChild(host.el("span", "sns-badge-done", "\u2713", { title: "Completed (0m in Agenda)" }));
    }
    if (!host.laterDrawerOpen && host.renamingTaskId === slot.task.id) {
      const { form, input } = renderInlineRenameForm(host, slot.task);
      host.dom.activeInlineInputEl = input;
      focusTargets.set("rename", input);
      main.appendChild(form);
    } else {
      const titleBtn = host.el("button", "sns-slot-title", slot.task.title, {
        "data-role": "slot-title",
        "data-action": "open-task",
        "data-task-id": slot.task.id,
        "data-ignore-swipe": "true"
      });
      titleBtn.type = "button";
      const fileDisplay = slot.task.externalPath ?? `${slot.task.id}.md`;
      titleBtn.title = `Open ${fileDisplay} (${k("task.openEdit", 2)})`;
      titleBtn.addEventListener("click", (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        if (longPressTriggered || horizontalDragCommitted) {
          return;
        }
        const wasSelected = !host.laterDrawerOpen && host.selectedIndex === index;
        host.selectSlotAt(index, host.viewModel.getSnapshot());
        if (isCoarseTouchDevice()) {
          if (host.mobile.twoTapTitleOpen && !wasSelected) {
            return;
          }
          if (host.mobile.tapTitleAction === "open-sub-agenda") {
            host.openSubAgenda(slot.task.id);
          } else if (host.onOpenTask) {
            host.runAsync(async () => host.onOpenTask(slot.task.id));
          }
          return;
        }
        if (host.mouse.titleClickAction === "open-sub-agenda") {
          host.openSubAgenda(slot.task.id);
        } else if (host.mouse.titleClickAction === "open-edit" && host.onOpenTask) {
          host.runAsync(async () => host.onOpenTask(slot.task.id));
        }
      });
      titleBtn.addEventListener("dblclick", (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        if (host.disposed || isCoarseTouchDevice() || longPressTriggered || horizontalDragCommitted) {
          return;
        }
        const action = host.mouse.titleDoubleClickAction;
        if (action === "open-sub-agenda") {
          host.openSubAgenda(slot.task.id);
        } else if (action === "open-edit" && host.onOpenTask) {
          host.runAsync(async () => host.onOpenTask(slot.task.id));
        } else if (action === "rename") {
          host.openRenameEditor(slot);
        }
      });
      titleBtn.addEventListener("auxclick", (ev) => {
        if (ev.button !== 1 || host.disposed) {
          return;
        }
        ev.preventDefault();
        ev.stopPropagation();
        const action = host.mouse.middleClickAction;
        if (action === "open-sub-agenda") {
          host.openSubAgenda(slot.task.id);
        } else if (action === "open-edit" && host.onOpenTask) {
          host.runAsync(async () => host.onOpenTask(slot.task.id));
        } else if (action === "done") {
          const nextStatus = slot.task.status === "done" ? "todo" : "done";
          host.clearInlineEditors();
          host.selectedSlotKey = `task:${slot.task.id}`;
          host.pendingFocusTarget = "root";
          host.runAsync(() => host.viewModel.setTaskStatus(slot.task.id, nextStatus));
        }
      });
      main.appendChild(titleBtn);
    }
    const durationEl = host.el(
      "span",
      "sns-slot-duration",
      isDone ? "0m" : formatDurationBadge(
        slot.ownDurationMinutes,
        slot.rollupDurationMinutes,
        slot.linkedTodoCount
      ),
      { "data-role": "slot-duration" }
    );
    host.dom.slotDurationEls.push(durationEl);
    host.dom.slotGhostLabelEls.push(null);
    main.appendChild(durationEl);
    card.appendChild(main);
    const actions = host.el("div", "sns-slot-actions");
    if (host.anchoringTaskId === slot.task.id) {
      const { form, input } = renderInlineAnchorForm(host, slot.task);
      host.dom.activeInlineInputEl = input;
      focusTargets.set("anchor", input);
      actions.appendChild(form);
    } else if (isCoarseTouchDevice()) {
      if (!slot.anchored) {
        actions.appendChild(
          host.button(
            "\u2191",
            "sns-icon-btn",
            "move-up",
            () => {
              host.clearInlineEditors();
              host.selectedSlotKey = `task:${slot.task.id}`;
              host.pendingFocusTarget = "root";
              host.runAsync(() => host.viewModel.reorderLiquid(slot.task.id, -1));
            },
            {
              disabled: !reorder.canMoveUp,
              title: `Move up (${k("task.reorderUp")})`,
              extraAttrs: { "data-task-id": slot.task.id }
            }
          )
        );
        actions.appendChild(
          host.button(
            "\u2193",
            "sns-icon-btn",
            "move-down",
            () => {
              host.clearInlineEditors();
              host.selectedSlotKey = `task:${slot.task.id}`;
              host.pendingFocusTarget = "root";
              host.runAsync(() => host.viewModel.reorderLiquid(slot.task.id, 1));
            },
            {
              disabled: !reorder.canMoveDown,
              title: `Move down (${k("task.reorderDown")})`,
              extraAttrs: { "data-task-id": slot.task.id }
            }
          )
        );
      }
      actions.appendChild(
        host.button(
          "\u2212",
          "sns-icon-btn",
          "dur-down",
          () => {
            const hadEditor = host.hasOpenInlineEditor();
            host.clearInlineEditors();
            if (hadEditor || stepDurationDown(slot.task.duration) !== slot.task.duration) {
              host.selectedSlotKey = `task:${slot.task.id}`;
              host.pendingFocusTarget = "root";
            }
            host.runAsync(() => host.viewModel.stepDuration(slot.task.id, "down"));
          },
          { title: `Shorter (${k("task.durationDown")})`, extraAttrs: { "data-task-id": slot.task.id } }
        )
      );
      actions.appendChild(
        host.button(
          "+",
          "sns-icon-btn",
          "dur-up",
          () => {
            const hadEditor = host.hasOpenInlineEditor();
            host.clearInlineEditors();
            if (hadEditor || stepDurationUp(slot.task.duration) !== slot.task.duration) {
              host.selectedSlotKey = `task:${slot.task.id}`;
              host.pendingFocusTarget = "root";
            }
            host.runAsync(() => host.viewModel.stepDuration(slot.task.id, "up"));
          },
          { title: `Longer (${k("task.durationUp")})`, extraAttrs: { "data-task-id": slot.task.id } }
        )
      );
      actions.appendChild(
        host.button(
          "\xB7\xB7\xB7",
          "sns-icon-btn",
          "task-menu",
          (ev) => {
            const mouseEv = ev;
            const pos = typeof mouseEv?.clientX === "number" && typeof mouseEv?.clientY === "number" ? { x: mouseEv.clientX, y: mouseEv.clientY } : void 0;
            host.openTaskMenu(slot, pos);
          },
          {
            title: "Task actions menu (\u2026)",
            extraAttrs: { "data-task-id": slot.task.id, "data-action": "task-menu" }
          }
        )
      );
    } else {
      const nextStatus = isDone ? "todo" : "done";
      actions.appendChild(
        host.button(
          "\u2713",
          `sns-icon-btn${isDone ? " is-active" : ""}`,
          "done",
          () => {
            host.clearInlineEditors();
            host.selectedSlotKey = `task:${slot.task.id}`;
            host.pendingFocusTarget = "root";
            host.runAsync(() => host.viewModel.setTaskStatus(slot.task.id, nextStatus));
          },
          {
            title: isDone ? `Reopen task (${k("task.done")})` : `Done (${k("task.done")})`,
            extraAttrs: { "data-task-id": slot.task.id }
          }
        )
      );
      if (!slot.anchored) {
        actions.appendChild(
          host.button(
            "\u2191",
            "sns-icon-btn",
            "move-up",
            () => {
              host.clearInlineEditors();
              host.selectedSlotKey = `task:${slot.task.id}`;
              host.pendingFocusTarget = "root";
              host.runAsync(() => host.viewModel.reorderLiquid(slot.task.id, -1));
            },
            {
              disabled: !reorder.canMoveUp,
              title: `Move up (${k("task.reorderUp")})`,
              extraAttrs: { "data-task-id": slot.task.id }
            }
          )
        );
        actions.appendChild(
          host.button(
            "\u2193",
            "sns-icon-btn",
            "move-down",
            () => {
              host.clearInlineEditors();
              host.selectedSlotKey = `task:${slot.task.id}`;
              host.pendingFocusTarget = "root";
              host.runAsync(() => host.viewModel.reorderLiquid(slot.task.id, 1));
            },
            {
              disabled: !reorder.canMoveDown,
              title: `Move down (${k("task.reorderDown")})`,
              extraAttrs: { "data-task-id": slot.task.id }
            }
          )
        );
      }
      actions.appendChild(
        host.button(
          "\u2212",
          "sns-icon-btn",
          "dur-down",
          () => {
            const hadEditor = host.hasOpenInlineEditor();
            host.clearInlineEditors();
            if (hadEditor || stepDurationDown(slot.task.duration) !== slot.task.duration) {
              host.selectedSlotKey = `task:${slot.task.id}`;
              host.pendingFocusTarget = "root";
            }
            host.runAsync(() => host.viewModel.stepDuration(slot.task.id, "down"));
          },
          { title: `Shorter (${k("task.durationDown")})`, extraAttrs: { "data-task-id": slot.task.id } }
        )
      );
      actions.appendChild(
        host.button(
          "+",
          "sns-icon-btn",
          "dur-up",
          () => {
            const hadEditor = host.hasOpenInlineEditor();
            host.clearInlineEditors();
            if (hadEditor || stepDurationUp(slot.task.duration) !== slot.task.duration) {
              host.selectedSlotKey = `task:${slot.task.id}`;
              host.pendingFocusTarget = "root";
            }
            host.runAsync(() => host.viewModel.stepDuration(slot.task.id, "up"));
          },
          { title: `Longer (${k("task.durationUp")})`, extraAttrs: { "data-task-id": slot.task.id } }
        )
      );
      actions.appendChild(
        host.button(
          slot.anchored ? "\u25C7" : "\u25C6",
          "sns-icon-btn",
          "toggle-anchor",
          () => {
            host.clearInlineEditors();
            host.selectedSlotKey = `task:${slot.task.id}`;
            host.pendingFocusTarget = "root";
            if (slot.anchored) {
              host.runAsync(() => host.viewModel.unanchorStone(slot.task.id));
            } else {
              host.runAsync(() => host.viewModel.anchorStoneAtCurrentPosition(slot.task.id));
            }
          },
          {
            title: slot.anchored ? `Unanchor back to Liquid (${k("task.toggleStone")})` : `Anchor as Stone at current position (${k("task.toggleStone")})`,
            extraAttrs: { "data-task-id": slot.task.id }
          }
        )
      );
      if (!isExternalTask(slot.task)) {
        actions.appendChild(
          host.button(
            "\u21B3",
            "sns-icon-btn",
            "open-sub-agenda",
            () => host.openSubAgenda(slot.task.id),
            {
              title: `Open as sub-agenda (${k("task.openSubAgenda", 2)})`,
              extraAttrs: { "data-task-id": slot.task.id }
            }
          )
        );
      }
      actions.appendChild(
        host.button(
          "\u270E",
          "sns-icon-btn",
          "start-rename",
          () => host.openRenameEditor(slot),
          { title: `Rename (${k("task.rename")})`, extraAttrs: { "data-task-id": slot.task.id } }
        )
      );
      const inRootNowOrder = reorder.inRootNowOrder ?? host.viewModel.engine.state.nowOrder.includes(slot.task.id);
      if (inRootNowOrder && !isDone) {
        actions.appendChild(
          host.button(
            "\u2192",
            "sns-icon-btn",
            "defer",
            () => {
              host.clearInlineEditors();
              host.selectedSlotKey = null;
              host.pendingFocusTarget = "root";
              host.runAsync(() => host.viewModel.deferToLater(slot.task.id));
            },
            { title: `Defer to Later (${k("task.defer")})`, extraAttrs: { "data-task-id": slot.task.id } }
          )
        );
      }
      actions.appendChild(
        host.button(
          "\xD7",
          "sns-icon-btn",
          "remove-from-agenda",
          () => {
            host.clearInlineEditors();
            host.selectedSlotKey = null;
            host.pendingFocusTarget = "root";
            host.runAsync(() => host.viewModel.removeFromAgenda(slot.task.id));
          },
          {
            title: reorder.isSubAgenda ? `Remove from sub-agenda (${k("agenda.remove")})` : `Remove from Agenda (${k("agenda.remove")})`,
            extraAttrs: { "data-task-id": slot.task.id, "data-action": "remove" }
          }
        )
      );
      actions.appendChild(
        host.button(
          "\xB7\xB7\xB7",
          "sns-icon-btn",
          "task-menu",
          (ev) => {
            const mouseEv = ev;
            const pos = typeof mouseEv?.clientX === "number" && typeof mouseEv?.clientY === "number" ? { x: mouseEv.clientX, y: mouseEv.clientY } : void 0;
            host.openTaskMenu(slot, pos);
          },
          {
            title: "Task actions menu (\u2026)",
            extraAttrs: { "data-task-id": slot.task.id, "data-action": "task-menu" }
          }
        )
      );
    }
    card.appendChild(actions);
    card.addEventListener(
      "touchstart",
      (ev) => {
        if (isEditing) {
          activeTouchAllowed = false;
          return;
        }
        const onArrangeHandle = isArrangeMode && !isDragLocked && Boolean(ev.target?.closest?.(".sns-drag-handle:not(.is-locked)"));
        if (onArrangeHandle) {
          activeTouchAllowed = true;
          ev.stopPropagation?.();
          return;
        }
        const firstTouch = ev.touches && ev.touches.length > 0 ? ev.touches[0] : null;
        if (firstTouch && isClientXAtScreenEdge(firstTouch.clientX, host.mobile.touchEdgeGuardPx)) {
          activeTouchAllowed = false;
          return;
        }
        activeTouchAllowed = true;
        ev.stopPropagation?.();
      }
    );
    card.addEventListener(
      "touchmove",
      (ev) => {
        if (!activeTouchAllowed) {
          return;
        }
        ev.stopPropagation?.();
        if (dragLock === "horizontal" || dragLock === "arrange") {
          ev.preventDefault?.();
        }
      }
    );
    card.addEventListener("touchend", (ev) => {
      if (!activeTouchAllowed) {
        return;
      }
      activeTouchAllowed = false;
      ev.stopPropagation?.();
    });
    card.addEventListener("touchcancel", (ev) => {
      if (!activeTouchAllowed) {
        return;
      }
      activeTouchAllowed = false;
      clearLongPress();
      ev.stopPropagation?.();
    });
    card.addEventListener("pointerdown", (ev) => {
      if (isEditing || activePointerId !== null || !Number.isFinite(ev.clientX)) {
        return;
      }
      if (ev.button !== void 0 && ev.button !== 0) {
        return;
      }
      const target = ev.target;
      if (target && typeof target.closest === "function" && (target.closest(".sns-slot-actions button") || target.closest(".sns-mark-btn") || target.closest("input") || target.closest("form"))) {
        return;
      }
      if (isArrangeMode) {
        const onHandle = target && typeof target.closest === "function" && Boolean(target.closest(".sns-drag-handle:not(.is-locked)"));
        if (!onHandle || isDragLocked) {
          return;
        }
        ev.preventDefault?.();
        ev.stopPropagation?.();
        clearGestureResetTimer();
        activePointerId = ev.pointerId;
        longPressPointerId = null;
        startX = ev.clientX;
        startY = typeof ev.clientY === "number" && Number.isFinite(ev.clientY) ? ev.clientY : 0;
        lastClientX = startX;
        lastClientY = startY;
        dragLock = "arrange";
        longPressTriggered = false;
        horizontalDragCommitted = false;
        arrangeScrollEl = findScrollContainer();
        initialScrollTop = arrangeScrollEl?.scrollTop ?? 0;
        arrangeDropTarget = { kind: "reorder", beforeSlotIndex: index };
        const dragSnap = host.viewModel.getSnapshot();
        const blockedGroupTargetIds = new Set(getDraggedBatchIds());
        arrangeDragCache = {
          timeline: dragSnap.timeline,
          blockedGroupTargetIds
        };
        host.isDraggingCard = true;
        card.classList.add("is-arranging");
        safeSetPointerCapture(card, ev.pointerId);
        updateDropTarget(lastClientX, lastClientY);
        return;
      }
      if (isTouchEdgeGesture(ev, host.mobile.touchEdgeGuardPx)) {
        return;
      }
      ev.stopPropagation?.();
      clearGestureResetTimer();
      activePointerId = ev.pointerId;
      longPressPointerId = null;
      startX = ev.clientX;
      startY = typeof ev.clientY === "number" && Number.isFinite(ev.clientY) ? ev.clientY : 0;
      lastClientX = startX;
      lastClientY = startY;
      pendingDeltaX = 0;
      dragLock = "pending";
      longPressTriggered = false;
      horizontalDragCommitted = false;
      clearLongPress();
      if (host.mobile.agendaLongPressAction !== "none") {
        longPressTimer = setTimeout(() => {
          longPressTimer = null;
          if (activePointerId !== null && dragLock === "pending" && !host.disposed && card.parentElement !== null && card.isConnected !== false && host.mobile.agendaLongPressAction !== "none") {
            longPressTriggered = true;
            longPressPointerId = activePointerId;
            activePointerId = null;
            executeAgendaGestureAction(
              host,
              slot,
              reorder,
              host.mobile.agendaLongPressAction,
              { x: lastClientX, y: lastClientY }
            );
          }
        }, 400);
      }
    });
    card.addEventListener("pointermove", (ev) => {
      if (activePointerId === null || ev.pointerId !== activePointerId || !Number.isFinite(ev.clientX)) {
        return;
      }
      ev.stopPropagation?.();
      lastClientX = ev.clientX;
      lastClientY = typeof ev.clientY === "number" && Number.isFinite(ev.clientY) ? ev.clientY : lastClientY;
      const dx = ev.clientX - startX;
      const dy = (typeof ev.clientY === "number" && Number.isFinite(ev.clientY) ? ev.clientY : startY) - startY;
      const absX = Math.abs(dx);
      const absY = Math.abs(dy);
      if (dragLock === "arrange") {
        const scrollOffset = (arrangeScrollEl?.scrollTop ?? 0) - initialScrollTop;
        const dy2 = lastClientY - startY + scrollOffset;
        card.style.transform = `translate3d(0, ${dy2}px, 0)`;
        updateDropTarget(lastClientX, lastClientY);
        if (autoScrollRafId === null && arrangeScrollEl && typeof globalThis.requestAnimationFrame === "function") {
          const rect = arrangeScrollEl.getBoundingClientRect?.();
          if (rect && (lastClientY < rect.top + 48 || lastClientY > rect.bottom - 48)) {
            autoScrollRafId = globalThis.requestAnimationFrame(stepAutoScroll);
          }
        }
        return;
      }
      if (absX > host.mobile.dragStartSlopPx || absY > host.mobile.dragStartSlopPx) {
        clearLongPress();
      }
      if (dragLock === "pending") {
        const slop = host.mobile.dragStartSlopPx;
        if (absX < slop && absY < slop) {
          return;
        }
        const hasAnySwipeAction = host.mobile.agendaSwipeRightAction !== "none" || host.mobile.agendaSwipeLeftAction !== "none";
        if (absY >= absX || !hasAnySwipeAction) {
          dragLock = "vertical";
          activePointerId = null;
          return;
        }
        dragLock = "horizontal";
        host.isDraggingCard = true;
        card.classList.add("is-dragging");
        safeSetPointerCapture(card, ev.pointerId);
      }
      if (dragLock === "horizontal") {
        pendingDeltaX = dx;
        if (typeof globalThis.requestAnimationFrame === "function") {
          if (host.swipeRafId === null) {
            host.swipeRafId = globalThis.requestAnimationFrame(() => {
              host.swipeRafId = null;
              if (!host.disposed && activePointerId !== null && dragLock === "horizontal") {
                applyAgendaDragFrame(pendingDeltaX);
              }
            });
          }
        } else {
          applyAgendaDragFrame(pendingDeltaX);
        }
      }
    });
    const finishCardDrag = (ev, cancelled) => {
      clearLongPress();
      if (longPressPointerId !== null && ev.pointerId === longPressPointerId) {
        longPressPointerId = null;
        scheduleGestureFlagReset();
        return;
      }
      if (activePointerId === null || ev.pointerId !== activePointerId) {
        return;
      }
      const wasArrange = dragLock === "arrange";
      const wasHorizontal = dragLock === "horizontal";
      const deltaX = cancelled || !wasHorizontal || !Number.isFinite(ev.clientX) ? 0 : ev.clientX - startX;
      const finalDropTarget = arrangeDropTarget;
      const pointerId = activePointerId;
      activePointerId = null;
      dragLock = "pending";
      arrangeDropTarget = null;
      if (wasArrange) {
        cancelAutoScrollRaf();
        arrangeScrollEl = null;
        arrangeDragCache = null;
        host.isDraggingCard = false;
        safeReleasePointerCapture(card, pointerId);
        card.classList.remove("is-arranging");
        clearDropIndicators();
        card.style.transform = "";
        horizontalDragCommitted = true;
        scheduleGestureFlagReset();
        const pending = host.deferredSnapshot;
        host.deferredSnapshot = null;
        if (!cancelled && finalDropTarget !== null) {
          if (finalDropTarget.kind === "group") {
            const dragBatch = getDraggedBatchIds();
            const prevSelectedKey = host.selectedSlotKey;
            host.selectedSlotKey = `task:${finalDropTarget.targetTaskId}`;
            host.pendingFocusTarget = "root";
            host.runAsync(async () => {
              const res = await host.viewModel.groupTasksIntoParent(
                dragBatch,
                finalDropTarget.targetTaskId
              );
              if ((!res || res.groupedTaskIds.length === 0) && !host.disposed) {
                host.selectedSlotKey = prevSelectedKey;
                if (pending) {
                  host.renderSnapshot(pending);
                }
              }
            });
          } else if (finalDropTarget.kind === "elevate") {
            const dragBatch = getDraggedBatchIds();
            host.pendingFocusTarget = "root";
            host.runAsync(async () => {
              const res = await host.viewModel.elevateTasksToSubAgendaDepth(
                dragBatch,
                finalDropTarget.targetDepth
              );
              if ((!res || res.elevatedTaskIds.length === 0) && pending && !host.disposed) {
                host.renderSnapshot(pending);
              }
            });
          } else {
            host.selectedSlotKey = `task:${slot.task.id}`;
            host.runAsync(async () => {
              const moved = await host.viewModel.reorderLiquidToSlot(
                slot.task.id,
                finalDropTarget.beforeSlotIndex
              );
              if (!moved && pending && !host.disposed) {
                host.renderSnapshot(pending);
              }
            });
          }
        } else if (pending && !host.disposed) {
          host.renderSnapshot(pending);
        }
        return;
      }
      if (wasHorizontal) {
        cancelSwipeRaf();
        host.isDraggingCard = false;
        safeReleasePointerCapture(card, pointerId);
        card.classList.remove(
          "is-dragging",
          "swipe-right-active",
          "swipe-left-active",
          "swipe-tone-positive",
          "swipe-tone-destructive",
          "swipe-tone-accent"
        );
        card.style.transform = "";
        horizontalDragCommitted = true;
        scheduleGestureFlagReset();
        const pending = host.deferredSnapshot;
        host.deferredSnapshot = null;
        let committed = false;
        const gesturePos = Number.isFinite(ev.clientX) && Number.isFinite(ev.clientY) ? { x: ev.clientX, y: ev.clientY } : void 0;
        if (!cancelled) {
          if (deltaX >= host.swipeThresholdPx && host.mobile.agendaSwipeRightAction !== "none") {
            committed = true;
            executeAgendaGestureAction(
              host,
              slot,
              reorder,
              host.mobile.agendaSwipeRightAction,
              gesturePos
            );
          } else if (deltaX <= -host.swipeThresholdPx && host.mobile.agendaSwipeLeftAction !== "none") {
            committed = true;
            executeAgendaGestureAction(
              host,
              slot,
              reorder,
              host.mobile.agendaSwipeLeftAction,
              gesturePos
            );
          }
        }
        if (!committed && pending && !host.disposed) {
          host.renderSnapshot(pending);
        }
      }
    };
    card.addEventListener("pointerup", (ev) => finishCardDrag(ev, false));
    card.addEventListener("pointercancel", (ev) => finishCardDrag(ev, true));
    card.addEventListener("lostpointercapture", (ev) => {
      if (ev.target && ev.target !== card) {
        return;
      }
      finishCardDrag(ev, true);
    });
    return card;
  }
  function renderInlineAnchorForm(host, task) {
    const form = host.el("div", "sns-inline-form", void 0, {
      "data-role": "anchor-form",
      "data-task-id": task.id
    });
    const input = host.el("input", "sns-inline-input sns-time-input", void 0, {
      "data-role": "anchor-input",
      "data-task-id": task.id,
      "data-focus-key": "anchor"
    });
    input.type = "text";
    input.placeholder = "HH:MM or 1800";
    input.value = host.anchorDraft;
    const commit = () => {
      const value = input.value ?? "";
      const refDate = host.anchoringReferenceDate ?? void 0;
      host.anchoringTaskId = null;
      host.anchorDraft = "";
      host.anchoringReferenceDate = null;
      host.pendingFocusTarget = "root";
      host.runAsync(() => host.viewModel.anchorStone(task.id, value, refDate));
    };
    const cancel = () => {
      host.anchoringTaskId = null;
      host.anchorDraft = "";
      host.anchoringReferenceDate = null;
      host.pendingFocusTarget = "root";
      host.renderSnapshot(host.viewModel.getSnapshot());
    };
    input.addEventListener("input", () => {
      host.anchorDraft = input.value ?? "";
    });
    input.addEventListener("keydown", (ev) => {
      const altPhase = getAltPhaseShortcut(ev);
      if (altPhase) {
        ev.preventDefault();
        ev.stopPropagation();
        host.switchToPhase(altPhase);
        return;
      }
      if (ev.key === "Enter") {
        ev.preventDefault();
        ev.stopPropagation();
        commit();
      } else if (ev.key === "Escape") {
        ev.preventDefault();
        ev.stopPropagation();
        cancel();
      } else {
        handleInlineInputEditShortcuts(ev, input, (value) => {
          host.anchorDraft = value;
        });
      }
    });
    form.appendChild(input);
    form.appendChild(
      host.button("Set", "sns-btn-primary sns-btn-compact", "anchor-confirm", commit)
    );
    form.appendChild(host.button("\xD7", "sns-ghost-icon", "anchor-cancel", cancel));
    return { form, input };
  }
  function renderInlineRenameForm(host, task) {
    const form = host.el("div", "sns-inline-form", void 0, {
      "data-role": "rename-form",
      "data-task-id": task.id
    });
    const input = host.el("input", "sns-inline-input", void 0, {
      "data-role": "rename-input",
      "data-task-id": task.id,
      "data-focus-key": "rename"
    });
    input.type = "text";
    input.value = host.renameDraft;
    const commit = () => {
      const value = (input.value ?? "").trim();
      host.renamingTaskId = null;
      host.renameDraft = "";
      host.pendingFocusTarget = "root";
      if (value.length === 0 || value === task.title) {
        host.renderSnapshot(host.viewModel.getSnapshot());
        return;
      }
      host.runAsync(() => host.viewModel.renameTask(task.id, value));
    };
    const cancel = () => {
      host.renamingTaskId = null;
      host.renameDraft = "";
      host.pendingFocusTarget = "root";
      host.renderSnapshot(host.viewModel.getSnapshot());
    };
    input.addEventListener("input", () => {
      host.renameDraft = input.value ?? "";
    });
    input.addEventListener("keydown", (ev) => {
      const altPhase = getAltPhaseShortcut(ev);
      if (altPhase) {
        ev.preventDefault();
        ev.stopPropagation();
        host.switchToPhase(altPhase);
        return;
      }
      if (ev.key === "Enter") {
        ev.preventDefault();
        ev.stopPropagation();
        commit();
      } else if (ev.key === "Escape") {
        ev.preventDefault();
        ev.stopPropagation();
        cancel();
      } else {
        handleInlineInputEditShortcuts(ev, input, (value) => {
          host.renameDraft = value;
        });
      }
    });
    form.appendChild(input);
    form.appendChild(
      host.button("Save", "sns-btn-primary sns-btn-compact", "rename-confirm", commit)
    );
    form.appendChild(host.button("\xD7", "sns-ghost-icon", "rename-cancel", cancel));
    return { form, input };
  }
  function renderGhostCard(host, slot, index, isSelected, focusTargets) {
    const key = ghostKey(slot.ghost);
    const isMaterializing = !host.laterDrawerOpen && host.materializingGhostKey === key;
    const isSearchMatch = host.searchQuery.length > 0 && "ghost gap".includes(host.searchQuery.toLowerCase());
    const classes = [
      "sns-slot-card",
      "is-ghost",
      isSelected ? "is-selected" : "",
      isMaterializing ? "is-editing" : "",
      isSearchMatch ? "is-search-match" : ""
    ].filter(Boolean).join(" ");
    const card = host.el("div", classes, void 0, {
      "data-slot-kind": "ghost",
      "data-ghost-key": key,
      "data-selected": String(isSelected)
    });
    const main = host.el("div", "sns-slot-main");
    const ghostTimeEl = host.el("span", "sns-slot-time", slot.startFormatted, {
      "data-role": "slot-time"
    });
    host.dom.slotTimeEls.push(ghostTimeEl);
    main.appendChild(ghostTimeEl);
    if (isMaterializing) {
      const form = host.el("div", "sns-inline-form", void 0, { "data-role": "ghost-form" });
      const input = host.el("input", "sns-inline-input", void 0, {
        "data-role": "ghost-input",
        "data-ghost-key": key,
        "data-focus-key": "ghost"
      });
      input.type = "text";
      input.placeholder = `Fill ${formatDuration(slot.durationMinutes)} gap\u2026`;
      input.value = host.ghostDraft;
      const commit = () => {
        const title = (input.value ?? "").trim();
        host.materializingGhostKey = null;
        host.ghostDraft = "";
        host.pendingFocusTarget = "root";
        if (title.length === 0) {
          host.renderSnapshot(host.viewModel.getSnapshot());
          return;
        }
        host.runAsync(async () => {
          const liveSlot = host.viewModel.getSnapshot().timeline.find((s) => s.kind === "ghost" && ghostKey(s.ghost) === key);
          const targetGhost = liveSlot?.kind === "ghost" ? liveSlot.ghost : slot.ghost;
          const created = await host.viewModel.materializeGhost(targetGhost, title);
          if (!host.disposed) {
            host.selectedSlotKey = `task:${created.id}`;
            const fresh = host.viewModel.getSnapshot();
            if (fresh.phase === "agenda" && !host.laterDrawerOpen && !host.hasOpenInlineEditor()) {
              const idx = fresh.timeline.findIndex(
                (s) => s.kind === "task" && s.task.id === created.id
              );
              if (idx !== -1) {
                host.selectSlotAt(idx, fresh);
              }
            }
          }
        });
      };
      const cancel = () => {
        host.materializingGhostKey = null;
        host.ghostDraft = "";
        host.pendingFocusTarget = "root";
        host.renderSnapshot(host.viewModel.getSnapshot());
      };
      input.addEventListener("input", () => {
        host.ghostDraft = input.value ?? "";
      });
      input.addEventListener("keydown", (ev) => {
        const altPhase = getAltPhaseShortcut(ev);
        if (altPhase) {
          ev.preventDefault();
          ev.stopPropagation();
          host.switchToPhase(altPhase);
          return;
        }
        if (ev.key === "Enter") {
          ev.preventDefault();
          ev.stopPropagation();
          commit();
        } else if (ev.key === "Escape") {
          ev.preventDefault();
          ev.stopPropagation();
          cancel();
        } else {
          handleInlineInputEditShortcuts(ev, input, (value) => {
            host.ghostDraft = value;
          });
        }
      });
      form.appendChild(input);
      form.appendChild(
        host.button("Fill", "sns-btn-primary sns-btn-compact", "ghost-confirm", commit)
      );
      form.appendChild(host.button("\xD7", "sns-ghost-icon", "ghost-cancel", cancel));
      main.appendChild(form);
      host.dom.activeInlineInputEl = input;
      host.dom.slotGhostLabelEls.push(null);
      focusTargets.set("ghost", input);
    } else {
      const ghostLabelEl = host.el("span", "sns-ghost-label", `${formatDuration(slot.durationMinutes)} gap`, {
        "data-role": "ghost-label"
      });
      host.dom.slotGhostLabelEls.push(ghostLabelEl);
      main.appendChild(ghostLabelEl);
      card.addEventListener("click", () => {
        if (host.disposed) {
          return;
        }
        const timeline = host.viewModel.getSnapshot().timeline;
        const freshIdx = timeline.findIndex((s) => s.kind === "ghost" && ghostKey(s.ghost) === key);
        const freshSlot = freshIdx !== -1 ? timeline[freshIdx] : void 0;
        host.selectedIndex = freshIdx !== -1 ? freshIdx : index;
        host.openGhostEditor(freshSlot?.kind === "ghost" ? freshSlot : slot);
      });
    }
    const ghostDurationEl = host.el("span", "sns-slot-duration", formatDuration(slot.durationMinutes), {
      "data-role": "slot-duration"
    });
    host.dom.slotDurationEls.push(ghostDurationEl);
    main.appendChild(ghostDurationEl);
    card.appendChild(main);
    return card;
  }

  // src/obsidian/views/overlays.ts
  function renderPhaseTab(host, shortcut, label, active, action, onClick, count) {
    const btn = host.el("button", `sns-tab${active ? " is-active" : ""}`, void 0, {
      "data-action": action
    });
    btn.type = "button";
    btn.title = `${label} (${shortcut})`;
    btn.appendChild(host.el("span", "sns-tab-key", shortcut));
    btn.appendChild(host.el("span", "sns-tab-label", label));
    let countEl = null;
    if (count !== void 0) {
      countEl = host.el("span", "sns-tab-count", String(count));
      btn.appendChild(countEl);
    }
    btn.addEventListener("click", (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      if (!host.disposed) {
        onClick();
      }
    });
    return { button: btn, countEl };
  }
  function renderHeader(host, snapshot) {
    const header = host.el("header", "sns-header");
    const k = (action, maxSpecs = 1) => formatActionKeyLabel(host.keybindings, action, maxSpecs);
    const tr = createTranslator(void 0, host.viewModel.timeOptions.locale);
    const dumpLabel = tr("phase.dumpShort");
    const triageLabel = tr("phase.triage");
    const agendaLabel = tr("phase.agenda");
    const laterLabel = tr("phase.later");
    const tabs = host.el("nav", "sns-tabs", void 0, { "aria-label": "Workflow phases" });
    tabs.appendChild(
      renderPhaseTab(host, k("phase.dump"), dumpLabel, snapshot.phase === "dump", "phase-dump", () => {
        host.switchToPhase("dump");
      }).button
    );
    const triageTab = renderPhaseTab(
      host,
      k("phase.triage"),
      triageLabel,
      snapshot.phase === "triage",
      "phase-triage",
      () => {
        host.switchToPhase("triage");
      },
      snapshot.triageCount > 0 ? snapshot.triageCount : void 0
    );
    host.dom.triageTabEl = triageTab.button;
    host.dom.triageCountBadgeEl = triageTab.countEl;
    tabs.appendChild(triageTab.button);
    tabs.appendChild(
      renderPhaseTab(host, k("phase.agenda"), agendaLabel, snapshot.phase === "agenda", "phase-agenda", () => {
        host.switchToPhase("agenda");
      }).button
    );
    header.appendChild(tabs);
    const toolbar = host.el("div", "sns-toolbar");
    const laterBtn = host.button(
      snapshot.laterTasks.length > 0 ? `${laterLabel} ${snapshot.laterTasks.length}` : laterLabel,
      `sns-ghost-btn${host.laterDrawerOpen ? " is-active" : ""}`,
      "toggle-later",
      () => {
        host.toggleLaterDrawer(host.viewModel.getSnapshot());
      },
      { title: `Toggle ${laterLabel} drawer (${k("drawer.later")})` }
    );
    host.dom.laterToggleBtnEl = laterBtn;
    toolbar.appendChild(laterBtn);
    const undoBtn = host.button(
      "\u21B6",
      "sns-ghost-icon",
      "undo",
      () => {
        if (!host.viewModel.getSnapshot().canUndo) {
          return;
        }
        host.clearInlineEditors();
        host.pendingFocusTarget = host.dom.lastRenderedPhase === "dump" && !host.dumpNormalMode && !host.laterDrawerOpen && !host.helpOpen ? "dump" : "root";
        host.runAsync(() => host.viewModel.undo());
      },
      { disabled: !snapshot.canUndo, title: `Undo (${k("history.undo")})` }
    );
    host.dom.undoBtnEl = undoBtn;
    toolbar.appendChild(undoBtn);
    const redoBtn = host.button(
      "\u21B7",
      `sns-ghost-icon${snapshot.canRedo ? "" : " sns-is-hidden"}`,
      "redo",
      () => {
        if (!host.viewModel.getSnapshot().canRedo) {
          return;
        }
        host.clearInlineEditors();
        host.pendingFocusTarget = host.dom.lastRenderedPhase === "dump" && !host.dumpNormalMode && !host.laterDrawerOpen && !host.helpOpen ? "dump" : "root";
        host.runAsync(() => host.viewModel.redo());
      },
      { disabled: !snapshot.canRedo, title: `Redo (${k("history.redo")})` }
    );
    host.dom.redoBtnEl = redoBtn;
    toolbar.appendChild(redoBtn);
    toolbar.appendChild(
      host.button(
        "\u21BB",
        "sns-ghost-icon",
        "reload",
        () => {
          host.clearInlineEditors();
          host.pendingFocusTarget = host.dom.lastRenderedPhase === "dump" && !host.dumpNormalMode && !host.laterDrawerOpen && !host.helpOpen ? "dump" : "root";
          host.runAsync(() => host.viewModel.reloadFromVault());
        },
        { title: `Sync from Vault (${k("workspace.reload")})` }
      )
    );
    toolbar.appendChild(
      host.button(
        "?",
        `sns-ghost-icon${host.helpOpen ? " is-active" : ""}`,
        "toggle-help",
        () => {
          host.toggleHelpOverlay(host.viewModel.getSnapshot());
        },
        { title: `Keyboard shortcuts (${k("overlay.help")})` }
      )
    );
    const clockEl = host.el("span", "sns-clock", snapshot.nowFormatted, { "data-role": "clock" });
    host.dom.clockEl = clockEl;
    toolbar.appendChild(clockEl);
    header.appendChild(toolbar);
    return header;
  }
  function updateHeaderChromeInPlace(host, snapshot) {
    const dom = host.dom;
    if (dom.clockEl && dom.clockEl.textContent !== snapshot.nowFormatted) {
      dom.clockEl.textContent = snapshot.nowFormatted;
    }
    if (dom.laterToggleBtnEl) {
      const laterLabel = createTranslator(void 0, host.viewModel.timeOptions.locale)(
        "phase.later"
      );
      const nextLaterText = snapshot.laterTasks.length > 0 ? `${laterLabel} ${snapshot.laterTasks.length}` : laterLabel;
      if (dom.laterToggleBtnEl.textContent !== nextLaterText) {
        dom.laterToggleBtnEl.textContent = nextLaterText;
      }
    }
    if (dom.undoBtnEl) {
      dom.undoBtnEl.disabled = !snapshot.canUndo;
    }
    if (dom.redoBtnEl) {
      dom.redoBtnEl.disabled = !snapshot.canRedo;
      dom.redoBtnEl.classList.toggle("sns-is-hidden", !snapshot.canRedo);
    }
    if (dom.triageTabEl) {
      if (snapshot.triageCount > 0) {
        const nextCount = String(snapshot.triageCount);
        if (!dom.triageCountBadgeEl) {
          dom.triageCountBadgeEl = host.el("span", "sns-tab-count", nextCount);
          dom.triageTabEl.appendChild(dom.triageCountBadgeEl);
        } else if (dom.triageCountBadgeEl.textContent !== nextCount) {
          dom.triageCountBadgeEl.textContent = nextCount;
        }
      } else if (dom.triageCountBadgeEl) {
        dom.triageTabEl.removeChild(dom.triageCountBadgeEl);
        dom.triageCountBadgeEl = null;
      }
    }
  }
  function renderQuickAppendBar(host) {
    const bar = host.el("div", "sns-quick-append", void 0, { "data-role": "append-bar" });
    bar.appendChild(host.el("span", "sns-prompt-glyph", "+"));
    const input = host.el("input", "sns-inline-input sns-append-input", void 0, {
      "data-role": "append-input",
      "data-focus-key": "append"
    });
    input.type = "text";
    input.placeholder = host.appendPlaceholder;
    input.setAttribute("placeholder", host.appendPlaceholder);
    input.value = host.appendDraft;
    const suggester = host.el("div", "sns-fuzzy-suggester", void 0, {
      "data-role": "fuzzy-suggester"
    });
    suggester.style.display = "none";
    let matches = [];
    let itemEls = [];
    let selectedIdx = 0;
    let cachedVaultIndex;
    let vaultIndexLoaded = false;
    const updateSelection = (newIdx) => {
      const total = 1 + matches.length;
      selectedIdx = Math.max(0, Math.min(total - 1, newIdx));
      for (let i = 0; i < itemEls.length; i++) {
        const it = itemEls[i];
        if (i === selectedIdx) {
          it.classList?.add("is-selected");
        } else {
          it.classList?.remove("is-selected");
        }
      }
    };
    const renderSuggester = () => {
      clearElement(suggester);
      itemEls = [];
      const q = (input.value ?? "").trim();
      if (!q) {
        matches = [];
        suggester.style.display = "none";
        return;
      }
      const subParentId = host.appendPlacement.target === "now-after" ? host.viewModel.activeSubAgendaParentId : null;
      const allTasks = Object.values(host.viewModel.engine.state.tasks);
      const taskMatches = fuzzySearchTasks(allTasks, q, host.viewModel.engine.state, {
        limit: 5,
        excludeIds: subParentId ? [subParentId] : void 0
      });
      const combined = taskMatches.map((m) => ({
        kind: "task",
        match: m,
        score: m.score
      }));
      if (!vaultIndexLoaded) {
        vaultIndexLoaded = true;
        cachedVaultIndex = host.getExternalVaultIndex?.();
      }
      const vaultIndex = cachedVaultIndex;
      if (vaultIndex && vaultIndex.length > 0) {
        const existingExtPaths = /* @__PURE__ */ new Set();
        for (const t2 of allTasks) {
          if (t2.externalPath) {
            existingExtPaths.add(t2.externalPath);
          }
        }
        const extMatches = fastSearchVaultIndex(vaultIndex, q, {
          limit: 5,
          excludePaths: existingExtPaths
        });
        for (const em of extMatches) {
          combined.push({ kind: "external", match: em, score: em.score });
        }
      }
      combined.sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        if (a.kind !== b.kind) return a.kind === "task" ? -1 : 1;
        return 0;
      });
      matches = combined.slice(0, 5);
      suggester.style.display = "flex";
      const createItem = host.el(
        "div",
        `sns-fuzzy-item${selectedIdx === 0 ? " is-selected" : ""}`,
        void 0,
        { "data-index": "0", "data-action": "create-new" }
      );
      createItem.appendChild(host.el("span", "sns-fuzzy-status", "+"));
      createItem.appendChild(host.el("span", "sns-fuzzy-title", `Create new: "${q}"`));
      createItem.appendChild(host.el("span", "sns-fuzzy-badge", "New"));
      createItem.addEventListener("click", (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        selectedIdx = 0;
        commit();
      });
      itemEls.push(createItem);
      suggester.appendChild(createItem);
      for (let i = 0; i < matches.length; i++) {
        const candidate = matches[i];
        const idx = i + 1;
        const isSelected = selectedIdx === idx;
        if (candidate.kind === "external") {
          const em = candidate.match;
          const item2 = host.el(
            "div",
            `sns-fuzzy-item${isSelected ? " is-selected" : ""}`,
            void 0,
            { "data-index": String(idx), "data-external-path": em.path }
          );
          item2.appendChild(host.el("span", "sns-fuzzy-status", "[Note]"));
          item2.appendChild(host.el("span", "sns-fuzzy-title", em.stem));
          item2.appendChild(host.el("span", "sns-fuzzy-badge", em.folder || "Vault"));
          item2.addEventListener("click", (ev) => {
            ev.preventDefault();
            ev.stopPropagation();
            selectedIdx = idx;
            commit();
          });
          itemEls.push(item2);
          suggester.appendChild(item2);
          continue;
        }
        const m = candidate.match;
        const item = host.el(
          "div",
          `sns-fuzzy-item${isSelected ? " is-selected" : ""}`,
          void 0,
          { "data-index": String(idx), "data-task-id": m.task.id }
        );
        const statusIcon = m.task.status === "done" ? "\u2713" : "\u25CB";
        const statusClass = `sns-fuzzy-status${m.task.status === "done" ? " is-done" : ""}`;
        item.appendChild(host.el("span", statusClass, `[${statusIcon}]`));
        const titleClass = `sns-fuzzy-title${m.task.status === "done" ? " is-done" : ""}`;
        item.appendChild(host.el("span", titleClass, m.task.title));
        let queueLabel = m.task.externalPath ? "Note" : "Vault";
        let badgeClass = "sns-fuzzy-badge";
        if (m.inAgenda) {
          queueLabel = "Agenda";
          badgeClass += " is-agenda";
        } else if (m.inTriage) {
          queueLabel = "Triage";
        } else if (m.inLater) {
          queueLabel = "Later";
        }
        item.appendChild(host.el("span", badgeClass, queueLabel));
        item.addEventListener("click", (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          selectedIdx = idx;
          commit();
        });
        itemEls.push(item);
        suggester.appendChild(item);
      }
    };
    const commit = () => {
      const value = input.value ?? "";
      const placement = host.appendPlacement;
      const targetMatch = selectedIdx > 0 ? matches[selectedIdx - 1] : void 0;
      host.appendDraft = "";
      input.value = "";
      if (value.trim().length === 0 && !targetMatch) {
        host.appendOpen = false;
        host.pendingFocusTarget = "root";
        host.renderSnapshot(host.viewModel.getSnapshot());
        return;
      }
      host.appendOpen = false;
      host.pendingFocusTarget = "root";
      if (targetMatch) {
        host.runAsync(async () => {
          const readded = targetMatch.kind === "external" ? await host.viewModel.addExternalNote(targetMatch.match.path, placement, {
            title: targetMatch.match.stem
          }) : await host.viewModel.readdExistingTask(targetMatch.match.task.id, placement);
          if (host.disposed) {
            return;
          }
          if (!readded) {
            host.renderSnapshot(host.viewModel.getSnapshot());
            return;
          }
          const fresh = host.viewModel.getSnapshot();
          if (placement.target === "now-after" && fresh.phase === "agenda" && !host.laterDrawerOpen && !host.hasOpenInlineEditor()) {
            const insertedIdx = fresh.timeline.findIndex(
              (slot) => slot.kind === "task" && slot.task.id === readded.id
            );
            if (insertedIdx !== -1) {
              host.selectSlotAt(insertedIdx, fresh);
            }
          } else if (placement.target === "later-after" && host.laterDrawerOpen && !host.hasOpenInlineEditor()) {
            const insertedIdx = fresh.laterTasks.findIndex((t2) => t2.id === readded.id);
            if (insertedIdx !== -1) {
              host.selectLaterAt(insertedIdx, fresh);
            }
          }
        });
      } else {
        host.runAsync(async () => {
          const created = await host.viewModel.appendThought(value, placement);
          if (host.disposed) {
            return;
          }
          if (!created) {
            host.renderSnapshot(host.viewModel.getSnapshot());
            return;
          }
          const fresh = host.viewModel.getSnapshot();
          if (placement.target === "now-after" && fresh.phase === "agenda" && !host.laterDrawerOpen && !host.hasOpenInlineEditor()) {
            const insertedIdx = fresh.timeline.findIndex(
              (slot) => slot.kind === "task" && slot.task.id === created.id
            );
            if (insertedIdx !== -1) {
              host.selectSlotAt(insertedIdx, fresh);
            }
          } else if (placement.target === "later-after" && host.laterDrawerOpen && !host.hasOpenInlineEditor()) {
            const insertedIdx = fresh.laterTasks.findIndex((t2) => t2.id === created.id);
            if (insertedIdx !== -1) {
              host.selectLaterAt(insertedIdx, fresh);
            }
          }
        });
      }
    };
    const cancel = () => {
      host.appendOpen = false;
      host.appendDraft = "";
      host.pendingFocusTarget = "root";
      host.renderSnapshot(host.viewModel.getSnapshot());
    };
    input.addEventListener("input", () => {
      host.appendDraft = input.value ?? "";
      selectedIdx = 0;
      renderSuggester();
    });
    input.addEventListener("keydown", (ev) => {
      const altPhase = getAltPhaseShortcut(ev);
      if (altPhase) {
        ev.preventDefault();
        ev.stopPropagation();
        host.switchToPhase(altPhase);
        return;
      }
      if (ev.key === "ArrowDown" || ev.ctrlKey && ev.key === "n") {
        ev.preventDefault();
        ev.stopPropagation();
        updateSelection(selectedIdx + 1);
        return;
      }
      if (ev.key === "ArrowUp" || ev.ctrlKey && ev.key === "p") {
        ev.preventDefault();
        ev.stopPropagation();
        updateSelection(selectedIdx - 1);
        return;
      }
      if (ev.key === "Enter") {
        ev.preventDefault();
        ev.stopPropagation();
        commit();
      } else if (ev.key === "Escape") {
        ev.preventDefault();
        ev.stopPropagation();
        cancel();
      } else {
        handleInlineInputEditShortcuts(ev, input, (value) => {
          host.appendDraft = value;
          selectedIdx = 0;
          renderSuggester();
        });
      }
    });
    bar.appendChild(input);
    bar.appendChild(
      host.button("Add", "sns-btn-primary sns-btn-compact", "triage-append", commit)
    );
    bar.appendChild(host.button("\xD7", "sns-ghost-icon", "append-cancel", cancel));
    bar.appendChild(suggester);
    if (host.appendDraft) {
      renderSuggester();
    }
    return { bar, input };
  }
  function renderGroupTasksBar(host) {
    const count = host.groupChildTaskIds.length;
    const bar = host.el("div", "sns-quick-append sns-group-bar", void 0, {
      "data-role": "group-bar"
    });
    bar.appendChild(host.el("span", "sns-prompt-glyph", "\u21B3"));
    const input = host.el("input", "sns-inline-input sns-append-input", void 0, {
      "data-role": "group-input",
      "data-focus-key": "group"
    });
    input.type = "text";
    const placeholder = `Group ${count} task${count === 1 ? "" : "s"} into existing or new sub-agenda\u2026`;
    input.placeholder = placeholder;
    input.setAttribute("placeholder", placeholder);
    input.value = host.groupDraft;
    const suggester = host.el("div", "sns-fuzzy-suggester", void 0, {
      "data-role": "group-suggester"
    });
    let options = [];
    let itemEls = [];
    let selectedIdx = 0;
    const updateSelection = (newIdx) => {
      if (options.length === 0) {
        selectedIdx = 0;
        return;
      }
      selectedIdx = Math.max(0, Math.min(options.length - 1, newIdx));
      for (let i = 0; i < itemEls.length; i++) {
        const it = itemEls[i];
        if (i === selectedIdx) {
          it.classList?.add("is-selected");
        } else {
          it.classList?.remove("is-selected");
        }
      }
    };
    const renderSuggester = () => {
      clearElement(suggester);
      itemEls = [];
      const q = (input.value ?? "").trim();
      const { taskMap, linkIndex } = host.getStateLookup();
      const candidates = findGroupParentCandidates(
        host.viewModel.engine.state,
        host.groupChildTaskIds,
        q,
        {
          sourceParentId: host.viewModel.activeSubAgendaParentId,
          limit: 8,
          taskMap,
          linkIndex
        }
      );
      options = [];
      if (q.length > 0) {
        options.push({ kind: "create", title: q });
      }
      for (const candidate of candidates) {
        options.push({ kind: "existing", candidate });
      }
      if (options.length === 0) {
        suggester.style.display = "none";
        return;
      }
      selectedIdx = Math.max(0, Math.min(selectedIdx, options.length - 1));
      suggester.style.display = "flex";
      for (let i = 0; i < options.length; i++) {
        const opt = options[i];
        const isSelected = i === selectedIdx;
        if (opt.kind === "create") {
          const createItem = host.el(
            "div",
            `sns-fuzzy-item${isSelected ? " is-selected" : ""}`,
            void 0,
            { "data-index": String(i), "data-action": "group-create-new" }
          );
          createItem.appendChild(host.el("span", "sns-fuzzy-status", "+"));
          createItem.appendChild(
            host.el("span", "sns-fuzzy-title", `Create new sub-agenda: "${opt.title}"`)
          );
          createItem.appendChild(host.el("span", "sns-fuzzy-badge", "New"));
          createItem.addEventListener("click", (ev) => {
            ev.preventDefault();
            ev.stopPropagation();
            selectedIdx = i;
            commit();
          });
          itemEls.push(createItem);
          suggester.appendChild(createItem);
          continue;
        }
        const c = opt.candidate;
        const item = host.el(
          "div",
          `sns-fuzzy-item${isSelected ? " is-selected" : ""}`,
          void 0,
          {
            "data-index": String(i),
            "data-action": "group-into-existing",
            "data-task-id": c.task.id
          }
        );
        const statusIcon = c.task.status === "done" ? "\u2713" : "\u25CB";
        const statusClass = `sns-fuzzy-status${c.task.status === "done" ? " is-done" : ""}`;
        item.appendChild(host.el("span", statusClass, `[${statusIcon}]`));
        const titleClass = `sns-fuzzy-title${c.task.status === "done" ? " is-done" : ""}`;
        item.appendChild(host.el("span", titleClass, c.task.title));
        let badgeLabel = "Vault";
        let badgeClass = "sns-fuzzy-badge";
        if (c.inCurrentAgenda) {
          badgeLabel = "Here";
          badgeClass += " is-agenda";
        } else if (c.inAgenda) {
          badgeLabel = "Agenda";
          badgeClass += " is-agenda";
        } else if (c.inLater) {
          badgeLabel = "Later";
        } else if (c.inTriage) {
          badgeLabel = "Triage";
        }
        item.appendChild(host.el("span", badgeClass, badgeLabel));
        item.addEventListener("click", (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          selectedIdx = i;
          commit();
        });
        itemEls.push(item);
        suggester.appendChild(item);
      }
    };
    const commit = () => {
      const value = (input.value ?? "").trim();
      const childIds = [...host.groupChildTaskIds];
      const chosen = options[selectedIdx];
      host.groupDraft = "";
      input.value = "";
      host.groupOpen = false;
      host.groupChildTaskIds = [];
      host.pendingFocusTarget = "root";
      if (!chosen && value.length === 0) {
        host.renderSnapshot(host.viewModel.getSnapshot());
        return;
      }
      host.runAsync(async () => {
        const res = chosen?.kind === "existing" ? await host.viewModel.groupTasksIntoParent(childIds, chosen.candidate.task.id) : await host.viewModel.groupTasksIntoNewParent(
          childIds,
          chosen?.kind === "create" ? chosen.title : value
        );
        if (host.disposed) {
          return;
        }
        if (!res) {
          host.renderSnapshot(host.viewModel.getSnapshot());
          return;
        }
        const fresh = host.viewModel.getSnapshot();
        if (fresh.phase === "agenda" && !host.laterDrawerOpen && !host.hasOpenInlineEditor()) {
          const parentIdx = fresh.timeline.findIndex(
            (s) => s.kind === "task" && s.task.id === res.parentTaskId
          );
          if (parentIdx !== -1) {
            host.selectSlotAt(parentIdx, fresh);
          }
        }
      });
    };
    const cancel = () => {
      host.groupOpen = false;
      host.groupDraft = "";
      host.groupChildTaskIds = [];
      host.pendingFocusTarget = "root";
      host.renderSnapshot(host.viewModel.getSnapshot());
    };
    input.addEventListener("input", () => {
      host.groupDraft = input.value ?? "";
      selectedIdx = 0;
      renderSuggester();
    });
    input.addEventListener("keydown", (ev) => {
      const altPhase = getAltPhaseShortcut(ev);
      if (altPhase) {
        ev.preventDefault();
        ev.stopPropagation();
        host.switchToPhase(altPhase);
        return;
      }
      if (ev.key === "ArrowDown" || ev.ctrlKey && ev.key === "n") {
        ev.preventDefault();
        ev.stopPropagation();
        updateSelection(selectedIdx + 1);
        return;
      }
      if (ev.key === "ArrowUp" || ev.ctrlKey && ev.key === "p") {
        ev.preventDefault();
        ev.stopPropagation();
        updateSelection(selectedIdx - 1);
        return;
      }
      if (ev.key === "Enter") {
        ev.preventDefault();
        ev.stopPropagation();
        commit();
      } else if (ev.key === "Escape") {
        ev.preventDefault();
        ev.stopPropagation();
        cancel();
      } else {
        handleInlineInputEditShortcuts(ev, input, (value) => {
          host.groupDraft = value;
          selectedIdx = 0;
          renderSuggester();
        });
      }
    });
    bar.appendChild(input);
    bar.appendChild(
      host.button("Group", "sns-btn-primary sns-btn-compact", "group-confirm", commit)
    );
    bar.appendChild(host.button("\xD7", "sns-ghost-icon", "group-cancel", cancel));
    bar.appendChild(suggester);
    renderSuggester();
    return { bar, input };
  }
  function renderSearchBar(host) {
    const bar = host.el("div", "sns-search-bar", void 0, { "data-role": "search-bar" });
    bar.appendChild(host.el("span", "sns-prompt-glyph", "/"));
    const input = host.el("input", "sns-inline-input sns-append-input", void 0, {
      "data-role": "search-input",
      "data-focus-key": "search"
    });
    input.type = "text";
    input.placeholder = "Jump to task\u2026";
    input.value = host.searchDraft;
    const commit = () => {
      const value = (input.value ?? "").trim();
      host.searchOpen = false;
      host.searchDraft = "";
      host.searchQuery = value;
      host.pendingFocusTarget = "root";
      const fresh = host.viewModel.getSnapshot();
      host.renderSnapshot(fresh);
      if (value.length > 0) {
        host.jumpToSearchMatch(fresh, 1, true);
      }
    };
    const cancel = () => {
      host.searchOpen = false;
      host.searchDraft = "";
      host.pendingFocusTarget = "root";
      host.renderSnapshot(host.viewModel.getSnapshot());
    };
    input.addEventListener("input", () => {
      host.searchDraft = input.value ?? "";
    });
    input.addEventListener("keydown", (ev) => {
      const altPhase = getAltPhaseShortcut(ev);
      if (altPhase) {
        ev.preventDefault();
        ev.stopPropagation();
        host.switchToPhase(altPhase);
        return;
      }
      if (ev.key === "Enter") {
        ev.preventDefault();
        ev.stopPropagation();
        commit();
      } else if (ev.key === "Escape") {
        ev.preventDefault();
        ev.stopPropagation();
        cancel();
      } else {
        handleInlineInputEditShortcuts(ev, input, (value) => {
          host.searchDraft = value;
        });
      }
    });
    bar.appendChild(input);
    bar.appendChild(host.button("Jump", "sns-btn-primary sns-btn-compact", "search-confirm", commit));
    bar.appendChild(host.button("\xD7", "sns-ghost-icon", "search-cancel", cancel));
    return { bar, input };
  }
  function executeLaterGestureAction(host, task, action, pos) {
    const resolveFreshTask = () => {
      const tasks = host.viewModel.engine.state.tasks;
      return Object.prototype.hasOwnProperty.call(tasks, task.id) ? tasks[task.id] : null;
    };
    switch (action) {
      case "promote": {
        if (!resolveFreshTask()) {
          return;
        }
        host.clearInlineEditors();
        host.pendingFocusTarget = "root";
        host.runAsync(() => host.viewModel.promoteToNow(task.id));
        break;
      }
      case "remove": {
        if (!resolveFreshTask()) {
          return;
        }
        host.clearInlineEditors();
        host.pendingFocusTarget = "root";
        host.runAsync(() => host.viewModel.removeFromLater(task.id));
        break;
      }
      case "done": {
        const liveTask = resolveFreshTask();
        if (!liveTask) {
          return;
        }
        const nextStatus = liveTask.status === "done" ? "todo" : "done";
        host.clearInlineEditors();
        host.pendingFocusTarget = "root";
        host.runAsync(() => host.viewModel.setTaskStatus(liveTask.id, nextStatus));
        break;
      }
      case "rename": {
        const liveTask = resolveFreshTask();
        if (liveTask) {
          host.openRenameEditorForTask(liveTask, false);
        }
        break;
      }
      case "open-sub-agenda": {
        if (resolveFreshTask()) {
          host.openSubAgenda(task.id);
        }
        break;
      }
      case "quick-add": {
        const fresh = host.viewModel.getSnapshot();
        const idx = fresh.laterTasks.findIndex((t2) => t2.id === task.id);
        if (idx !== -1) {
          host.laterDrawerOpen = true;
          host.selectLaterAt(idx, fresh);
        }
        host.openAppendEditor(fresh);
        break;
      }
      case "menu": {
        const liveTask = resolveFreshTask();
        if (liveTask) {
          host.openLaterTaskMenu(liveTask, pos);
        }
        break;
      }
      case "none":
      default:
        break;
    }
  }
  function renderLaterDrawer(host, laterTasks, focusTargets) {
    const drawer = host.el("section", "sns-later-drawer", void 0, {
      "data-role": "later-drawer"
    });
    host.dom.laterDrawerEl = drawer;
    const k = (action, maxSpecs = 1) => formatActionKeyLabel(host.keybindings, action, maxSpecs, " / ");
    const tr = createTranslator(void 0, host.viewModel.timeOptions.locale);
    const laterLabel = tr("phase.later");
    const head = host.el("div", "sns-later-header");
    head.appendChild(host.el("span", "sns-section-label", `${laterLabel} \xB7 ${laterTasks.length}`));
    head.appendChild(
      host.button(
        "\xD7",
        "sns-ghost-icon",
        "close-later",
        () => {
          host.toggleLaterDrawer(host.viewModel.getSnapshot());
        },
        { title: `Close ${laterLabel} (${k("drawer.later")} / Esc)` }
      )
    );
    drawer.appendChild(head);
    if (laterTasks.length === 0) {
      drawer.appendChild(host.el("div", "sns-empty", "Nothing deferred."));
      return drawer;
    }
    const list = host.el("div", "sns-later-list");
    const needle = host.searchQuery.toLowerCase();
    const needsLinkLookup = laterTasks.some((t2) => t2.links.length > 0);
    const lookup = needsLinkLookup ? host.getStateLookup() : null;
    const taskMap = lookup?.taskMap ?? null;
    const linkIndex = lookup?.linkIndex;
    for (let i = 0; i < laterTasks.length; i++) {
      const task = laterTasks[i];
      const isSelected = i === host.laterSelectedIndex;
      const isRenaming = host.renamingTaskId === task.id;
      const isMatch = needle.length > 0 && task.title.toLowerCase().includes(needle);
      const rowClass = [
        "sns-later-item",
        isSelected ? "is-selected" : "",
        isRenaming ? "is-editing" : "",
        isMatch ? "is-search-match" : ""
      ].filter(Boolean).join(" ");
      const row = host.el("div", rowClass, void 0, {
        "data-task-id": task.id,
        "data-selected": String(isSelected),
        "data-ignore-swipe": "true"
      });
      host.dom.laterItemEls.push(row);
      let activePointerId = null;
      let longPressPointerId = null;
      let activeTouchAllowed = false;
      let startX = 0;
      let startY = 0;
      let lastClientX = 0;
      let lastClientY = 0;
      let pendingDeltaX = 0;
      let dragLock = "pending";
      let longPressTriggered = false;
      let horizontalDragCommitted = false;
      let rowConsumed = false;
      let longPressTimer = null;
      let gestureResetTimer = null;
      const clearLongPress = () => {
        if (longPressTimer !== null) {
          clearTimeout(longPressTimer);
          longPressTimer = null;
        }
      };
      const clearGestureResetTimer = () => {
        if (gestureResetTimer !== null) {
          clearTimeout(gestureResetTimer);
          gestureResetTimer = null;
        }
      };
      const scheduleGestureFlagReset = () => {
        clearGestureResetTimer();
        gestureResetTimer = setTimeout(() => {
          gestureResetTimer = null;
          longPressTriggered = false;
          horizontalDragCommitted = false;
        }, 60);
      };
      const cancelSwipeRaf = () => {
        if (host.swipeRafId !== null && typeof globalThis.cancelAnimationFrame === "function") {
          globalThis.cancelAnimationFrame(host.swipeRafId);
          host.swipeRafId = null;
        }
      };
      host.dom?.cleanupCallbacks?.push(() => {
        clearLongPress();
        clearGestureResetTimer();
        cancelSwipeRaf();
        if (activePointerId !== null) {
          if (dragLock === "horizontal") {
            safeReleasePointerCapture(row, activePointerId);
          }
          activePointerId = null;
        }
        longPressPointerId = null;
        dragLock = "pending";
        longPressTriggered = false;
        horizontalDragCommitted = false;
      });
      const applyLaterDragFrame = (dx) => {
        const rightAction = host.mobile.laterSwipeRightAction;
        const leftAction = host.mobile.laterSwipeLeftAction;
        const rightEnabled = rightAction !== "none";
        const leftEnabled = leftAction !== "none";
        const visualDx = dx > 0 && !rightEnabled || dx < 0 && !leftEnabled ? 0 : dx;
        const rightActive = rightEnabled && dx >= host.swipeThresholdPx;
        const leftActive = leftEnabled && dx <= -host.swipeThresholdPx;
        const activeTone = rightActive ? getSwipeToneForAction(rightAction) : leftActive ? getSwipeToneForAction(leftAction) : null;
        row.style.transform = visualDx === 0 ? "" : `translate3d(${visualDx}px, 0, 0)`;
        row.classList.toggle("swipe-right-active", rightActive);
        row.classList.toggle("swipe-left-active", leftActive);
        row.classList.toggle("swipe-tone-positive", activeTone === "positive");
        row.classList.toggle("swipe-tone-destructive", activeTone === "destructive");
        row.classList.toggle("swipe-tone-accent", activeTone === "accent");
      };
      row.addEventListener("click", (ev) => {
        if (longPressTriggered || horizontalDragCommitted) {
          ev.stopPropagation?.();
          ev.preventDefault?.();
          return;
        }
        if (!host.disposed && !isRenaming) {
          host.selectLaterAt(i, host.viewModel.getSnapshot());
        }
      });
      if (task.anchored) {
        row.appendChild(host.el("span", "sns-badge-stone", "\u25C6", { title: tr("badge.stoneTitle") }));
      }
      if (isRenaming) {
        const { form, input } = renderInlineRenameForm(host, task);
        host.dom.activeInlineInputEl = input;
        focusTargets.set("rename", input);
        row.appendChild(form);
      } else {
        const titleBtn = host.el("button", "sns-slot-title", task.title, {
          "data-action": "open-task",
          "data-task-id": task.id,
          "data-ignore-swipe": "true"
        });
        titleBtn.type = "button";
        const fileDisplay = task.externalPath ?? `${task.id}.md`;
        titleBtn.title = `Open ${fileDisplay} (${k("task.openEdit", 2)})`;
        titleBtn.addEventListener("click", (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          if (longPressTriggered || horizontalDragCommitted) {
            return;
          }
          const wasSelected = host.laterSelectedIndex === i;
          host.selectLaterAt(i, host.viewModel.getSnapshot());
          if (isCoarseTouchDevice()) {
            if (host.mobile.twoTapTitleOpen && !wasSelected) {
              return;
            }
            if (host.mobile.tapTitleAction === "open-sub-agenda") {
              host.openSubAgenda(task.id);
            } else if (host.onOpenTask) {
              host.runAsync(async () => host.onOpenTask(task.id));
            }
            return;
          }
          if (host.mouse.titleClickAction === "open-sub-agenda") {
            host.openSubAgenda(task.id);
          } else if (host.mouse.titleClickAction === "open-edit" && host.onOpenTask) {
            host.runAsync(async () => host.onOpenTask(task.id));
          }
        });
        titleBtn.addEventListener("dblclick", (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          if (host.disposed || isCoarseTouchDevice() || longPressTriggered || horizontalDragCommitted) {
            return;
          }
          const action = host.mouse.titleDoubleClickAction;
          if (action === "open-sub-agenda") {
            host.openSubAgenda(task.id);
          } else if (action === "open-edit" && host.onOpenTask) {
            host.runAsync(async () => host.onOpenTask(task.id));
          } else if (action === "rename") {
            host.openRenameEditorForTask(task, false);
          }
        });
        titleBtn.addEventListener("auxclick", (ev) => {
          if (ev.button !== 1 || host.disposed) {
            return;
          }
          ev.preventDefault();
          ev.stopPropagation();
          const action = host.mouse.middleClickAction;
          if (action === "open-sub-agenda") {
            host.openSubAgenda(task.id);
          } else if (action === "open-edit" && host.onOpenTask) {
            host.runAsync(async () => host.onOpenTask(task.id));
          } else if (action === "done") {
            host.clearInlineEditors();
            host.pendingFocusTarget = "root";
            host.runAsync(() => host.viewModel.setTaskStatus(task.id, "done"));
          }
        });
        row.appendChild(titleBtn);
      }
      let durLabel = formatDurationBadge(task.duration, task.duration, 0);
      if (taskMap && task.links.length > 0) {
        const summary = calculateRollupSummary(task.id, taskMap, linkIndex);
        durLabel = formatDurationBadge(task.duration, summary.rollupMinutes, summary.linkedTodoCount);
      }
      row.appendChild(host.el("span", "sns-slot-duration", durLabel, { "data-role": "later-duration" }));
      const actions = host.el("div", "sns-later-actions");
      actions.appendChild(
        host.button(
          "\u2212",
          "sns-icon-btn",
          "dur-down",
          () => {
            const hadEditor = host.hasOpenInlineEditor();
            host.clearInlineEditors();
            if (hadEditor || stepDurationDown(task.duration) !== task.duration) {
              host.pendingFocusTarget = "root";
            }
            host.runAsync(() => host.viewModel.stepDuration(task.id, "down"));
          },
          {
            title: `Shorter (${k("task.durationDown")})`,
            extraAttrs: { "data-task-id": task.id }
          }
        )
      );
      actions.appendChild(
        host.button(
          "+",
          "sns-icon-btn",
          "dur-up",
          () => {
            const hadEditor = host.hasOpenInlineEditor();
            host.clearInlineEditors();
            if (hadEditor || stepDurationUp(task.duration) !== task.duration) {
              host.pendingFocusTarget = "root";
            }
            host.runAsync(() => host.viewModel.stepDuration(task.id, "up"));
          },
          {
            title: `Longer (${k("task.durationUp")})`,
            extraAttrs: { "data-task-id": task.id }
          }
        )
      );
      if (!isExternalTask(task)) {
        actions.appendChild(
          host.button(
            "\u21B3",
            "sns-icon-btn",
            "open-sub-agenda",
            () => host.openSubAgenda(task.id),
            {
              title: `Open as sub-agenda (${k("task.openSubAgenda", 2)})`,
              extraAttrs: { "data-task-id": task.id }
            }
          )
        );
      }
      actions.appendChild(
        host.button(
          "\u2192 Now",
          "sns-ghost-btn",
          "promote",
          () => {
            host.clearInlineEditors();
            host.pendingFocusTarget = "root";
            host.runAsync(() => host.viewModel.promoteToNow(task.id));
          },
          {
            title: `Promote to Now (${k("task.promote", 2)})`,
            extraAttrs: { "data-task-id": task.id }
          }
        )
      );
      actions.appendChild(
        host.button(
          "\u2713",
          "sns-icon-btn",
          "done",
          () => {
            host.clearInlineEditors();
            host.pendingFocusTarget = "root";
            host.runAsync(() => host.viewModel.setTaskStatus(task.id, "done"));
          },
          { title: `Done (${k("task.done")})`, extraAttrs: { "data-task-id": task.id } }
        )
      );
      actions.appendChild(
        host.button(
          "\xD7",
          "sns-icon-btn",
          "remove-from-later",
          () => {
            host.clearInlineEditors();
            host.pendingFocusTarget = "root";
            host.runAsync(() => host.viewModel.removeFromLater(task.id));
          },
          {
            title: `Remove from Later (${k("agenda.remove")})`,
            extraAttrs: { "data-task-id": task.id }
          }
        )
      );
      actions.appendChild(
        host.button(
          "\xB7\xB7\xB7",
          "sns-icon-btn",
          "later-menu",
          (ev) => {
            const mouseEv = ev;
            const pos = typeof mouseEv?.clientX === "number" && typeof mouseEv?.clientY === "number" ? { x: mouseEv.clientX, y: mouseEv.clientY } : void 0;
            host.openLaterTaskMenu(task, pos);
          },
          {
            title: "Task actions menu (\u2026)",
            extraAttrs: { "data-task-id": task.id }
          }
        )
      );
      row.appendChild(actions);
      row.addEventListener(
        "touchstart",
        (ev) => {
          if (isRenaming || rowConsumed) {
            activeTouchAllowed = false;
            return;
          }
          const firstTouch = ev.touches && ev.touches.length > 0 ? ev.touches[0] : null;
          if (firstTouch && isClientXAtScreenEdge(firstTouch.clientX, host.mobile.touchEdgeGuardPx)) {
            activeTouchAllowed = false;
            return;
          }
          activeTouchAllowed = true;
          ev.stopPropagation?.();
        }
      );
      row.addEventListener(
        "touchmove",
        (ev) => {
          if (!activeTouchAllowed) {
            return;
          }
          ev.stopPropagation?.();
          if (dragLock === "horizontal") {
            ev.preventDefault?.();
          }
        }
      );
      row.addEventListener("touchend", (ev) => {
        if (!activeTouchAllowed) {
          return;
        }
        activeTouchAllowed = false;
        ev.stopPropagation?.();
      });
      row.addEventListener("touchcancel", (ev) => {
        if (!activeTouchAllowed) {
          return;
        }
        activeTouchAllowed = false;
        clearLongPress();
        ev.stopPropagation?.();
      });
      row.addEventListener("pointerdown", (ev) => {
        if (isRenaming || rowConsumed || activePointerId !== null || !Number.isFinite(ev.clientX)) {
          return;
        }
        if (ev.button !== void 0 && ev.button !== 0) {
          return;
        }
        const target = ev.target;
        if (target && typeof target.closest === "function" && (target.closest(".sns-later-actions button") || target.closest("input") || target.closest("form"))) {
          return;
        }
        if (isTouchEdgeGesture(ev, host.mobile.touchEdgeGuardPx)) {
          return;
        }
        ev.stopPropagation?.();
        clearGestureResetTimer();
        activePointerId = ev.pointerId;
        longPressPointerId = null;
        startX = ev.clientX;
        startY = typeof ev.clientY === "number" && Number.isFinite(ev.clientY) ? ev.clientY : 0;
        lastClientX = startX;
        lastClientY = startY;
        pendingDeltaX = 0;
        dragLock = "pending";
        longPressTriggered = false;
        horizontalDragCommitted = false;
        clearLongPress();
        if (host.mobile.laterLongPressAction !== "none") {
          longPressTimer = setTimeout(() => {
            longPressTimer = null;
            if (activePointerId !== null && dragLock === "pending" && !host.disposed && !rowConsumed && row.parentElement !== null && row.isConnected !== false && host.mobile.laterLongPressAction !== "none") {
              const action = host.mobile.laterLongPressAction;
              longPressTriggered = true;
              longPressPointerId = activePointerId;
              activePointerId = null;
              if (action === "promote" || action === "remove" || action === "done") {
                rowConsumed = true;
              }
              executeLaterGestureAction(host, task, action, { x: lastClientX, y: lastClientY });
            }
          }, 400);
        }
      });
      row.addEventListener("pointermove", (ev) => {
        if (activePointerId === null || ev.pointerId !== activePointerId || !Number.isFinite(ev.clientX)) {
          return;
        }
        ev.stopPropagation?.();
        lastClientX = ev.clientX;
        lastClientY = typeof ev.clientY === "number" && Number.isFinite(ev.clientY) ? ev.clientY : lastClientY;
        const dx = ev.clientX - startX;
        const dy = (typeof ev.clientY === "number" && Number.isFinite(ev.clientY) ? ev.clientY : startY) - startY;
        const absX = Math.abs(dx);
        const absY = Math.abs(dy);
        if (absX > host.mobile.dragStartSlopPx || absY > host.mobile.dragStartSlopPx) {
          clearLongPress();
        }
        if (dragLock === "pending") {
          const slop = host.mobile.dragStartSlopPx;
          if (absX < slop && absY < slop) {
            return;
          }
          const hasAnySwipeAction = host.mobile.laterSwipeRightAction !== "none" || host.mobile.laterSwipeLeftAction !== "none";
          if (absY >= absX || !hasAnySwipeAction) {
            dragLock = "vertical";
            activePointerId = null;
            return;
          }
          dragLock = "horizontal";
          host.isDraggingCard = true;
          row.classList.add("is-dragging");
          safeSetPointerCapture(row, ev.pointerId);
        }
        if (dragLock === "horizontal") {
          pendingDeltaX = dx;
          if (typeof globalThis.requestAnimationFrame === "function") {
            if (host.swipeRafId === null) {
              host.swipeRafId = globalThis.requestAnimationFrame(() => {
                host.swipeRafId = null;
                if (!host.disposed && activePointerId !== null && dragLock === "horizontal") {
                  applyLaterDragFrame(pendingDeltaX);
                }
              });
            }
          } else {
            applyLaterDragFrame(pendingDeltaX);
          }
        }
      });
      const finishLaterDrag = (ev, cancelled) => {
        clearLongPress();
        if (longPressPointerId !== null && ev.pointerId === longPressPointerId) {
          longPressPointerId = null;
          scheduleGestureFlagReset();
          return;
        }
        if (activePointerId === null || ev.pointerId !== activePointerId) {
          return;
        }
        const wasHorizontal = dragLock === "horizontal";
        const deltaX = cancelled || !wasHorizontal || !Number.isFinite(ev.clientX) ? 0 : ev.clientX - startX;
        const pointerId = activePointerId;
        activePointerId = null;
        dragLock = "pending";
        if (wasHorizontal) {
          cancelSwipeRaf();
          host.isDraggingCard = false;
          safeReleasePointerCapture(row, pointerId);
          row.classList.remove(
            "is-dragging",
            "swipe-right-active",
            "swipe-left-active",
            "swipe-tone-positive",
            "swipe-tone-destructive",
            "swipe-tone-accent"
          );
          row.style.transform = "";
          horizontalDragCommitted = true;
          scheduleGestureFlagReset();
          const pending = host.deferredSnapshot;
          host.deferredSnapshot = null;
          let committed = false;
          const gesturePos = Number.isFinite(ev.clientX) && Number.isFinite(ev.clientY) ? { x: ev.clientX, y: ev.clientY } : void 0;
          if (!cancelled && !rowConsumed) {
            if (deltaX >= host.swipeThresholdPx && host.mobile.laterSwipeRightAction !== "none") {
              const action = host.mobile.laterSwipeRightAction;
              committed = true;
              if (action === "promote" || action === "remove" || action === "done") {
                rowConsumed = true;
              }
              executeLaterGestureAction(host, task, action, gesturePos);
            } else if (deltaX <= -host.swipeThresholdPx && host.mobile.laterSwipeLeftAction !== "none") {
              const action = host.mobile.laterSwipeLeftAction;
              committed = true;
              if (action === "promote" || action === "remove" || action === "done") {
                rowConsumed = true;
              }
              executeLaterGestureAction(host, task, action, gesturePos);
            }
          }
          if (!committed && pending && !host.disposed) {
            host.renderSnapshot(pending);
          }
        }
      };
      row.addEventListener("pointerup", (ev) => finishLaterDrag(ev, false));
      row.addEventListener("pointercancel", (ev) => finishLaterDrag(ev, true));
      row.addEventListener("lostpointercapture", (ev) => {
        if (ev.target && ev.target !== row) {
          return;
        }
        finishLaterDrag(ev, true);
      });
      list.appendChild(row);
    }
    drawer.appendChild(list);
    return drawer;
  }
  function toCoreTaskSlot(slot) {
    return {
      kind: "task",
      task: slot.task,
      start: slot.start,
      end: slot.end,
      durationMinutes: slot.rollupDurationMinutes,
      linkedTodoCount: slot.linkedTodoCount,
      anchored: slot.anchored
    };
  }
  function populateTaskInspectorPanel(container, host, snapshot) {
    clearElement(container);
    const k = (action, maxSpecs = 1) => formatActionKeyLabel(host.keybindings, action, maxSpecs, " / ");
    const head = host.el("div", "sns-inspector-header");
    const closeBtn = host.button(
      "\xD7",
      "sns-ghost-icon",
      "close-inspector",
      () => {
        host.toggleInspector(host.viewModel.getSnapshot());
      },
      { title: `Close inspector (Esc / ${k("task.inspect")})` }
    );
    let titleText = "Inspector \u2014 No task selected";
    const metaLines = [];
    const appendTaskDetails = (task, agendaSlot) => {
      titleText = `Inspector \u2014 ${task.title}`;
      const needsLookup = task.links.length > 0 || agendaSlot !== void 0 && Boolean(task.body && task.body.length > 0);
      const lookup = needsLookup ? host.getStateLookup() : null;
      const taskMap = lookup?.taskMap ?? null;
      const linkIndex = lookup?.linkIndex;
      const activeSubParentId = agendaSlot !== void 0 ? snapshot.activeSubAgendaParentId : null;
      const inspectorExcludeIds = activeSubParentId ? [activeSubParentId] : void 0;
      const summary = taskMap && task.links.length > 0 ? calculateRollupSummary(task.id, taskMap, linkIndex, inspectorExcludeIds) : null;
      const ownMinutes = normalizeDuration(task.duration);
      const savedRollup = summary ? summary.rollupMinutes : ownMinutes;
      const childSum = Math.max(0, savedRollup - ownMinutes);
      const stoneInfo = task.anchored && task.due ? ` \xB7 Stone due: ${task.due}` : " \xB7 Liquid";
      const doneInfo = task.status === "done" ? ` \xB7 Done (0m in Agenda; saved ${formatDuration(savedRollup)})` : "";
      const fileLabel = task.externalPath ? `${task.externalPath} (read-only)` : `${task.id}.md`;
      metaLines.push({ text: `File: ${fileLabel}`, role: "inspector-file" });
      metaLines.push({
        text: `Duration: own ${formatDuration(ownMinutes)} + ${formatDuration(childSum)} children = ${formatDuration(savedRollup)} rollup${stoneInfo}${doneInfo}`,
        role: "inspector-duration"
      });
      const descendants = summary ? summary.descendants : [];
      if (descendants.length > 0 && taskMap) {
        const childTitles = descendants.slice(0, 4).map((id) => {
          const child = taskMap.get(id);
          return child ? `${child.title} (${formatDuration(normalizeDuration(child.duration))})` : id;
        }).join(", ");
        const more = descendants.length > 4 ? ` +${descendants.length - 4} more` : "";
        metaLines.push({
          text: `Linked todo subtasks (${descendants.length}): ${childTitles}${more}`,
          role: "inspector-links"
        });
      } else {
        metaLines.push({ text: "Linked todo subtasks: none", role: "inspector-links" });
      }
      if (agendaSlot && taskMap) {
        const preview = buildSubAgendaPreview(toCoreTaskSlot(agendaSlot), taskMap, {
          timeOptions: host.viewModel.timeOptions,
          hideDone: snapshot.hideDone,
          linkIndex,
          excludeIds: inspectorExcludeIds
        });
        if (preview) {
          const shown = preview.items.map((item) => {
            const doneMark = item.isDone ? "\u2713 " : "";
            return `${item.startFormatted} ${doneMark}${item.title} (${item.durationFormatted})`;
          }).join(" \xB7 ");
          const more = preview.hiddenMoreCount > 0 ? ` +${preview.hiddenMoreCount} more` : "";
          metaLines.push({
            text: `Sub-Agenda preview: ${shown}${more}`,
            role: "sub-agenda-preview"
          });
        }
      }
    };
    if (host.laterDrawerOpen) {
      const rawLaterIdx = Number.isFinite(host.laterSelectedIndex) ? Math.trunc(host.laterSelectedIndex) : 0;
      const clampedLaterIdx = snapshot.laterTasks.length > 0 ? Math.max(0, Math.min(snapshot.laterTasks.length - 1, rawLaterIdx)) : -1;
      const task = clampedLaterIdx >= 0 ? snapshot.laterTasks[clampedLaterIdx] : void 0;
      if (task) {
        appendTaskDetails(task);
      } else {
        metaLines.push({ text: "No deferred task selected." });
      }
    } else if (snapshot.phase === "triage") {
      if (snapshot.triageCard) {
        appendTaskDetails(snapshot.triageCard);
      } else {
        metaLines.push({ text: "Triage queue is clear." });
      }
    } else if (snapshot.phase === "agenda") {
      let slot = host.materializingGhostKey !== null ? snapshot.timeline.find(
        (s) => s.kind === "ghost" && ghostKey(s.ghost) === host.materializingGhostKey
      ) : host.selectedSlotKey ? snapshot.timeline.find((s) => slotKey(s) === host.selectedSlotKey) : void 0;
      if (!slot && host.materializingGhostKey !== null) {
        titleText = "Inspector \u2014 Ephemeral Ghost Slot (closed)";
        metaLines.push({
          text: "Window: closed \xB7 Gap absorbed by advancing time.",
          role: "inspector-ghost-window"
        });
        metaLines.push({
          text: "Press Enter to add task or Escape to cancel."
        });
      } else {
        if (!slot && snapshot.timeline.length > 0) {
          const rawIdx = Number.isFinite(host.selectedIndex) ? Math.trunc(host.selectedIndex) : 0;
          const clampedIdx = Math.max(0, Math.min(snapshot.timeline.length - 1, rawIdx));
          slot = snapshot.timeline[clampedIdx];
        }
        if (!slot) {
          metaLines.push({ text: "No Agenda slot selected." });
        } else if (slot.kind === "ghost") {
          titleText = `Inspector \u2014 Ephemeral Ghost Slot (${formatDuration(slot.durationMinutes)})`;
          metaLines.push({
            text: `Window: ${slot.startFormatted} \u2013 ${slot.endFormatted} \xB7 Precedes stone: ${slot.ghost.beforeStoneTaskId}`,
            role: "inspector-ghost-window"
          });
          metaLines.push({
            text: `Press ${k("ghost.materialize", 2)} to materialize into a flat .md task file.`
          });
        } else {
          appendTaskDetails(slot.task, slot);
        }
      }
    }
    head.appendChild(
      host.el("span", "sns-inspector-title", titleText, { "data-role": "inspector-title" })
    );
    head.appendChild(closeBtn);
    container.appendChild(head);
    const meta = host.el("div", "sns-inspector-meta");
    for (const line of metaLines) {
      meta.appendChild(
        host.el(
          "div",
          line.role === "sub-agenda-preview" ? "sns-inspector-line sns-inspector-preview" : "sns-inspector-line",
          line.text,
          line.role ? { "data-role": line.role } : void 0
        )
      );
    }
    container.appendChild(meta);
  }
  function renderTaskInspectorPanel(host, snapshot) {
    const panel = host.el("section", "sns-inspector", void 0, {
      "data-role": "task-inspector",
      "data-ignore-swipe": "true"
    });
    host.dom.inspectorEl = panel;
    populateTaskInspectorPanel(panel, host, snapshot);
    return panel;
  }
  function updateTaskInspectorInPlace(host, snapshot) {
    if (!host.inspectorOpen || !host.dom.inspectorEl) {
      return;
    }
    populateTaskInspectorPanel(host.dom.inspectorEl, host, snapshot);
  }
  function getContextualHints(host, snapshot) {
    const k = (action, maxSpecs = 1) => formatActionKeyLabel(host.keybindings, action, maxSpecs);
    const navPair = `${k("nav.down")}/${k("nav.up")}`;
    const movePair = `${k("task.reorderDown")}/${k("task.reorderUp")}`;
    const durPair = `${k("task.durationUp")}/${k("task.durationDown")}`;
    const subOpenKey = k("task.openSubAgenda", 2).split("/").pop() ?? k("task.openSubAgenda");
    const subBackKey = k("subAgenda.back");
    if (host.laterDrawerOpen) {
      return [
        { key: navPair, label: "nav" },
        { key: k("task.promote"), label: "now" },
        { key: durPair, label: "dur" },
        { key: k("task.rename"), label: "rename" },
        { key: k("task.done"), label: "done" },
        { key: k("agenda.remove"), label: "remove" },
        { key: "Esc", label: "close" }
      ];
    }
    if (snapshot.phase === "dump") {
      if (host.dumpNormalMode) {
        return [
          { key: "i", label: "type" },
          { key: k("phase.triage"), label: "triage" },
          { key: k("phase.agenda"), label: "agenda" },
          { key: k("phase.next"), label: "next" },
          { key: k("overlay.help"), label: "keys" }
        ];
      }
      return [
        { key: "Enter", label: "capture" },
        { key: "Esc", label: `normal (${k("phase.triage")}/${k("phase.agenda")})` },
        { key: k("phase.next"), label: "phase" },
        { key: "Alt+1-3", label: "jump" }
      ];
    }
    if (snapshot.phase === "triage") {
      return [
        { key: k("triage.later"), label: "later" },
        { key: k("triage.now"), label: "now" },
        { key: durPair, label: "dur" },
        { key: k("task.done"), label: "done" },
        { key: k("triage.acceptAll"), label: "all" },
        { key: k("task.rename"), label: "rename" },
        { key: k("history.undo"), label: "undo" }
      ];
    }
    if (snapshot.pendingTriagePrompt && !snapshot.activeSubAgendaParentId) {
      return [
        { key: "r", label: "replace" },
        { key: "n", label: "no export" },
        { key: "a/Enter", label: "append" },
        { key: k("history.undo"), label: "undo" }
      ];
    }
    if (snapshot.selectedTaskIds.length > 0) {
      return snapshot.activeSubAgendaParentId ? [
        { key: k("task.group"), label: "group" },
        { key: k("task.elevate"), label: "elevate" },
        { key: k("task.elevateToRoot"), label: "root top" },
        { key: k("agenda.toggleSelect"), label: "mark" },
        { key: "Esc", label: "clear" }
      ] : [
        { key: k("task.group"), label: "group" },
        { key: k("agenda.toggleSelect"), label: "mark" },
        { key: "Esc", label: "clear" }
      ];
    }
    if (snapshot.arrangeMode) {
      return snapshot.activeSubAgendaParentId ? [
        { key: navPair, label: "nav" },
        { key: "\u2192", label: "nest above" },
        { key: "\u2190", label: "elevate" },
        { key: k("agenda.toggleSelect"), label: "mark" },
        { key: k("task.group"), label: "group" },
        { key: "Esc", label: "done" }
      ] : [
        { key: navPair, label: "nav" },
        { key: "\u2192", label: "nest above" },
        { key: k("agenda.toggleSelect"), label: "mark" },
        { key: k("task.group"), label: "group" },
        { key: k("task.elevate"), label: "ungroup" },
        { key: "Esc", label: "done" }
      ];
    }
    const selected = snapshot.timeline[host.selectedIndex];
    if (host.searchQuery) {
      return [
        { key: `${k("view.searchNext")}/${k("view.searchPrev")}`, label: "match" },
        { key: "Esc", label: "clear" },
        {
          key: selected?.kind === "ghost" ? k("ghost.materialize") : k("task.openEdit"),
          label: selected?.kind === "ghost" ? "fill" : "open"
        }
      ];
    }
    if (selected?.kind === "ghost") {
      return [
        { key: k("ghost.materialize", 2).split("/").pop() ?? "Enter", label: "fill gap" },
        { key: navPair, label: "nav" },
        { key: k("view.search"), label: "find" },
        { key: k("overlay.help"), label: "keys" }
      ];
    }
    const doneHintLabel = selected?.kind === "task" && selected.task.status === "done" ? "todo" : "done";
    if (selected?.kind === "task" && selected.anchored) {
      return snapshot.activeSubAgendaParentId ? [
        { key: navPair, label: "nav" },
        { key: durPair, label: "dur" },
        { key: k("task.setStoneTime"), label: "time" },
        { key: subBackKey, label: "back" },
        { key: k("task.done"), label: doneHintLabel },
        { key: k("overlay.help"), label: "keys" }
      ] : [
        { key: navPair, label: "nav" },
        { key: durPair, label: "dur" },
        { key: k("task.setStoneTime"), label: "time" },
        { key: k("task.toggleStone"), label: "liquid" },
        { key: k("task.done"), label: doneHintLabel },
        { key: k("overlay.help"), label: "keys" }
      ];
    }
    return snapshot.activeSubAgendaParentId ? [
      { key: navPair, label: "nav" },
      { key: movePair, label: "move" },
      { key: k("task.quickAdd"), label: "sub" },
      { key: subOpenKey, label: "open sub" },
      { key: subBackKey, label: "back" },
      { key: k("task.done"), label: doneHintLabel },
      { key: k("overlay.help"), label: "keys" }
    ] : [
      { key: navPair, label: "nav" },
      { key: movePair, label: "move" },
      { key: k("task.quickAdd"), label: "add" },
      { key: durPair, label: "dur" },
      { key: k("task.toggleStone"), label: "stone" },
      { key: k("task.done"), label: doneHintLabel },
      { key: k("overlay.help"), label: "keys" }
    ];
  }
  function refreshKeyhintsInPlace(host, snapshot) {
    if (!host.dom.keyhintsEl) {
      return;
    }
    clearElement(host.dom.keyhintsEl);
    for (const item of getContextualHints(host, snapshot)) {
      const pair = host.el("span", "sns-keyhint");
      pair.appendChild(host.el("kbd", "sns-kbd", item.key));
      pair.appendChild(host.el("span", void 0, item.label));
      host.dom.keyhintsEl.appendChild(pair);
    }
  }
  var STATUS_MD_LINK_RE = /"([^"\n]+\.md)"|(→\s+)([^\n"'<>]+?\.md)|(\(\s*snapshot saved to\s+)([^\n"'<>()]+?\.md)(?=\))|([^\s"'()<>]+\.md)/gi;
  function renderStatusElement(host, snapshot) {
    if (!snapshot.statusMessage) {
      return null;
    }
    const toneClass = snapshot.statusTone === "error" ? "is-error" : "is-info";
    const message = snapshot.statusMessage;
    if (!host.onOpenFile) {
      return host.el("span", `sns-status ${toneClass}`, message, {
        "data-role": "status"
      });
    }
    const matches = [];
    STATUS_MD_LINK_RE.lastIndex = 0;
    let match;
    while ((match = STATUS_MD_LINK_RE.exec(message)) !== null) {
      const quotedPath = match[1];
      if (quotedPath !== void 0) {
        if (quotedPath) {
          matches.push({
            start: match.index,
            end: match.index + match[0].length,
            path: quotedPath,
            quoted: true
          });
        }
        continue;
      }
      const arrowPrefix = match[2];
      const arrowPath = match[3];
      if (arrowPrefix !== void 0 && arrowPath !== void 0) {
        matches.push({
          start: match.index + arrowPrefix.length,
          end: match.index + match[0].length,
          path: arrowPath,
          quoted: false
        });
        continue;
      }
      const snapshotPrefix = match[4];
      const snapshotPath = match[5];
      if (snapshotPrefix !== void 0 && snapshotPath !== void 0) {
        matches.push({
          start: match.index + snapshotPrefix.length,
          end: match.index + match[0].length,
          path: snapshotPath,
          quoted: false
        });
        continue;
      }
      const barePath = match[6];
      if (barePath) {
        matches.push({
          start: match.index,
          end: match.index + match[0].length,
          path: barePath,
          quoted: false
        });
      }
    }
    if (matches.length === 0) {
      return host.el("span", `sns-status ${toneClass}`, message, {
        "data-role": "status"
      });
    }
    const statusEl = host.el("span", `sns-status ${toneClass}`, void 0, {
      "data-role": "status"
    });
    let cursor = 0;
    for (const item of matches) {
      if (item.start > cursor) {
        statusEl.appendChild(host.el("span", "", message.slice(cursor, item.start)));
      }
      if (item.quoted) {
        statusEl.appendChild(host.el("span", "", '"'));
      }
      const linkBtn = host.el("button", "sns-status-link", item.path, {
        type: "button",
        "data-role": "status-link",
        "data-path": item.path,
        title: `Open ${item.path}`
      });
      linkBtn.addEventListener("click", (ev) => {
        ev.preventDefault?.();
        ev.stopPropagation?.();
        if (!host.disposed && host.onOpenFile) {
          host.runAsync(async () => host.onOpenFile(item.path));
        }
      });
      statusEl.appendChild(linkBtn);
      if (item.quoted) {
        statusEl.appendChild(host.el("span", "", '"'));
      }
      cursor = item.end;
    }
    if (cursor < message.length) {
      statusEl.appendChild(host.el("span", "", message.slice(cursor)));
    }
    return statusEl;
  }
  function updateFooterStatusInPlace(host, snapshot) {
    const dom = host.dom;
    if (!dom.footerStatusEl) {
      return;
    }
    if (dom.lastRenderedStatusMessage === snapshot.statusMessage && dom.lastRenderedStatusTone === snapshot.statusTone) {
      return;
    }
    clearElement(dom.footerStatusEl);
    const statusEl = renderStatusElement(host, snapshot);
    if (statusEl) {
      dom.footerStatusEl.appendChild(statusEl);
    }
    dom.lastRenderedStatusMessage = snapshot.statusMessage;
    dom.lastRenderedStatusTone = snapshot.statusTone;
  }
  function renderFooter(host, snapshot) {
    const footer = host.el("footer", "sns-footer");
    const statusWrap = host.el("div", "sns-footer-status");
    host.dom.footerStatusEl = statusWrap;
    const statusEl = renderStatusElement(host, snapshot);
    if (statusEl) {
      statusWrap.appendChild(statusEl);
    }
    footer.appendChild(statusWrap);
    const hints = host.el("div", "sns-keyhints", void 0, { "data-role": "keyhints" });
    host.dom.keyhintsEl = hints;
    refreshKeyhintsInPlace(host, snapshot);
    footer.appendChild(hints);
    return footer;
  }
  function renderHelpOverlay(host) {
    const backdrop = host.el("div", "sns-help-backdrop", void 0, {
      "data-role": "help-overlay",
      "data-ignore-swipe": "true"
    });
    backdrop.addEventListener("click", () => {
      if (!host.disposed) {
        host.toggleHelpOverlay(host.viewModel.getSnapshot());
      }
    });
    const dialog = host.el("div", "sns-help-dialog", void 0, {
      "data-role": "help-dialog",
      "data-ignore-swipe": "true"
    });
    host.dom.helpDialogEl = dialog;
    dialog.addEventListener("click", (ev) => {
      ev.stopPropagation();
    });
    const k = (action, maxSpecs = 1) => formatActionKeyLabel(host.keybindings, action, maxSpecs, " / ");
    const head = host.el("div", "sns-help-header");
    head.appendChild(host.el("span", "sns-help-title", "Keyboard shortcuts"));
    head.appendChild(
      host.button(
        "\xD7",
        "sns-ghost-icon",
        "close-help",
        () => {
          host.toggleHelpOverlay(host.viewModel.getSnapshot());
        },
        { title: `Close (Esc / ${k("overlay.help")})` }
      )
    );
    dialog.appendChild(head);
    const groups = [
      {
        title: "Global",
        rows: [
          [`${k("phase.dump")} / ${k("phase.triage")} / ${k("phase.agenda")}`, "Switch Dump / Triage / Agenda"],
          ["Alt+1/2/3", "Jump directly (even while typing)"],
          [`${k("phase.next")} / ${k("phase.prev")}`, "Cycle phase forward / backward"],
          [k("task.quickAdd"), "Quick-add here (below cursor / next in Triage)"],
          [k("drawer.later"), "Toggle Later drawer"],
          [`${k("history.undo")} / ${k("history.redo")}`, "Undo / Redo"],
          [k("workspace.reload"), "Sync from Vault"],
          [k("overlay.help"), "Toggle this guide"]
        ]
      },
      {
        title: "Brain Dump & Triage",
        rows: [
          ["Enter", 'Capture thought (type "done" to finish)'],
          ["Esc", `Exit input \u2192 Normal mode (then ${k("phase.triage")}/${k("phase.agenda")}, i to type)`],
          ["Esc Esc", "Finish Dump \u2192 Triage / Agenda"],
          [k("triage.later", 2), "Triage \u2192 Later"],
          [k("triage.now", 2), "Triage \u2192 Now"],
          [`${k("task.durationUp")} / ${k("task.durationDown")} / ${k("task.done")}`, "Step duration / Mark done"],
          [`${k("triage.acceptAll")} / ${k("task.rename")} / ${k("task.openEdit")}`, "Accept all / Rename / Open note"]
        ]
      },
      {
        title: "Agenda",
        rows: [
          [
            `${k("nav.down")}/${k("nav.up")}  ${k("nav.top")}/${k("nav.bottom")} ${k("nav.halfPageDown")}/${k("nav.halfPageUp")}`,
            "Move selection"
          ],
          [`${k("view.search")}  ${k("view.searchNext")} / ${k("view.searchPrev")}`, "Find task / Next & prev"],
          [`${k("task.reorderDown")} / ${k("task.reorderUp")}`, "Reorder liquid task"],
          [`${k("task.durationUp")} / ${k("task.durationDown")}`, "Step duration"],
          [`${k("task.toggleStone")} / ${k("task.setStoneTime")}`, "Toggle Stone at position / Set time"],
          [`${k("task.rename")} / ${k("task.inspect")} / ${k("task.defer")}`, "Rename / Inspect / Defer to Later"],
          [`${k("task.done", 2)} / ${k("agenda.clearDone")} / ${k("agenda.remove")}`, "Toggle done / Clear done / Remove"],
          [`${k("agenda.toggleHideDone")} / ${k("agenda.toggleArrangeMode")}`, "Hide done / Arrange mode"],
          [
            k("task.openEdit", 2) === k("ghost.materialize", 2) ? k("task.openEdit", 2) : `${k("task.openEdit")} / ${k("ghost.materialize", 2)}`,
            "Open note / Materialize ghost"
          ],
          [`${k("task.openSubAgenda", 2)}  ${k("subAgenda.back", 2)}`, "Open task as sub-agenda / Back"],
          [`${k("agenda.toggleSelect")} / ${k("task.group")}`, "Mark tasks / Group into sub-agenda"],
          [`${k("task.elevate")} / ${k("task.elevateToRoot")}`, "Elevate up (or ungroup) / Elevate to top of root"],
          [`${k("agenda.export")} / ${k("agenda.loadFile")} / ${k("triage.loadFile")}`, "Export .md / Load \u2192 Agenda / Triage"]
        ]
      }
    ];
    const grid = host.el("div", "sns-help-grid");
    for (const group of groups) {
      const col = host.el("div", "sns-help-group");
      col.appendChild(host.el("div", "sns-section-label", group.title));
      for (const [k2, desc] of group.rows) {
        const row = host.el("div", "sns-help-row");
        row.appendChild(host.el("kbd", "sns-kbd", k2));
        row.appendChild(host.el("span", "sns-help-desc", desc));
        col.appendChild(row);
      }
      grid.appendChild(col);
    }
    dialog.appendChild(grid);
    backdrop.appendChild(dialog);
    return backdrop;
  }

  // src/obsidian/views/phase-dump.ts
  function renderDumpPhase(host, snapshot) {
    const section = host.el("div", "sns-dump-section", void 0, { "data-role": "dump-view" });
    const stage = host.el("div", "sns-dump-stage", void 0, { "data-role": "dump-stage" });
    const promptRow = host.el(
      "div",
      `sns-dump-prompt${host.dumpNormalMode ? " is-normal" : ""}`,
      void 0,
      {
        "data-role": "dump-prompt",
        "data-dump-mode": host.dumpNormalMode ? "normal" : "insert"
      }
    );
    host.dom.dumpPromptEl = promptRow;
    const input = host.el("textarea", "sns-dump-input", void 0, {
      "data-role": "dump-input",
      "data-focus-key": "dump",
      enterkeyhint: "send",
      rows: "1"
    });
    input.placeholder = "Write a thought\u2026";
    input.value = host.dumpDraft;
    const autoResize = () => {
      if (typeof input.style === "object" && input.style !== null) {
        input.style.height = "auto";
        if (typeof input.scrollHeight === "number" && input.scrollHeight > 0) {
          input.style.height = `${input.scrollHeight}px`;
        }
      }
    };
    autoResize();
    const submit = () => {
      const value = input.value ?? "";
      const trimmed = value.trim();
      if (trimmed.length === 0) {
        return;
      }
      const isDone = trimmed.toLowerCase() === "done";
      host.dumpDraft = "";
      host.dumpNormalMode = false;
      input.value = "";
      autoResize();
      host.pendingFocusTarget = isDone ? "root" : "dump";
      host.runAsync(() => host.viewModel.submitDumpLine(value));
    };
    input.addEventListener("focus", () => {
      host.pendingFocusTarget = null;
      if (host.dumpNormalMode && !host.disposed) {
        host.setDumpNormalMode(false, host.viewModel.getSnapshot());
      }
    });
    input.addEventListener("input", () => {
      host.pendingFocusTarget = null;
      host.dumpDraft = input.value ?? "";
      autoResize();
    });
    input.addEventListener("keydown", (ev) => {
      if (!ev || typeof ev.key !== "string") {
        return;
      }
      const altPhase = getAltPhaseShortcut(ev);
      if (altPhase) {
        ev.preventDefault();
        ev.stopPropagation();
        host.switchToPhase(altPhase);
        return;
      }
      if (!isPrintableDomKey(ev)) {
        const normalized = normalizeDomKeyEvent(ev);
        if (matchesControlAction(normalized, host.keybindings, "phase.prev")) {
          ev.preventDefault();
          ev.stopPropagation();
          host.cyclePhase("dump", -1);
          return;
        }
        if (matchesControlAction(normalized, host.keybindings, "phase.next")) {
          ev.preventDefault();
          ev.stopPropagation();
          host.cyclePhase("dump", 1);
          return;
        }
      }
      if (ev.key === "Enter" && !ev.shiftKey) {
        ev.preventDefault();
        ev.stopPropagation();
        submit();
      } else if (ev.key === "Escape") {
        ev.preventDefault();
        ev.stopPropagation();
        host.setDumpNormalMode(true, host.viewModel.getSnapshot());
        input.blur?.();
        host.dom.rootEl?.focus?.();
      } else if (ev.ctrlKey && !ev.metaKey && !ev.altKey && ev.key.toLowerCase() === "d") {
        ev.preventDefault();
        ev.stopPropagation();
        host.dumpDraft = "";
        host.dumpNormalMode = false;
        input.value = "";
        autoResize();
        host.pendingFocusTarget = "root";
        host.runAsync(() => host.viewModel.finishDump());
      } else {
        const handled = handleInlineInputEditShortcuts(ev, input, (value) => {
          host.dumpDraft = value;
        });
        if (handled) {
          autoResize();
        }
      }
    });
    promptRow.appendChild(input);
    stage.appendChild(promptRow);
    const metaRow = host.el("div", "sns-dump-meta");
    const countEl = host.el(
      "span",
      "sns-dump-count",
      snapshot.triageCount === 0 ? "" : `${snapshot.triageCount} queued`,
      { "data-role": "dump-queue-count" }
    );
    host.dom.dumpCountEl = countEl;
    metaRow.appendChild(countEl);
    stage.appendChild(metaRow);
    section.addEventListener("click", () => {
      if (!host.disposed && !host.dumpNormalMode && host.doc.activeElement !== input) {
        input.focus?.();
      }
    });
    section.appendChild(stage);
    return { section, input };
  }
  function updateDumpPhaseInPlace(host, snapshot) {
    const dom = host.dom;
    dom.lastRenderedState = host.viewModel.engine.state;
    if (dom.dumpPromptEl) {
      const prevMode = dom.dumpPromptEl.getAttribute("data-dump-mode");
      const nextMode = host.dumpNormalMode ? "normal" : "insert";
      if (prevMode !== nextMode) {
        dom.dumpPromptEl.classList.toggle("is-normal", host.dumpNormalMode);
        dom.dumpPromptEl.setAttribute("data-dump-mode", nextMode);
        refreshKeyhintsInPlace(host, snapshot);
      }
    }
    updateHeaderChromeInPlace(host, snapshot);
    if (dom.dumpCountEl) {
      dom.dumpCountEl.textContent = snapshot.triageCount === 0 ? "" : `${snapshot.triageCount} queued`;
    }
    if (dom.dumpInputEl && dom.dumpInputEl.value !== host.dumpDraft) {
      dom.dumpInputEl.value = host.dumpDraft;
      if (typeof dom.dumpInputEl.style === "object" && dom.dumpInputEl.style !== null) {
        dom.dumpInputEl.style.height = "auto";
        if (typeof dom.dumpInputEl.scrollHeight === "number" && dom.dumpInputEl.scrollHeight > 0) {
          dom.dumpInputEl.style.height = `${dom.dumpInputEl.scrollHeight}px`;
        }
      }
    }
    updateFooterStatusInPlace(host, snapshot);
    const target = host.pendingFocusTarget;
    host.pendingFocusTarget = null;
    const dumpIsActivelyFocused = dom.dumpInputEl !== null && host.doc.activeElement === dom.dumpInputEl && !host.dumpNormalMode;
    if (target === "dump" && dom.dumpInputEl) {
      dom.dumpInputEl.focus?.();
    } else if (target === "root" && dom.rootEl && !dumpIsActivelyFocused) {
      dom.rootEl.focus?.();
    }
  }

  // src/obsidian/views/phase-triage.ts
  function renderTriagePhase(host, snapshot, focusTargets) {
    const section = host.el("div", "sns-triage-section", void 0, { "data-role": "triage-view" });
    if (!snapshot.triageCard) {
      const emptyWrap = host.el("div", "sns-empty-state");
      emptyWrap.appendChild(host.el("div", "sns-empty", "Queue clear."));
      emptyWrap.appendChild(
        host.button(
          "Open Agenda \u2192",
          "sns-ghost-btn is-accent",
          "phase-agenda",
          () => {
            host.switchToPhase("agenda");
          },
          { title: `Switch to Agenda (${formatActionKeyLabel(host.keybindings, "phase.agenda", 1)} / Enter)` }
        )
      );
      emptyWrap.appendChild(
        host.button(
          "+ Quick-add thought",
          "sns-ghost-btn",
          "triage-empty-add",
          () => {
            host.openAppendEditor(host.viewModel.getSnapshot());
          },
          { title: `Quick-add thought (${formatActionKeyLabel(host.keybindings, "task.quickAdd", 1)})` }
        )
      );
      if (host.onLoadFile) {
        emptyWrap.appendChild(
          host.button(
            "Load .md file\u2026",
            "sns-ghost-btn",
            "triage-load-file",
            () => {
              host.runAsync(async () => host.onLoadFile("triage"));
            },
            { title: `Load a Markdown file into Triage (${formatActionKeyLabel(host.keybindings, "triage.loadFile", 1)})` }
          )
        );
      }
      section.appendChild(emptyWrap);
      return section;
    }
    section.appendChild(
      renderSwipeCard(host, snapshot.triageCard, snapshot.triageCount, focusTargets)
    );
    const triageTask = snapshot.triageCard;
    const controls = host.el("div", "sns-triage-actions");
    controls.appendChild(
      host.renderKeyedAction(
        formatActionKeyLabel(host.keybindings, "triage.later", 1),
        "\u2190 Later",
        "sns-ghost-btn sns-btn-later",
        "triage-later",
        () => {
          host.clearInlineEditors();
          host.pendingFocusTarget = "root";
          host.runAsync(() => host.viewModel.triageDecision("later"));
        }
      )
    );
    controls.appendChild(
      host.button(
        "\u2212",
        "sns-ghost-btn",
        "dur-down",
        () => {
          const hadEditor = host.hasOpenInlineEditor();
          host.clearInlineEditors();
          if (hadEditor || stepDurationDown(triageTask.duration) !== triageTask.duration) {
            host.pendingFocusTarget = "root";
          }
          host.runAsync(() => host.viewModel.stepDuration(triageTask.id, "down"));
        },
        {
          title: `Shorter (${formatActionKeyLabel(host.keybindings, "task.durationDown", 1)})`,
          extraAttrs: { "data-task-id": triageTask.id }
        }
      )
    );
    controls.appendChild(
      host.button(
        "+",
        "sns-ghost-btn",
        "dur-up",
        () => {
          const hadEditor = host.hasOpenInlineEditor();
          host.clearInlineEditors();
          if (hadEditor || stepDurationUp(triageTask.duration) !== triageTask.duration) {
            host.pendingFocusTarget = "root";
          }
          host.runAsync(() => host.viewModel.stepDuration(triageTask.id, "up"));
        },
        {
          title: `Longer (${formatActionKeyLabel(host.keybindings, "task.durationUp", 1)})`,
          extraAttrs: { "data-task-id": triageTask.id }
        }
      )
    );
    controls.appendChild(
      host.renderKeyedAction(
        formatActionKeyLabel(host.keybindings, "triage.acceptAll", 1),
        "Accept all",
        "sns-ghost-btn",
        "triage-accept-all",
        () => {
          host.clearInlineEditors();
          host.pendingFocusTarget = "root";
          host.runAsync(() => host.viewModel.acceptAllTriage());
        }
      )
    );
    controls.appendChild(
      host.renderKeyedAction(
        formatActionKeyLabel(host.keybindings, "task.quickAdd", 1),
        "+ Add",
        "sns-ghost-btn sns-btn-add",
        "triage-add",
        () => {
          host.openAppendEditor(host.viewModel.getSnapshot());
        }
      )
    );
    controls.appendChild(
      host.renderKeyedAction(
        formatActionKeyLabel(host.keybindings, "triage.now", 1),
        "Now \u2192",
        "sns-ghost-btn sns-btn-now",
        "triage-now",
        () => {
          host.clearInlineEditors();
          host.pendingFocusTarget = "root";
          host.runAsync(() => host.viewModel.triageDecision("now"));
        }
      )
    );
    section.appendChild(controls);
    if (snapshot.triageUpcoming.length > 0) {
      const upNext = host.el("div", "sns-triage-upcoming");
      const list = host.el("ul", "sns-quiet-list");
      for (const task of snapshot.triageUpcoming.slice(0, 4)) {
        list.appendChild(host.el("li", "sns-quiet-item", task.title));
      }
      upNext.appendChild(list);
      section.appendChild(upNext);
    }
    return section;
  }
  function renderSwipeCard(host, task, remainingCount, focusTargets) {
    const isRenaming = !host.laterDrawerOpen && host.renamingTaskId === task.id;
    const card = host.el("div", `sns-triage-card${isRenaming ? " is-editing" : ""}`, void 0, {
      "data-role": "triage-card",
      "data-task-id": task.id,
      "data-ignore-swipe": "true"
    });
    let durLabel = formatDuration(task.duration);
    if (task.links.length > 0) {
      const { taskMap, linkIndex } = host.getStateLookup();
      const summary = calculateRollupSummary(task.id, taskMap, linkIndex);
      durLabel = formatDurationBadge(task.duration, summary.rollupMinutes, summary.linkedTodoCount) || formatDuration(task.duration);
    }
    const stoneSuffix = task.anchored ? "  \xB7  \u25C6" : "";
    card.appendChild(
      host.el("div", "sns-triage-meta", `1 / ${remainingCount}  \xB7  ${durLabel}${stoneSuffix}`)
    );
    if (isRenaming) {
      const { form, input } = renderInlineRenameForm(host, task);
      host.dom.activeInlineInputEl = input;
      focusTargets.set("rename", input);
      card.appendChild(form);
      return card;
    }
    card.appendChild(
      host.el("div", "sns-triage-title", task.title, { "data-role": "triage-title" })
    );
    let activePointerId = null;
    let activeTouchAllowed = false;
    let startX = 0;
    let startY = 0;
    let dragLock = "pending";
    let pendingDeltaX = 0;
    let swipeZone = "none";
    let swipeSubmitted = false;
    card.addEventListener(
      "touchstart",
      (ev) => {
        if (swipeSubmitted) {
          activeTouchAllowed = false;
          return;
        }
        const firstTouch = ev.touches && ev.touches.length > 0 ? ev.touches[0] : null;
        if (firstTouch && isClientXAtScreenEdge(firstTouch.clientX, host.mobile.touchEdgeGuardPx)) {
          activeTouchAllowed = false;
          return;
        }
        activeTouchAllowed = true;
        ev.stopPropagation?.();
      }
    );
    card.addEventListener(
      "touchmove",
      (ev) => {
        if (!activeTouchAllowed) {
          return;
        }
        ev.stopPropagation?.();
        if (dragLock === "horizontal") {
          ev.preventDefault?.();
        }
      }
    );
    card.addEventListener("touchend", (ev) => {
      if (!activeTouchAllowed) {
        return;
      }
      activeTouchAllowed = false;
      ev.stopPropagation?.();
    });
    card.addEventListener("touchcancel", (ev) => {
      if (!activeTouchAllowed) {
        return;
      }
      activeTouchAllowed = false;
      ev.stopPropagation?.();
    });
    const applyDragFrame = (deltaX) => {
      const rightEnabled = host.mobile.swipeRightAction !== "none";
      const leftEnabled = host.mobile.swipeLeftAction !== "none";
      const visualDx = deltaX > 0 && !rightEnabled || deltaX < 0 && !leftEnabled ? 0 : deltaX;
      if (visualDx === 0) {
        card.style.transform = "";
      } else {
        const rotation = Math.max(-10, Math.min(10, visualDx / 20));
        card.style.transform = `translate3d(${visualDx}px, 0, 0) rotate(${rotation.toFixed(1)}deg)`;
      }
      const nextZone = rightEnabled && deltaX >= host.swipeThresholdPx ? host.mobile.swipeRightAction : leftEnabled && deltaX <= -host.swipeThresholdPx ? host.mobile.swipeLeftAction : "none";
      if (nextZone !== swipeZone) {
        swipeZone = nextZone;
        card.classList.toggle("swipe-now", nextZone === "now");
        card.classList.toggle("swipe-later", nextZone === "later");
        card.classList.toggle("swipe-done", nextZone === "done");
      }
    };
    const cancelSwipeRaf = () => {
      if (host.swipeRafId !== null && typeof globalThis.cancelAnimationFrame === "function") {
        globalThis.cancelAnimationFrame(host.swipeRafId);
        host.swipeRafId = null;
      }
    };
    const resetVisual = () => {
      cancelSwipeRaf();
      card.style.transform = "";
      swipeZone = "none";
      card.classList.remove("swipe-now", "swipe-later", "swipe-done", "is-dragging");
    };
    host.dom?.cleanupCallbacks?.push(() => {
      cancelSwipeRaf();
      if (activePointerId !== null) {
        if (dragLock === "horizontal") {
          safeReleasePointerCapture(card, activePointerId);
        }
        activePointerId = null;
        dragLock = "pending";
      }
      card.classList.remove("is-dragging");
    });
    card.addEventListener("pointerdown", (ev) => {
      if (swipeSubmitted || activePointerId !== null || !Number.isFinite(ev.clientX)) {
        return;
      }
      if (ev.button !== void 0 && ev.button !== 0) {
        return;
      }
      if (isTouchEdgeGesture(ev, host.mobile.touchEdgeGuardPx)) {
        return;
      }
      ev.stopPropagation?.();
      activePointerId = ev.pointerId;
      startX = ev.clientX;
      startY = typeof ev.clientY === "number" && Number.isFinite(ev.clientY) ? ev.clientY : 0;
      dragLock = "pending";
      pendingDeltaX = 0;
      swipeZone = "none";
    });
    card.addEventListener("pointermove", (ev) => {
      if (activePointerId === null || ev.pointerId !== activePointerId || !Number.isFinite(ev.clientX)) {
        return;
      }
      ev.stopPropagation?.();
      const dx = ev.clientX - startX;
      const dy = (typeof ev.clientY === "number" && Number.isFinite(ev.clientY) ? ev.clientY : startY) - startY;
      if (dragLock === "pending") {
        const absX = Math.abs(dx);
        const absY = Math.abs(dy);
        const slop = host.mobile.dragStartSlopPx;
        if (absX < slop && absY < slop) {
          return;
        }
        const hasAnySwipeAction = host.mobile.swipeRightAction !== "none" || host.mobile.swipeLeftAction !== "none";
        if (absY > absX || !hasAnySwipeAction) {
          dragLock = "vertical";
          activePointerId = null;
          return;
        }
        dragLock = "horizontal";
        host.isDraggingCard = true;
        card.classList.add("is-dragging");
        safeSetPointerCapture(card, ev.pointerId);
      }
      if (dragLock !== "horizontal") {
        return;
      }
      pendingDeltaX = dx;
      if (typeof globalThis.requestAnimationFrame === "function") {
        if (host.swipeRafId === null) {
          host.swipeRafId = globalThis.requestAnimationFrame(() => {
            host.swipeRafId = null;
            if (!host.disposed && activePointerId !== null && dragLock === "horizontal") {
              applyDragFrame(pendingDeltaX);
            }
          });
        }
      } else {
        applyDragFrame(pendingDeltaX);
      }
    });
    const finishDrag = (ev, cancelled) => {
      if (activePointerId === null || ev.pointerId !== activePointerId) {
        return;
      }
      const wasHorizontal = dragLock === "horizontal";
      const deltaX = cancelled || !wasHorizontal || !Number.isFinite(ev.clientX) ? 0 : ev.clientX - startX;
      const pointerId = activePointerId;
      activePointerId = null;
      dragLock = "pending";
      const swipeAction = deltaX >= host.swipeThresholdPx ? host.mobile.swipeRightAction : deltaX <= -host.swipeThresholdPx ? host.mobile.swipeLeftAction : "none";
      const committed = !cancelled && wasHorizontal && swipeAction !== "none";
      if (wasHorizontal) {
        host.isDraggingCard = false;
        safeReleasePointerCapture(card, pointerId);
        if (committed) {
          cancelSwipeRaf();
          card.classList.remove("is-dragging");
          const exitDir = deltaX >= 0 ? 1 : -1;
          card.style.transform = `translate3d(${exitDir * 120}%, 0, 0) rotate(${exitDir * 10}deg)`;
          card.style.opacity = "0";
        } else {
          resetVisual();
        }
      }
      const pending = host.deferredSnapshot;
      host.deferredSnapshot = null;
      if (committed) {
        const liveTopId = host.viewModel.engine.state.triageQueue[0];
        const taskStillExists = Object.prototype.hasOwnProperty.call(
          host.viewModel.engine.state.tasks,
          task.id
        );
        if (!taskStillExists || liveTopId !== task.id) {
          card.style.opacity = "";
          resetVisual();
          if (!host.disposed) {
            host.renderSnapshot(pending ?? host.viewModel.getSnapshot());
          }
          return;
        }
        swipeSubmitted = true;
        host.clearInlineEditors();
        host.pendingFocusTarget = "root";
        host.runAsync(async () => {
          try {
            if (swipeAction === "done") {
              await host.viewModel.setTaskStatus(task.id, "done");
            } else {
              const applied = await host.viewModel.triageDecision(swipeAction, task.id);
              if (!applied && !host.disposed) {
                swipeSubmitted = false;
                card.style.opacity = "";
                resetVisual();
                host.renderSnapshot(pending ?? host.viewModel.getSnapshot());
              }
            }
          } catch (err) {
            swipeSubmitted = false;
            card.style.opacity = "";
            resetVisual();
            if (!host.disposed && (pending || !Object.prototype.hasOwnProperty.call(host.viewModel.engine.state.tasks, task.id))) {
              host.renderSnapshot(pending ?? host.viewModel.getSnapshot());
            }
            throw err;
          }
        });
      } else if (pending) {
        host.renderSnapshot(pending);
      }
    };
    card.addEventListener("pointerup", (ev) => finishDrag(ev, false));
    card.addEventListener("pointercancel", (ev) => finishDrag(ev, true));
    card.addEventListener("lostpointercapture", (ev) => {
      if (ev.target && ev.target !== card) {
        return;
      }
      finishDrag(ev, true);
    });
    return card;
  }

  // src/obsidian/renderer.ts
  var StreamAndStonesViewRenderer = class {
    constructor(container, doc, viewModel, options = {}) {
      this.container = container;
      this.doc = doc;
      this.viewModel = viewModel;
      this.mobile = sanitizeMobileGestures(
        options.mobile,
        DEFAULT_MOBILE_GESTURES,
        options.swipeThresholdPx ?? DEFAULT_OBSIDIAN_SETTINGS.swipeThresholdPx
      );
      this.swipeThresholdPx = this.mobile.swipeThresholdPx;
      this.keybindings = options.keybindings ? mergeKeybindings(options.keybindings) : DEFAULT_KEYBINDINGS;
      this.mouse = sanitizeMouseControls(options.mouse, DEFAULT_MOUSE_CONTROLS);
      this.onOpenTask = options.onOpenTask;
      this.onOpenFile = options.onOpenFile;
      this.onExportAgenda = options.onExportAgenda;
      this.onLoadFile = options.onLoadFile;
      this.getExternalVaultIndex = options.getExternalVaultIndex;
      this.onShowTaskMenu = options.onShowTaskMenu;
      this.host = this.createHostBridge();
      this.container.addEventListener("keydown", this.boundKeyDown);
      this.unsubscribe = this.viewModel.subscribe((snapshot) => {
        this.render(snapshot);
      });
    }
    container;
    doc;
    viewModel;
    unsubscribe = null;
    swipeThresholdPx;
    keybindings;
    mouse;
    mobile;
    onOpenTask;
    onOpenFile;
    onExportAgenda;
    onLoadFile;
    getExternalVaultIndex;
    onShowTaskMenu;
    disposed = false;
    hasRenderedOnce = false;
    // Local transient UI state preserved across ViewModel ticks/updates
    selectedIndex = 0;
    selectedSlotKey = null;
    laterDrawerOpen = false;
    laterSelectedIndex = 0;
    inspectorOpen = false;
    helpOpen = false;
    appendOpen = false;
    groupOpen = false;
    searchOpen = false;
    dumpDraft = "";
    dumpNormalMode = false;
    appendDraft = "";
    appendPlacement = { target: "triage-next" };
    appendPlaceholder = "Add next in Triage\u2026";
    groupDraft = "";
    groupChildTaskIds = [];
    searchDraft = "";
    searchQuery = "";
    anchoringTaskId = null;
    anchorDraft = "";
    anchoringReferenceDate = null;
    renamingTaskId = null;
    renameDraft = "";
    materializingGhostKey = null;
    ghostDraft = "";
    pendingFocusTarget = null;
    // Live DOM references for zero-rebuild in-place updates & drag-safe rendering
    dom = createEmptyDomRefs();
    isDraggingCard = false;
    swipeRafId = null;
    deferredSnapshot = null;
    stateLookupCache = null;
    host;
    boundKeyDown = (ev) => {
      handleRendererKeyDown(this.host, ev);
    };
    createHostBridge() {
      const self = this;
      return {
        get doc() {
          return self.doc;
        },
        get viewModel() {
          return self.viewModel;
        },
        get disposed() {
          return self.disposed;
        },
        get swipeThresholdPx() {
          return self.swipeThresholdPx;
        },
        get keybindings() {
          return self.keybindings;
        },
        get mouse() {
          return self.mouse;
        },
        get mobile() {
          return self.mobile;
        },
        get onOpenTask() {
          return self.onOpenTask;
        },
        get onOpenFile() {
          return self.onOpenFile;
        },
        get onExportAgenda() {
          return self.onExportAgenda;
        },
        get onLoadFile() {
          return self.onLoadFile;
        },
        get getExternalVaultIndex() {
          return self.getExternalVaultIndex;
        },
        get dom() {
          return self.dom;
        },
        get selectedIndex() {
          return self.selectedIndex;
        },
        set selectedIndex(v) {
          self.selectedIndex = v;
        },
        get selectedSlotKey() {
          return self.selectedSlotKey;
        },
        set selectedSlotKey(v) {
          self.selectedSlotKey = v;
        },
        get laterDrawerOpen() {
          return self.laterDrawerOpen;
        },
        set laterDrawerOpen(v) {
          self.laterDrawerOpen = v;
        },
        get laterSelectedIndex() {
          return self.laterSelectedIndex;
        },
        set laterSelectedIndex(v) {
          self.laterSelectedIndex = v;
        },
        get inspectorOpen() {
          return self.inspectorOpen;
        },
        set inspectorOpen(v) {
          self.inspectorOpen = v;
        },
        get helpOpen() {
          return self.helpOpen;
        },
        set helpOpen(v) {
          self.helpOpen = v;
        },
        get appendOpen() {
          return self.appendOpen;
        },
        set appendOpen(v) {
          self.appendOpen = v;
        },
        get groupOpen() {
          return self.groupOpen;
        },
        set groupOpen(v) {
          self.groupOpen = v;
        },
        get searchOpen() {
          return self.searchOpen;
        },
        set searchOpen(v) {
          self.searchOpen = v;
        },
        get dumpDraft() {
          return self.dumpDraft;
        },
        set dumpDraft(v) {
          self.dumpDraft = v;
        },
        get dumpNormalMode() {
          return self.dumpNormalMode;
        },
        set dumpNormalMode(v) {
          self.dumpNormalMode = v;
        },
        get appendDraft() {
          return self.appendDraft;
        },
        set appendDraft(v) {
          self.appendDraft = v;
        },
        get appendPlacement() {
          return self.appendPlacement;
        },
        set appendPlacement(v) {
          self.appendPlacement = v;
        },
        get appendPlaceholder() {
          return self.appendPlaceholder;
        },
        set appendPlaceholder(v) {
          self.appendPlaceholder = v;
        },
        get groupDraft() {
          return self.groupDraft;
        },
        set groupDraft(v) {
          self.groupDraft = v;
        },
        get groupChildTaskIds() {
          return self.groupChildTaskIds;
        },
        set groupChildTaskIds(v) {
          self.groupChildTaskIds = v;
        },
        get searchDraft() {
          return self.searchDraft;
        },
        set searchDraft(v) {
          self.searchDraft = v;
        },
        get searchQuery() {
          return self.searchQuery;
        },
        set searchQuery(v) {
          self.searchQuery = v;
        },
        get anchoringTaskId() {
          return self.anchoringTaskId;
        },
        set anchoringTaskId(v) {
          self.anchoringTaskId = v;
        },
        get anchorDraft() {
          return self.anchorDraft;
        },
        set anchorDraft(v) {
          self.anchorDraft = v;
        },
        get anchoringReferenceDate() {
          return self.anchoringReferenceDate;
        },
        set anchoringReferenceDate(v) {
          self.anchoringReferenceDate = v;
        },
        get renamingTaskId() {
          return self.renamingTaskId;
        },
        set renamingTaskId(v) {
          self.renamingTaskId = v;
        },
        get renameDraft() {
          return self.renameDraft;
        },
        set renameDraft(v) {
          self.renameDraft = v;
        },
        get materializingGhostKey() {
          return self.materializingGhostKey;
        },
        set materializingGhostKey(v) {
          self.materializingGhostKey = v;
        },
        get ghostDraft() {
          return self.ghostDraft;
        },
        set ghostDraft(v) {
          self.ghostDraft = v;
        },
        get pendingFocusTarget() {
          return self.pendingFocusTarget;
        },
        set pendingFocusTarget(v) {
          self.pendingFocusTarget = v;
        },
        get isDraggingCard() {
          return self.isDraggingCard;
        },
        set isDraggingCard(v) {
          self.isDraggingCard = v;
        },
        get swipeRafId() {
          return self.swipeRafId;
        },
        set swipeRafId(v) {
          self.swipeRafId = v;
        },
        get deferredSnapshot() {
          return self.deferredSnapshot;
        },
        set deferredSnapshot(v) {
          self.deferredSnapshot = v;
        },
        el: (tag, className, text, attrs) => createDomElement(self.doc, tag, className, text, attrs),
        button: (label, className, action, onClick, options) => createDomButton(self.doc, () => self.disposed, label, className, action, onClick, options),
        renderKeyedAction: (shortcut, label, className, action, onClick) => createDomKeyedAction(self.doc, () => self.disposed, shortcut, label, className, action, onClick),
        runAsync: (op) => self.runAsync(op),
        renderSnapshot: (snap) => self.render(snap),
        switchToPhase: (phase) => self.switchToPhase(phase),
        cyclePhase: (phase, dir) => self.cyclePhase(phase, dir),
        setDumpNormalMode: (normal, snap) => self.setDumpNormalMode(normal, snap),
        selectSlotAt: (idx, snap) => self.selectSlotAt(idx, snap),
        selectLaterAt: (idx, snap) => self.selectLaterAt(idx, snap),
        jumpToSearchMatch: (snap, dir, inc) => self.jumpToSearchMatch(snap, dir, inc),
        openAnchorEditor: (slot) => self.openAnchorEditor(slot),
        openRenameEditor: (slot) => self.openRenameEditor(slot),
        openRenameEditorForTask: (task, selectAgendaSlot) => self.openRenameEditorForTask(task, selectAgendaSlot),
        openTaskMenu: (slot, pos) => self.openTaskMenu(slot, pos),
        openLaterTaskMenu: (task, pos) => self.openLaterTaskMenu(task, pos),
        openGhostEditor: (slot) => self.openGhostEditor(slot),
        openSearchEditor: () => self.openSearchEditor(),
        openAppendEditor: (snap) => self.openAppendEditor(snap),
        openGroupEditor: (childIds, snap) => self.openGroupEditor(childIds, snap),
        openSubAgenda: (taskId) => self.openSubAgenda(taskId),
        closeSubAgenda: () => self.closeSubAgenda(),
        jumpToSubAgendaDepth: (depth) => self.jumpToSubAgendaDepth(depth),
        toggleLaterDrawer: (snap) => self.toggleLaterDrawer(snap),
        toggleInspector: (snap) => self.toggleInspector(snap),
        toggleHelpOverlay: (snap) => self.toggleHelpOverlay(snap),
        getStateLookup: () => self.getStateLookup(),
        clearInlineEditors: () => self.clearInlineEditors(),
        hasOpenInlineEditor: () => self.hasOpenInlineEditor()
      };
    }
    updateOptions(options) {
      let keybindingsChanged = false;
      const prevHasLoadFile = Boolean(this.onLoadFile);
      const prevHasExportAgenda = Boolean(this.onExportAgenda);
      const prevHasOpenFile = Boolean(this.onOpenFile);
      if (options.mobile !== void 0 || options.swipeThresholdPx !== void 0) {
        this.mobile = sanitizeMobileGestures(
          { ...this.mobile, ...options.mobile ?? {} },
          this.mobile,
          options.swipeThresholdPx
        );
        if (options.swipeThresholdPx !== void 0 && options.mobile?.swipeThresholdPx === void 0) {
          this.mobile = sanitizeMobileGestures(
            { ...this.mobile, swipeThresholdPx: options.swipeThresholdPx },
            this.mobile
          );
        }
        this.swipeThresholdPx = this.mobile.swipeThresholdPx;
      }
      if (options.keybindings !== void 0) {
        const nextKeybindings = mergeKeybindings(options.keybindings);
        const prevKeybindings = this.keybindings;
        for (const action of Object.keys(nextKeybindings)) {
          const prevList = prevKeybindings[action];
          const nextList = nextKeybindings[action];
          if (prevList.length !== nextList.length || prevList.some((spec, idx) => spec !== nextList[idx])) {
            keybindingsChanged = true;
            break;
          }
        }
        this.keybindings = nextKeybindings;
      }
      if (options.mouse !== void 0) {
        this.mouse = sanitizeMouseControls({ ...this.mouse, ...options.mouse }, this.mouse);
      }
      if ("onOpenTask" in options) {
        this.onOpenTask = options.onOpenTask;
      }
      if ("onOpenFile" in options) {
        this.onOpenFile = options.onOpenFile;
      }
      if ("onExportAgenda" in options) {
        this.onExportAgenda = options.onExportAgenda;
      }
      if ("onLoadFile" in options) {
        this.onLoadFile = options.onLoadFile;
      }
      if ("getExternalVaultIndex" in options) {
        this.getExternalVaultIndex = options.getExternalVaultIndex;
      }
      if ("onShowTaskMenu" in options) {
        this.onShowTaskMenu = options.onShowTaskMenu;
      }
      const loadFileChanged = prevHasLoadFile !== Boolean(this.onLoadFile);
      const exportAgendaChanged = prevHasExportAgenda !== Boolean(this.onExportAgenda);
      const openFileChanged = prevHasOpenFile !== Boolean(this.onOpenFile);
      if (!this.disposed && this.dom.rootEl) {
        this.dom.rootEl.classList.toggle("sns-no-hover-actions", !this.mouse.enableHoverActions);
        const snapshot = this.viewModel.getSnapshot();
        refreshKeyhintsInPlace(this.host, snapshot);
        if (openFileChanged) {
          this.dom.lastRenderedStatusMessage = null;
          updateFooterStatusInPlace(this.host, snapshot);
        }
        const shouldRebuild = keybindingsChanged || loadFileChanged || exportAgendaChanged;
        if (this.helpOpen || shouldRebuild && !this.hasOpenInlineEditor() && !this.isDraggingCard) {
          this.render(snapshot, shouldRebuild);
        }
      }
    }
    runDomCleanups() {
      const callbacks = this.dom.cleanupCallbacks;
      if (callbacks.length > 0) {
        this.dom.cleanupCallbacks = [];
        for (const cb of callbacks) {
          try {
            cb();
          } catch {
          }
        }
      }
      if (this.swipeRafId !== null && typeof globalThis.cancelAnimationFrame === "function") {
        globalThis.cancelAnimationFrame(this.swipeRafId);
        this.swipeRafId = null;
      }
      this.isDraggingCard = false;
    }
    resetDomRefs() {
      this.runDomCleanups();
      this.dom = createEmptyDomRefs();
    }
    /**
     * Focuses the primary interactive element for the current phase (the Brain Dump input,
     * an open inline editor, or the keyboard-navigable root container).
     */
    focusPrimary() {
      if (this.disposed) {
        return;
      }
      if (this.dom.activeInlineInputEl && this.dom.activeInlineInputEl.isConnected !== false) {
        this.dom.activeInlineInputEl.focus?.({ preventScroll: true });
        return;
      }
      if (this.dom.lastRenderedPhase === "dump" && !this.dumpNormalMode && !this.helpOpen && !this.laterDrawerOpen && this.dom.dumpInputEl && this.dom.dumpInputEl.isConnected !== false) {
        this.dom.dumpInputEl.focus?.({ preventScroll: true });
        return;
      }
      this.dom.rootEl?.focus?.({ preventScroll: true });
    }
    getSelectedTaskId() {
      const snapshot = this.viewModel.getSnapshot();
      if (snapshot.phase !== "agenda" || snapshot.timeline.length === 0) {
        return null;
      }
      const safeIdx = this.clampIndex(this.selectedIndex, snapshot.timeline.length);
      const slot = snapshot.timeline[safeIdx];
      return slot && slot.kind === "task" ? slot.task.id : null;
    }
    getSelectedLaterTaskId() {
      if (!this.laterDrawerOpen) {
        return null;
      }
      const tasks = this.viewModel.getSnapshot().laterTasks;
      if (tasks.length === 0) {
        return null;
      }
      return tasks[this.clampIndex(this.laterSelectedIndex, tasks.length)]?.id ?? null;
    }
    openGroupEditorForSelection() {
      const snapshot = this.viewModel.getSnapshot();
      if (snapshot.phase !== "agenda") {
        return false;
      }
      const selectedId = this.getSelectedTaskId();
      const batch = snapshot.selectedTaskIds.length > 0 ? snapshot.selectedTaskIds : selectedId ? [selectedId] : [];
      if (batch.length === 0) {
        return false;
      }
      this.openGroupEditor(batch, snapshot);
      return true;
    }
    toggleInspectorFromCommand() {
      if (this.disposed) {
        return "unavailable";
      }
      const snapshot = this.viewModel.getSnapshot();
      if (!this.laterDrawerOpen && snapshot.phase === "dump") {
        return "unavailable";
      }
      if (!this.inspectorOpen && this.helpOpen) {
        this.helpOpen = false;
      }
      this.toggleInspector(snapshot);
      return this.inspectorOpen ? "opened" : "closed";
    }
    switchToPhase(phase) {
      this.runDomCleanups();
      this.laterDrawerOpen = false;
      this.searchQuery = "";
      this.clearInlineEditors();
      this.dumpNormalMode = false;
      this.pendingFocusTarget = phase === "dump" ? "dump" : "root";
      this.runAsync(() => this.viewModel.setPhase(phase));
    }
    toggleLaterDrawer(snapshot = this.viewModel.getSnapshot()) {
      this.runDomCleanups();
      this.clearInlineEditors();
      this.searchQuery = "";
      this.laterDrawerOpen = !this.laterDrawerOpen;
      this.pendingFocusTarget = !this.laterDrawerOpen && !this.helpOpen && snapshot.phase === "dump" && !this.dumpNormalMode ? "dump" : "root";
      this.render(snapshot);
    }
    isInspectorVisible(snapshot) {
      return this.inspectorOpen && (this.laterDrawerOpen || snapshot.phase !== "dump");
    }
    getStateLookup() {
      const state = this.viewModel.engine.state;
      if (this.stateLookupCache && this.stateLookupCache.state === state) {
        return this.stateLookupCache;
      }
      const taskMap = toTaskMap(Object.values(state.tasks));
      const linkIndex = buildTaskLinkIndex(taskMap);
      this.stateLookupCache = { state, taskMap, linkIndex };
      return this.stateLookupCache;
    }
    toggleInspector(snapshot = this.viewModel.getSnapshot()) {
      this.runDomCleanups();
      this.clearInlineEditors();
      this.inspectorOpen = !this.inspectorOpen;
      this.pendingFocusTarget = "root";
      this.render(snapshot);
    }
    toggleHelpOverlay(snapshot = this.viewModel.getSnapshot()) {
      this.runDomCleanups();
      this.clearInlineEditors();
      this.helpOpen = !this.helpOpen;
      this.pendingFocusTarget = !this.helpOpen && !this.laterDrawerOpen && snapshot.phase === "dump" && !this.dumpNormalMode ? "dump" : "root";
      this.render(snapshot);
    }
    cyclePhase(currentPhase, direction) {
      this.switchToPhase(cycleWorkflowPhase(currentPhase, direction));
    }
    setDumpNormalMode(normal, snapshot) {
      this.dumpNormalMode = normal;
      if (!normal) {
        this.pendingFocusTarget = null;
      }
      if (this.dom.dumpPromptEl) {
        this.dom.dumpPromptEl.classList.toggle("is-normal", normal);
        this.dom.dumpPromptEl.setAttribute("data-dump-mode", normal ? "normal" : "insert");
      }
      refreshKeyhintsInPlace(this.host, snapshot);
    }
    hasOpenInlineEditor() {
      return Boolean(
        this.appendOpen || this.groupOpen || this.searchOpen || this.anchoringTaskId || this.renamingTaskId || this.materializingGhostKey
      );
    }
    /**
     * Rebinds this mounted view to a new ObsidianViewModel (e.g. after changing `tasksFolder`).
     */
    rebindViewModel(nextViewModel) {
      if (this.disposed) {
        return;
      }
      if (this.unsubscribe) {
        this.unsubscribe();
        this.unsubscribe = null;
      }
      this.clearInlineEditors();
      if (this.swipeRafId !== null && typeof globalThis.cancelAnimationFrame === "function") {
        globalThis.cancelAnimationFrame(this.swipeRafId);
        this.swipeRafId = null;
      }
      this.resetDomRefs();
      this.laterDrawerOpen = false;
      this.inspectorOpen = false;
      this.helpOpen = false;
      this.dumpDraft = "";
      this.dumpNormalMode = false;
      this.searchQuery = "";
      this.selectedIndex = 0;
      this.selectedSlotKey = null;
      this.laterSelectedIndex = 0;
      this.isDraggingCard = false;
      this.deferredSnapshot = null;
      this.stateLookupCache = null;
      this.viewModel = nextViewModel;
      this.unsubscribe = this.viewModel.subscribe((snapshot) => {
        this.render(snapshot);
      });
    }
    dispose() {
      if (this.disposed) {
        return;
      }
      this.disposed = true;
      this.isDraggingCard = false;
      if (this.swipeRafId !== null && typeof globalThis.cancelAnimationFrame === "function") {
        globalThis.cancelAnimationFrame(this.swipeRafId);
        this.swipeRafId = null;
      }
      this.deferredSnapshot = null;
      this.stateLookupCache = null;
      this.resetDomRefs();
      this.container.removeEventListener("keydown", this.boundKeyDown);
      if (this.unsubscribe) {
        this.unsubscribe();
        this.unsubscribe = null;
      }
      clearElement(this.container);
    }
    clearInlineEditors() {
      this.anchoringTaskId = null;
      this.anchorDraft = "";
      this.anchoringReferenceDate = null;
      this.renamingTaskId = null;
      this.renameDraft = "";
      this.materializingGhostKey = null;
      this.ghostDraft = "";
      this.appendOpen = false;
      this.appendDraft = "";
      this.groupOpen = false;
      this.groupDraft = "";
      this.groupChildTaskIds = [];
      this.searchOpen = false;
      this.searchDraft = "";
      this.dom.activeInlineInputEl = null;
    }
    runAsync(operation) {
      void operation().catch((err) => {
        if (this.disposed) {
          return;
        }
        const msg = err instanceof Error ? err.message : String(err);
        if (!msg) {
          return;
        }
        const snap = this.viewModel.getSnapshot();
        if (snap.statusTone !== "error" || snap.statusMessage !== msg) {
          this.viewModel.setTransientStatus(msg, "error");
        }
      });
    }
    clampIndex(index, length) {
      if (length <= 0 || !Number.isFinite(index)) {
        return 0;
      }
      return Math.max(0, Math.min(length - 1, Math.trunc(index)));
    }
    syncSelection(snapshot) {
      const timeline = snapshot.timeline;
      if (timeline.length === 0) {
        this.selectedIndex = 0;
        this.selectedSlotKey = null;
      } else {
        if (this.selectedSlotKey) {
          const matchIdx = timeline.findIndex((s) => slotKey(s) === this.selectedSlotKey);
          if (matchIdx !== -1) {
            this.selectedIndex = matchIdx;
          }
        }
        this.selectedIndex = this.clampIndex(this.selectedIndex, timeline.length);
        this.selectedSlotKey = slotKey(timeline[this.selectedIndex]);
      }
      if (snapshot.laterTasks.length === 0) {
        this.laterSelectedIndex = 0;
      } else {
        this.laterSelectedIndex = this.clampIndex(this.laterSelectedIndex, snapshot.laterTasks.length);
      }
    }
    /**
     * Dismisses transient drawers/overlays/editors when navigating via Command Palette
     * (e.g. Open Phase 1/2/3 or Load Markdown file) so the target phase is never hidden behind Later/Help.
     */
    dismissOverlaysForNavigation(rerender = false) {
      const hadOverlay = this.isDraggingCard || this.laterDrawerOpen || this.inspectorOpen || this.helpOpen || this.searchQuery.length > 0 || this.hasOpenInlineEditor();
      this.runDomCleanups();
      this.laterDrawerOpen = false;
      this.inspectorOpen = false;
      this.helpOpen = false;
      this.searchQuery = "";
      this.dumpNormalMode = false;
      this.clearInlineEditors();
      this.pendingFocusTarget = "root";
      if (rerender && hadOverlay && !this.disposed) {
        this.render(this.viewModel.getSnapshot());
      }
    }
    selectSlotAt(index, snapshot) {
      if (snapshot.timeline.length === 0) {
        return;
      }
      const prev = this.clampIndex(this.selectedIndex, snapshot.timeline.length);
      const clamped = this.clampIndex(index, snapshot.timeline.length);
      this.selectedIndex = clamped;
      this.selectedSlotKey = slotKey(snapshot.timeline[clamped]);
      if (this.laterDrawerOpen) {
        this.laterDrawerOpen = false;
        this.clearInlineEditors();
        this.pendingFocusTarget = "root";
        this.render(snapshot);
        return;
      }
      if (this.hasOpenInlineEditor()) {
        this.clearInlineEditors();
        this.pendingFocusTarget = "root";
        this.render(snapshot);
        return;
      }
      if (!this.laterDrawerOpen && this.dom.slotCardEls.length === snapshot.timeline.length && this.dom.slotCardEls[clamped]) {
        const nextCard = this.dom.slotCardEls[clamped];
        if (prev === clamped && nextCard.getAttribute("data-selected") === "true") {
          this.dom.rootEl?.focus?.({ preventScroll: true });
          return;
        }
        if (prev !== clamped && this.dom.slotCardEls[prev]) {
          this.dom.slotCardEls[prev].classList.remove("is-selected");
          this.dom.slotCardEls[prev].setAttribute("data-selected", "false");
        }
        nextCard.classList.add("is-selected");
        nextCard.setAttribute("data-selected", "true");
        scrollElementIntoContainer(this.dom.bodyEl, nextCard);
        refreshKeyhintsInPlace(this.host, snapshot);
        updateTaskInspectorInPlace(this.host, snapshot);
        this.dom.rootEl?.focus?.({ preventScroll: true });
        return;
      }
      this.pendingFocusTarget = "root";
      this.render(snapshot);
    }
    selectLaterAt(index, snapshot) {
      if (snapshot.laterTasks.length === 0) {
        return;
      }
      const prev = this.clampIndex(this.laterSelectedIndex, snapshot.laterTasks.length);
      const clamped = this.clampIndex(index, snapshot.laterTasks.length);
      this.laterSelectedIndex = clamped;
      if (this.hasOpenInlineEditor()) {
        this.clearInlineEditors();
        this.pendingFocusTarget = "root";
        this.render(snapshot);
        return;
      }
      if (this.dom.laterItemEls.length === snapshot.laterTasks.length && this.dom.laterItemEls[clamped]) {
        const nextRow = this.dom.laterItemEls[clamped];
        if (prev === clamped && nextRow.getAttribute("data-selected") === "true") {
          this.dom.rootEl?.focus?.({ preventScroll: true });
          return;
        }
        if (prev !== clamped && this.dom.laterItemEls[prev]) {
          this.dom.laterItemEls[prev].classList.remove("is-selected");
          this.dom.laterItemEls[prev].setAttribute("data-selected", "false");
        }
        nextRow.classList.add("is-selected");
        nextRow.setAttribute("data-selected", "true");
        scrollElementIntoContainer(this.dom.bodyEl, nextRow);
        updateTaskInspectorInPlace(this.host, snapshot);
        this.dom.rootEl?.focus?.({ preventScroll: true });
        return;
      }
      this.pendingFocusTarget = "root";
      this.render(snapshot);
    }
    openSearchEditor() {
      const snapshot = this.viewModel.getSnapshot();
      if (snapshot.phase === "dump" && !this.laterDrawerOpen) {
        return;
      }
      this.clearInlineEditors();
      this.searchOpen = true;
      this.searchDraft = this.searchQuery;
      this.pendingFocusTarget = "search";
      this.render(snapshot);
    }
    jumpToSearchMatch(snapshot, direction, includeCurrent = false) {
      const matches = this.laterDrawerOpen ? findLaterSearchMatches(snapshot.laterTasks, this.searchQuery) : findTimelineSearchMatches(snapshot.timeline, this.searchQuery);
      const current = this.laterDrawerOpen ? this.laterSelectedIndex : this.selectedIndex;
      const target = resolveNextSearchMatchIndex(matches, current, direction, includeCurrent);
      if (target === null) {
        this.viewModel.setTransientStatus(`No match for "/${this.searchQuery}".`, "error");
        return;
      }
      if (this.laterDrawerOpen) {
        this.selectLaterAt(target, snapshot);
      } else {
        this.selectSlotAt(target, snapshot);
      }
      const pos = matches.indexOf(target) + 1;
      this.viewModel.setTransientStatus(`/${this.searchQuery} (${pos}/${matches.length})`);
    }
    openAnchorEditor(slot) {
      this.laterDrawerOpen = false;
      this.clearInlineEditors();
      this.anchoringTaskId = slot.task.id;
      this.anchorDraft = slot.startFormatted;
      this.anchoringReferenceDate = slot.start;
      this.selectedSlotKey = `task:${slot.task.id}`;
      this.pendingFocusTarget = "anchor";
      this.render(this.viewModel.getSnapshot());
    }
    openRenameEditorForTask(task, selectAgendaSlot = false) {
      if (selectAgendaSlot) {
        this.laterDrawerOpen = false;
      }
      this.clearInlineEditors();
      this.renamingTaskId = task.id;
      this.renameDraft = task.title;
      if (selectAgendaSlot) {
        this.selectedSlotKey = `task:${task.id}`;
      }
      this.pendingFocusTarget = "rename";
      this.render(this.viewModel.getSnapshot());
    }
    openRenameEditor(slot) {
      this.openRenameEditorForTask(slot.task, true);
    }
    openTaskMenu(slot, pos) {
      const hasOwnTask3 = (id) => Object.prototype.hasOwnProperty.call(this.viewModel.engine.state.tasks, id);
      const resolveFreshSlot = () => {
        const snap = this.viewModel.getSnapshot();
        const found = snap.timeline.find(
          (s) => s.kind === "task" && s.task.id === slot.task.id
        );
        if (found) {
          return found;
        }
        return hasOwnTask3(slot.task.id) ? slot : null;
      };
      const liveSlot = resolveFreshSlot() ?? slot;
      const isDone = liveSlot.task.status === "done";
      const isExt = isExternalTask(liveSlot.task);
      const liveSnap = this.viewModel.getSnapshot();
      const inRootNowOrder = this.viewModel.engine.state.nowOrder.includes(liveSlot.task.id);
      const inSubAgenda = Boolean(liveSnap.activeSubAgendaParentId);
      const hasPotentialDirectLinks = liveSlot.task.links.length > 0 || liveSlot.task.body !== void 0 && liveSlot.task.body.length > 0;
      const directSubtasks = hasPotentialDirectLinks ? (() => {
        const { taskMap, linkIndex } = this.getStateLookup();
        return getDirectLinkedTaskIds(liveSlot.task, taskMap, {
          includeDone: true,
          linkIndex
        });
      })() : [];
      const groupBatch = liveSnap.selectedTaskIds.includes(liveSlot.task.id) ? liveSnap.selectedTaskIds : [liveSlot.task.id];
      const actions = [
        {
          id: "toggle-done",
          label: isDone ? "Reopen task" : "Mark done",
          icon: isDone ? "rotate-ccw" : "check",
          action: () => {
            const curTask = hasOwnTask3(liveSlot.task.id) ? this.viewModel.engine.state.tasks[liveSlot.task.id] : void 0;
            if (!curTask) {
              return;
            }
            this.clearInlineEditors();
            this.selectedSlotKey = `task:${liveSlot.task.id}`;
            this.pendingFocusTarget = "root";
            this.runAsync(
              () => this.viewModel.setTaskStatus(
                liveSlot.task.id,
                curTask.status === "done" ? "todo" : "done"
              )
            );
          }
        },
        {
          id: "duration-up",
          label: "Increase duration (+)",
          icon: "plus-square",
          action: () => {
            if (!hasOwnTask3(liveSlot.task.id)) {
              return;
            }
            this.clearInlineEditors();
            this.selectedSlotKey = `task:${liveSlot.task.id}`;
            this.pendingFocusTarget = "root";
            this.runAsync(() => this.viewModel.stepDuration(liveSlot.task.id, "up"));
          }
        },
        {
          id: "duration-down",
          label: "Decrease duration (\u2212)",
          icon: "minus-square",
          action: () => {
            if (!hasOwnTask3(liveSlot.task.id)) {
              return;
            }
            this.clearInlineEditors();
            this.selectedSlotKey = `task:${liveSlot.task.id}`;
            this.pendingFocusTarget = "root";
            this.runAsync(() => this.viewModel.stepDuration(liveSlot.task.id, "down"));
          }
        },
        {
          id: "toggle-stone",
          label: liveSlot.anchored ? "Unanchor back to liquid" : "Anchor as Stone",
          icon: liveSlot.anchored ? "sun" : "anchor",
          action: () => {
            const fresh = resolveFreshSlot();
            if (!fresh) {
              return;
            }
            this.clearInlineEditors();
            this.selectedSlotKey = `task:${liveSlot.task.id}`;
            this.pendingFocusTarget = "root";
            if (fresh.anchored) {
              this.runAsync(() => this.viewModel.unanchorStone(liveSlot.task.id));
            } else {
              this.runAsync(() => this.viewModel.anchorStoneAtCurrentPosition(liveSlot.task.id));
            }
          }
        },
        {
          id: "set-stone-time",
          label: "Set Stone time\u2026",
          icon: "clock",
          action: () => {
            const fresh = resolveFreshSlot();
            if (fresh) {
              this.openAnchorEditor(fresh);
            }
          }
        },
        ...!isExt ? [
          {
            id: "open-sub-agenda",
            label: "Open sub-agenda",
            icon: "folder-tree",
            action: () => {
              this.openSubAgenda(liveSlot.task.id);
            }
          }
        ] : [],
        {
          id: "group-into-sub-agenda",
          label: groupBatch.length > 1 ? `Group ${groupBatch.length} marked tasks into sub-agenda\u2026` : "Group into sub-agenda\u2026",
          icon: "folder-plus",
          action: () => {
            this.openGroupEditor(groupBatch, this.viewModel.getSnapshot());
          }
        },
        ...inSubAgenda ? [
          {
            id: "elevate-up",
            label: groupBatch.length > 1 ? `Elevate ${groupBatch.length} marked tasks up one level` : "Elevate up one level",
            icon: "arrow-up-left",
            action: () => {
              this.clearInlineEditors();
              this.pendingFocusTarget = "root";
              this.runAsync(() => this.viewModel.elevateTasksUpOneLevel(groupBatch));
            }
          },
          {
            id: "elevate-root-top",
            label: groupBatch.length > 1 ? `Elevate ${groupBatch.length} marked tasks to top of root Agenda` : "Elevate to top of root Agenda",
            icon: "arrow-up-to-line",
            action: () => {
              this.clearInlineEditors();
              this.pendingFocusTarget = "root";
              this.runAsync(() => this.viewModel.elevateTasksToRootTop(groupBatch));
            }
          }
        ] : [],
        ...directSubtasks.length > 0 ? [
          {
            id: "ungroup-subtasks",
            label: `Ungroup ${directSubtasks.length} subtask${directSubtasks.length === 1 ? "" : "s"} out`,
            icon: "folder-open",
            action: () => {
              this.clearInlineEditors();
              this.selectedSlotKey = `task:${liveSlot.task.id}`;
              this.pendingFocusTarget = "root";
              this.runAsync(() => this.viewModel.ungroupParentTask(liveSlot.task.id));
            }
          }
        ] : [],
        {
          id: "quick-add",
          label: "Add task below\u2026",
          icon: "plus",
          action: () => {
            this.laterDrawerOpen = false;
            this.clearInlineEditors();
            this.selectedSlotKey = `task:${liveSlot.task.id}`;
            const fresh = this.viewModel.getSnapshot();
            const idx = fresh.timeline.findIndex(
              (s) => s.kind === "task" && s.task.id === liveSlot.task.id
            );
            if (idx !== -1) {
              this.selectSlotAt(idx, fresh);
            }
            this.openAppendEditor(fresh);
          }
        },
        ...!isExt ? [
          {
            id: "add-subtask",
            label: "Add linked subtask\u2026",
            icon: "plus-circle",
            action: () => {
              this.laterDrawerOpen = false;
              this.searchQuery = "";
              this.clearInlineEditors();
              this.selectedIndex = 0;
              this.selectedSlotKey = null;
              this.runAsync(async () => {
                await this.viewModel.openSubAgenda(liveSlot.task.id);
                if (!this.disposed && this.viewModel.activeSubAgendaParentId === liveSlot.task.id) {
                  this.openAppendEditor(this.viewModel.getSnapshot());
                }
              });
            }
          }
        ] : [],
        {
          id: "rename",
          label: "Rename\u2026",
          icon: "pencil",
          action: () => {
            const fresh = resolveFreshSlot();
            if (fresh) {
              this.openRenameEditor(fresh);
            }
          }
        },
        ...this.onOpenTask ? [
          {
            id: "open-note",
            label: "Open note",
            icon: "file-text",
            action: () => {
              this.runAsync(async () => this.onOpenTask(liveSlot.task.id));
            }
          }
        ] : [],
        {
          id: "toggle-inspector",
          label: this.inspectorOpen && this.getSelectedTaskId() === liveSlot.task.id ? "Hide task inspector" : "Inspect task",
          icon: "info",
          action: () => {
            const fresh = this.viewModel.getSnapshot();
            const idx = fresh.timeline.findIndex(
              (s) => s.kind === "task" && s.task.id === liveSlot.task.id
            );
            const sameSelected = this.inspectorOpen && this.getSelectedTaskId() === liveSlot.task.id;
            if (sameSelected) {
              this.toggleInspector(fresh);
              return;
            }
            if (idx === -1) {
              return;
            }
            if (this.inspectorOpen && !this.laterDrawerOpen && !this.hasOpenInlineEditor()) {
              this.selectSlotAt(idx, fresh);
              return;
            }
            this.selectedIndex = idx;
            this.selectedSlotKey = `task:${liveSlot.task.id}`;
            this.runDomCleanups();
            this.clearInlineEditors();
            this.inspectorOpen = true;
            this.pendingFocusTarget = "root";
            this.render(fresh);
          }
        },
        ...inRootNowOrder && !isDone ? [
          {
            id: "defer",
            label: "Defer to Later",
            icon: "clock-forward",
            action: () => {
              this.clearInlineEditors();
              this.selectedSlotKey = null;
              this.pendingFocusTarget = "root";
              this.runAsync(() => this.viewModel.deferToLater(liveSlot.task.id));
            }
          }
        ] : [],
        {
          id: "remove",
          label: this.viewModel.activeSubAgendaParentId ? "Remove from sub-agenda" : "Remove from Agenda",
          icon: "trash",
          action: () => {
            this.clearInlineEditors();
            this.selectedSlotKey = null;
            this.pendingFocusTarget = "root";
            this.runAsync(() => this.viewModel.removeFromAgenda(liveSlot.task.id));
          }
        },
        {
          id: "toggle-hide-done",
          label: liveSnap.hideDone ? "Show done tasks" : "Hide done tasks",
          icon: liveSnap.hideDone ? "eye" : "eye-off",
          action: () => {
            this.clearInlineEditors();
            this.pendingFocusTarget = "root";
            this.viewModel.toggleHideDone();
          }
        },
        {
          id: "toggle-arrange-mode",
          label: liveSnap.arrangeMode ? "Exit Arrange mode" : "Arrange mode (drag & drop)",
          icon: "grip-vertical",
          action: () => {
            this.clearInlineEditors();
            this.pendingFocusTarget = "root";
            this.viewModel.toggleArrangeMode();
          }
        },
        ...this.onExportAgenda ? [
          {
            id: "export-agenda",
            label: this.viewModel.activeSubAgendaParentId ? "Export sub-agenda to .md" : "Export Agenda to .md",
            icon: "download",
            action: () => {
              this.runAsync(async () => this.onExportAgenda());
            }
          }
        ] : [],
        ...this.onLoadFile && !this.viewModel.activeSubAgendaParentId ? [
          {
            id: "load-file",
            label: "Load .md file into Agenda\u2026",
            icon: "folder-open",
            action: () => {
              this.runAsync(async () => this.onLoadFile("agenda"));
            }
          }
        ] : []
      ];
      this.onShowTaskMenu?.(liveSlot.task, pos, actions);
    }
    openLaterTaskMenu(task, pos) {
      const hasOwnTask3 = (id) => Object.prototype.hasOwnProperty.call(this.viewModel.engine.state.tasks, id);
      const resolveFreshTask = () => hasOwnTask3(task.id) ? this.viewModel.engine.state.tasks[task.id] : null;
      const liveTask = resolveFreshTask() ?? task;
      const isDone = liveTask.status === "done";
      const isExt = isExternalTask(liveTask);
      const actions = [
        {
          id: "promote",
          label: "Back to Agenda (Now)",
          icon: "arrow-left",
          action: () => {
            if (!resolveFreshTask()) {
              return;
            }
            this.clearInlineEditors();
            this.pendingFocusTarget = "root";
            this.runAsync(() => this.viewModel.promoteToNow(liveTask.id));
          }
        },
        {
          id: "toggle-done",
          label: isDone ? "Reopen task" : "Mark done",
          icon: isDone ? "rotate-ccw" : "check",
          action: () => {
            const curTask = resolveFreshTask();
            if (!curTask) {
              return;
            }
            this.clearInlineEditors();
            this.pendingFocusTarget = "root";
            this.runAsync(
              () => this.viewModel.setTaskStatus(
                liveTask.id,
                curTask.status === "done" ? "todo" : "done"
              )
            );
          }
        },
        {
          id: "duration-up",
          label: "Increase duration (+)",
          icon: "plus-square",
          action: () => {
            if (!resolveFreshTask()) {
              return;
            }
            this.clearInlineEditors();
            this.pendingFocusTarget = "root";
            this.runAsync(() => this.viewModel.stepDuration(liveTask.id, "up"));
          }
        },
        {
          id: "duration-down",
          label: "Decrease duration (\u2212)",
          icon: "minus-square",
          action: () => {
            if (!resolveFreshTask()) {
              return;
            }
            this.clearInlineEditors();
            this.pendingFocusTarget = "root";
            this.runAsync(() => this.viewModel.stepDuration(liveTask.id, "down"));
          }
        },
        ...liveTask.anchored ? [
          {
            id: "unanchor-stone",
            label: "Unanchor Stone",
            icon: "sun",
            action: () => {
              const curTask = resolveFreshTask();
              if (!curTask || !curTask.anchored) {
                return;
              }
              this.clearInlineEditors();
              this.pendingFocusTarget = "root";
              this.runAsync(() => this.viewModel.unanchorStone(liveTask.id));
            }
          }
        ] : [],
        ...!isExt ? [
          {
            id: "open-sub-agenda",
            label: "Open sub-agenda",
            icon: "folder-tree",
            action: () => {
              if (resolveFreshTask()) {
                this.openSubAgenda(liveTask.id);
              }
            }
          }
        ] : [],
        {
          id: "quick-add",
          label: "Add deferred task below\u2026",
          icon: "plus",
          action: () => {
            const fresh = this.viewModel.getSnapshot();
            const idx = fresh.laterTasks.findIndex((t2) => t2.id === liveTask.id);
            if (idx !== -1) {
              this.laterDrawerOpen = true;
              this.selectLaterAt(idx, fresh);
            }
            this.openAppendEditor(fresh);
          }
        },
        {
          id: "rename",
          label: "Rename\u2026",
          icon: "pencil",
          action: () => {
            const curTask = resolveFreshTask();
            if (curTask) {
              this.openRenameEditorForTask(curTask, false);
            }
          }
        },
        ...this.onOpenTask ? [
          {
            id: "open-note",
            label: "Open note",
            icon: "file-text",
            action: () => {
              this.runAsync(async () => this.onOpenTask(liveTask.id));
            }
          }
        ] : [],
        {
          id: "toggle-inspector",
          label: this.inspectorOpen && this.getSelectedLaterTaskId() === liveTask.id ? "Hide task inspector" : "Inspect task",
          icon: "info",
          action: () => {
            const fresh = this.viewModel.getSnapshot();
            const idx = fresh.laterTasks.findIndex((t2) => t2.id === liveTask.id);
            const sameSelected = this.inspectorOpen && this.getSelectedLaterTaskId() === liveTask.id;
            if (sameSelected) {
              this.toggleInspector(fresh);
              return;
            }
            if (idx === -1) {
              return;
            }
            if (this.inspectorOpen && this.laterDrawerOpen && !this.hasOpenInlineEditor()) {
              this.selectLaterAt(idx, fresh);
              return;
            }
            this.laterDrawerOpen = true;
            this.laterSelectedIndex = idx;
            this.runDomCleanups();
            this.clearInlineEditors();
            this.inspectorOpen = true;
            this.pendingFocusTarget = "root";
            this.render(fresh);
          }
        },
        {
          id: "remove",
          label: "Remove from Later",
          icon: "trash",
          action: () => {
            this.clearInlineEditors();
            this.pendingFocusTarget = "root";
            this.runAsync(() => this.viewModel.removeFromLater(liveTask.id));
          }
        }
      ];
      this.onShowTaskMenu?.(liveTask, pos, actions);
    }
    openGhostEditor(slot) {
      const key = ghostKey(slot.ghost);
      this.laterDrawerOpen = false;
      this.clearInlineEditors();
      this.materializingGhostKey = key;
      this.ghostDraft = "";
      this.selectedSlotKey = `ghost:${key}`;
      this.pendingFocusTarget = "ghost";
      this.render(this.viewModel.getSnapshot());
    }
    openSubAgenda(taskId) {
      const target = Object.prototype.hasOwnProperty.call(this.viewModel.engine.state.tasks, taskId) ? this.viewModel.engine.state.tasks[taskId] : void 0;
      if (!target || isExternalTask(target)) {
        this.runAsync(() => this.viewModel.openSubAgenda(taskId));
        return;
      }
      this.runDomCleanups();
      this.laterDrawerOpen = false;
      this.searchQuery = "";
      this.clearInlineEditors();
      this.selectedIndex = 0;
      this.selectedSlotKey = null;
      this.pendingFocusTarget = "root";
      this.runAsync(() => this.viewModel.openSubAgenda(taskId));
    }
    closeSubAgenda() {
      this.runDomCleanups();
      const closedId = this.viewModel.activeSubAgendaParentId;
      this.searchQuery = "";
      this.clearInlineEditors();
      this.selectedIndex = 0;
      this.selectedSlotKey = closedId ? `task:${closedId}` : null;
      this.pendingFocusTarget = "root";
      this.viewModel.closeSubAgenda();
    }
    jumpToSubAgendaDepth(depth) {
      if (!Number.isFinite(depth)) {
        return;
      }
      this.runDomCleanups();
      const trail = this.viewModel.getSnapshot().subAgendaTrail;
      const clampedDepth = Math.max(0, Math.min(trail.length, Math.trunc(depth)));
      const restoredId = trail[clampedDepth]?.id ?? null;
      this.searchQuery = "";
      this.clearInlineEditors();
      this.selectedIndex = 0;
      this.selectedSlotKey = restoredId ? `task:${restoredId}` : null;
      this.pendingFocusTarget = "root";
      this.viewModel.jumpToSubAgendaDepth(clampedDepth);
    }
    openAppendEditor(snapshot = this.viewModel.getSnapshot()) {
      if (snapshot.phase === "dump" && !this.laterDrawerOpen) {
        return;
      }
      this.clearInlineEditors();
      const translate = createTranslator(void 0, this.viewModel.timeOptions.locale);
      const safeLaterIdx = this.clampIndex(this.laterSelectedIndex, snapshot.laterTasks.length);
      const safeTimelineIdx = this.clampIndex(this.selectedIndex, snapshot.timeline.length);
      const resolved = resolveContextualQuickAdd(
        {
          phase: snapshot.phase,
          laterOpen: this.laterDrawerOpen,
          selectedLaterTaskId: snapshot.laterTasks[safeLaterIdx]?.id ?? null,
          timeline: snapshot.timeline,
          selectedIndex: safeTimelineIdx
        },
        translate
      );
      this.appendPlacement = resolved.placement;
      this.appendPlaceholder = !this.laterDrawerOpen && snapshot.activeSubAgendaParentId ? translate("quickAdd.subAgenda.placeholder") : resolved.placeholder;
      this.appendOpen = true;
      this.appendDraft = "";
      this.pendingFocusTarget = "append";
      this.render(snapshot);
    }
    openGroupEditor(childTaskIds, snapshot = this.viewModel.getSnapshot()) {
      if (snapshot.phase !== "agenda") {
        return;
      }
      const seen = /* @__PURE__ */ new Set();
      const valid = [];
      for (const id of childTaskIds) {
        if (!seen.has(id) && Object.prototype.hasOwnProperty.call(this.viewModel.engine.state.tasks, id)) {
          seen.add(id);
          valid.push(id);
        }
      }
      if (valid.length === 0) {
        return;
      }
      this.clearInlineEditors();
      this.laterDrawerOpen = false;
      this.groupChildTaskIds = valid;
      this.groupDraft = "";
      this.groupOpen = true;
      this.pendingFocusTarget = "group";
      this.render(snapshot);
    }
    render(snapshot, forceRebuild = false) {
      if (this.disposed) {
        return;
      }
      if (this.isDraggingCard) {
        this.deferredSnapshot = snapshot;
        return;
      }
      if (snapshot.phase !== "dump") {
        this.dumpNormalMode = false;
      }
      const engineState = this.viewModel.engine.state;
      const sameScrollContext = this.dom.rootEl !== null && snapshot.phase === this.dom.lastRenderedPhase && snapshot.activeSubAgendaParentId === this.dom.lastRenderedSubAgendaParentId && this.laterDrawerOpen === this.dom.lastRenderedLaterOpen;
      const currentLocale = this.viewModel.timeOptions.locale;
      const currentTimeZone = this.viewModel.timeOptions.timeZone;
      const selectedTaskIdsKey = snapshot.selectedTaskIds.join("\0");
      const inspectorVisible = this.isInspectorVisible(snapshot);
      const sameChrome = !forceRebuild && sameScrollContext && currentLocale === this.dom.lastRenderedLocale && currentTimeZone === this.dom.lastRenderedTimeZone && inspectorVisible === this.dom.lastRenderedInspectorOpen && this.helpOpen === this.dom.lastRenderedHelpOpen && snapshot.arrangeMode === this.dom.lastRenderedArrangeMode && snapshot.hideDone === this.dom.lastRenderedHideDone && selectedTaskIdsKey === this.dom.lastRenderedSelectedTaskIdsKey && arePendingTriagePromptsEqual(
        this.dom.lastRenderedPendingTriagePrompt,
        snapshot.pendingTriagePrompt
      );
      const inlineEditorTargetMissing = (this.appendOpen || this.searchOpen) && snapshot.phase === "dump" && !this.laterDrawerOpen || this.groupOpen && (snapshot.phase !== "agenda" || this.laterDrawerOpen || !this.groupChildTaskIds.some(
        (id) => Object.prototype.hasOwnProperty.call(engineState.tasks, id)
      )) || this.anchoringTaskId !== null && !(snapshot.phase === "agenda" && !this.laterDrawerOpen && snapshot.timeline.some(
        (slot) => slot.kind === "task" && slot.task.id === this.anchoringTaskId
      )) || this.materializingGhostKey !== null && (snapshot.phase !== "agenda" || this.laterDrawerOpen) || this.renamingTaskId !== null && !(snapshot.phase === "agenda" && !this.laterDrawerOpen && snapshot.timeline.some(
        (slot) => slot.kind === "task" && slot.task.id === this.renamingTaskId
      )) && !(snapshot.phase === "triage" && !this.laterDrawerOpen && snapshot.triageCard?.id === this.renamingTaskId) && !(this.laterDrawerOpen && snapshot.laterTasks.some((task) => task.id === this.renamingTaskId));
      if (sameChrome && this.hasOpenInlineEditor() && !inlineEditorTargetMissing && this.dom.activeInlineInputEl !== null && this.dom.activeInlineInputEl.isConnected !== false && this.pendingFocusTarget === null) {
        if (snapshot.phase === "agenda") {
          updateAgendaClockInPlace(this.dom, snapshot);
        }
        if (inspectorVisible) {
          updateTaskInspectorInPlace(this.host, snapshot);
        }
        updateHeaderChromeInPlace(this.host, snapshot);
        if (this.materializingGhostKey) {
          const liveGhostIdx = snapshot.timeline.findIndex(
            (slot) => slot.kind === "ghost" && ghostKey(slot.ghost) === this.materializingGhostKey
          );
          if (liveGhostIdx !== -1) {
            const liveGhost = snapshot.timeline[liveGhostIdx];
            if (liveGhost.kind === "ghost") {
              this.dom.activeInlineInputEl.placeholder = `Fill ${formatDuration(liveGhost.durationMinutes)} gap\u2026`;
              const renderedIdx = this.dom.renderedSlotKeys.indexOf(`ghost:${this.materializingGhostKey}`);
              if (renderedIdx !== -1) {
                const timeEl = this.dom.slotTimeEls[renderedIdx];
                if (timeEl) {
                  timeEl.textContent = liveGhost.startFormatted;
                }
                const durEl = this.dom.slotDurationEls[renderedIdx];
                if (durEl) {
                  durEl.textContent = formatDuration(liveGhost.durationMinutes);
                }
              }
            }
          } else {
            this.dom.activeInlineInputEl.placeholder = "Gap closed \u2014 Enter to add task\u2026";
            const renderedIdx = this.dom.renderedSlotKeys.indexOf(`ghost:${this.materializingGhostKey}`);
            if (renderedIdx !== -1) {
              const durEl = this.dom.slotDurationEls[renderedIdx];
              if (durEl) {
                durEl.textContent = "0m";
              }
            }
          }
        }
        updateFooterStatusInPlace(this.host, snapshot);
        this.deferredSnapshot = snapshot;
        return;
      }
      if (sameChrome && this.dom.clockEl !== null && engineState === this.dom.lastRenderedState && snapshot.phase !== "agenda" && this.pendingFocusTarget === null) {
        updateHeaderChromeInPlace(this.host, snapshot);
        if (!snapshot.pendingTriagePrompt && this.dom.triagePromptBannerEl) {
          if (typeof this.dom.triagePromptBannerEl.remove === "function") {
            this.dom.triagePromptBannerEl.remove();
          } else if (this.dom.triagePromptBannerEl.parentElement) {
            this.dom.triagePromptBannerEl.parentElement.removeChild(this.dom.triagePromptBannerEl);
          }
          this.dom.triagePromptBannerEl = null;
        }
        updateFooterStatusInPlace(this.host, snapshot);
        return;
      }
      if (sameChrome && this.dom.clockEl !== null && engineState === this.dom.lastRenderedState && snapshot.phase === "agenda" && !this.hasOpenInlineEditor() && this.pendingFocusTarget === null && updateAgendaClockInPlace(this.dom, snapshot)) {
        updateHeaderChromeInPlace(this.host, snapshot);
        updateTaskInspectorInPlace(this.host, snapshot);
        if (!snapshot.pendingTriagePrompt && this.dom.triagePromptBannerEl) {
          if (typeof this.dom.triagePromptBannerEl.remove === "function") {
            this.dom.triagePromptBannerEl.remove();
          } else if (this.dom.triagePromptBannerEl.parentElement) {
            this.dom.triagePromptBannerEl.parentElement.removeChild(this.dom.triagePromptBannerEl);
          }
          this.dom.triagePromptBannerEl = null;
        }
        updateFooterStatusInPlace(this.host, snapshot);
        return;
      }
      if (sameChrome && snapshot.phase === "dump" && !this.laterDrawerOpen && !this.helpOpen && this.dom.dumpInputEl !== null && this.dom.dumpInputEl.isConnected !== false) {
        updateDumpPhaseInPlace(this.host, snapshot);
        return;
      }
      const activeEl = this.doc.activeElement ?? null;
      const hadFocusInside = Boolean(activeEl && this.container.contains?.(activeEl));
      const preservedFocusKey = hadFocusInside ? activeEl?.getAttribute("data-focus-key") ?? null : null;
      const preservedSelStart = hadFocusInside ? activeEl?.selectionStart ?? null : null;
      const preservedSelEnd = hadFocusInside ? activeEl?.selectionEnd ?? null : null;
      if (!this.hasRenderedOnce) {
        this.hasRenderedOnce = true;
        if (this.pendingFocusTarget === null) {
          this.pendingFocusTarget = snapshot.phase === "dump" ? "dump" : "root";
        }
      }
      this.syncSelection(snapshot);
      if (this.dom.lastRenderedPhase !== null && this.dom.lastRenderedPhase !== snapshot.phase && (this.appendOpen || this.groupOpen || this.searchOpen && snapshot.phase === "dump" && !this.laterDrawerOpen)) {
        this.appendOpen = false;
        this.appendDraft = "";
        this.groupOpen = false;
        this.groupDraft = "";
        this.groupChildTaskIds = [];
        if (snapshot.phase === "dump" && !this.laterDrawerOpen) {
          this.searchOpen = false;
          this.searchDraft = "";
        }
      }
      if (snapshot.phase === "dump" && !this.laterDrawerOpen) {
        if (this.appendOpen) {
          this.appendOpen = false;
          this.appendDraft = "";
        }
        if (this.searchOpen) {
          this.searchOpen = false;
          this.searchDraft = "";
        }
      }
      if (this.groupOpen) {
        const surviving = this.groupChildTaskIds.filter(
          (id) => Object.prototype.hasOwnProperty.call(engineState.tasks, id)
        );
        if (snapshot.phase !== "agenda" || this.laterDrawerOpen || surviving.length === 0) {
          this.groupOpen = false;
          this.groupDraft = "";
          this.groupChildTaskIds = [];
        } else if (surviving.length !== this.groupChildTaskIds.length) {
          this.groupChildTaskIds = surviving;
        }
      }
      if (this.anchoringTaskId) {
        const exists = snapshot.phase === "agenda" && !this.laterDrawerOpen && snapshot.timeline.some(
          (slot) => slot.kind === "task" && slot.task.id === this.anchoringTaskId
        );
        if (!exists) {
          this.anchoringTaskId = null;
          this.anchorDraft = "";
          this.anchoringReferenceDate = null;
        }
      }
      if (this.renamingTaskId) {
        const existsInTimeline = snapshot.phase === "agenda" && !this.laterDrawerOpen && snapshot.timeline.some(
          (slot) => slot.kind === "task" && slot.task.id === this.renamingTaskId
        );
        const existsInTriage = snapshot.phase === "triage" && !this.laterDrawerOpen && snapshot.triageCard?.id === this.renamingTaskId;
        const existsInLater = this.laterDrawerOpen && snapshot.laterTasks.some((task) => task.id === this.renamingTaskId);
        if (!existsInTimeline && !existsInTriage && !existsInLater) {
          this.renamingTaskId = null;
          this.renameDraft = "";
        }
      }
      if (this.materializingGhostKey) {
        const exists = snapshot.phase === "agenda" && !this.laterDrawerOpen && snapshot.timeline.some(
          (slot) => slot.kind === "ghost" && ghostKey(slot.ghost) === this.materializingGhostKey
        );
        if (!exists) {
          this.materializingGhostKey = null;
          this.ghostDraft = "";
        }
      }
      const wasLaterOpen = this.dom.lastRenderedLaterOpen;
      const prevBodyScrollTop = sameScrollContext && this.dom.bodyEl && typeof this.dom.bodyEl.scrollTop === "number" ? this.dom.bodyEl.scrollTop : null;
      this.resetDomRefs();
      this.deferredSnapshot = null;
      const focusTargets = /* @__PURE__ */ new Map();
      clearElement(this.container);
      const rootClass = this.mouse.enableHoverActions ? "sns-root" : "sns-root sns-no-hover-actions";
      const root = this.host.el("div", rootClass, void 0, {
        "data-phase": snapshot.phase,
        tabindex: "-1"
      });
      root.tabIndex = -1;
      root.addEventListener("click", (ev) => {
        if (this.disposed) {
          return;
        }
        const clicked = ev?.target ?? null;
        if (isEditableTarget(clicked)) {
          return;
        }
        const tag = typeof clicked?.tagName === "string" ? clicked.tagName.toUpperCase() : "";
        if (tag === "BUTTON" || tag === "A") {
          return;
        }
        if (this.dom.activeInlineInputEl && this.dom.activeInlineInputEl.isConnected !== false) {
          return;
        }
        if (this.dom.lastRenderedPhase === "dump" && !this.dumpNormalMode && !this.laterDrawerOpen && !this.helpOpen && this.dom.dumpInputEl && this.dom.dumpInputEl.isConnected !== false) {
          return;
        }
        const currentActive = this.doc.activeElement ?? null;
        if (!currentActive || !this.container.contains?.(currentActive)) {
          root.focus?.({ preventScroll: true });
        }
      });
      this.dom.rootEl = root;
      focusTargets.set("root", root);
      const shell = this.host.el("div", "sns-shell");
      root.appendChild(shell);
      shell.appendChild(renderHeader(this.host, snapshot));
      if (this.appendOpen && (snapshot.phase !== "dump" || this.laterDrawerOpen)) {
        const { bar, input } = renderQuickAppendBar(this.host);
        this.dom.activeInlineInputEl = input;
        focusTargets.set("append", input);
        shell.appendChild(bar);
      }
      if (this.groupOpen && snapshot.phase === "agenda" && !this.laterDrawerOpen) {
        const { bar, input } = renderGroupTasksBar(this.host);
        this.dom.activeInlineInputEl = input;
        focusTargets.set("group", input);
        shell.appendChild(bar);
      }
      if (this.searchOpen && (snapshot.phase !== "dump" || this.laterDrawerOpen)) {
        const { bar, input } = renderSearchBar(this.host);
        this.dom.activeInlineInputEl = input;
        focusTargets.set("search", input);
        shell.appendChild(bar);
      }
      const body = this.host.el("div", "sns-body");
      this.dom.bodyEl = body;
      shell.appendChild(body);
      if (snapshot.phase === "dump") {
        if (!this.laterDrawerOpen) {
          const { section, input } = renderDumpPhase(this.host, snapshot);
          this.dom.dumpInputEl = input;
          focusTargets.set("dump", input);
          body.appendChild(section);
        }
      } else if (snapshot.phase === "triage") {
        body.appendChild(renderTriagePhase(this.host, snapshot, focusTargets));
      } else {
        body.appendChild(renderAgendaPhase(this.host, snapshot, focusTargets));
      }
      if (this.laterDrawerOpen) {
        body.appendChild(renderLaterDrawer(this.host, snapshot.laterTasks, focusTargets));
      }
      if (inspectorVisible) {
        shell.appendChild(renderTaskInspectorPanel(this.host, snapshot));
      }
      shell.appendChild(renderFooter(this.host, snapshot));
      if (this.helpOpen) {
        root.appendChild(renderHelpOverlay(this.host));
      }
      this.container.appendChild(root);
      if (prevBodyScrollTop !== null && typeof body.scrollTop === "number") {
        body.scrollTop = prevBodyScrollTop;
      }
      this.dom.lastRenderedPhase = snapshot.phase;
      this.dom.lastRenderedState = engineState;
      this.dom.lastRenderedSubAgendaParentId = snapshot.activeSubAgendaParentId;
      this.dom.lastRenderedLaterOpen = this.laterDrawerOpen;
      this.dom.lastRenderedInspectorOpen = inspectorVisible;
      this.dom.lastRenderedHelpOpen = this.helpOpen;
      this.dom.lastRenderedArrangeMode = snapshot.arrangeMode;
      this.dom.lastRenderedHideDone = snapshot.hideDone;
      this.dom.lastRenderedSelectedTaskIdsKey = selectedTaskIdsKey;
      this.dom.lastRenderedPendingTriagePrompt = snapshot.pendingTriagePrompt;
      this.dom.lastRenderedStatusMessage = snapshot.statusMessage;
      this.dom.lastRenderedStatusTone = snapshot.statusTone;
      this.dom.lastRenderedLocale = currentLocale;
      this.dom.lastRenderedTimeZone = currentTimeZone;
      const target = this.pendingFocusTarget;
      this.pendingFocusTarget = null;
      if (this.laterDrawerOpen && !wasLaterOpen) {
        scrollElementIntoContainer(body, this.dom.laterDrawerEl, { alignTopIfTaller: true });
      } else if (target !== null) {
        if (this.laterDrawerOpen) {
          scrollElementIntoContainer(body, this.dom.laterItemEls[this.laterSelectedIndex]);
        } else if (snapshot.phase === "agenda") {
          scrollElementIntoContainer(body, this.dom.slotCardEls[this.selectedIndex]);
        }
      }
      let resolvedFocusKey = null;
      if (target !== null) {
        resolvedFocusKey = target === "root" && snapshot.phase === "dump" && !this.dumpNormalMode && !this.helpOpen && !this.laterDrawerOpen && !this.hasOpenInlineEditor() && focusTargets.has("dump") ? "dump" : target;
      } else if (hadFocusInside) {
        if (preservedFocusKey && focusTargets.has(preservedFocusKey)) {
          resolvedFocusKey = preservedFocusKey;
        } else if (snapshot.phase === "dump" && !this.dumpNormalMode && !this.helpOpen && !this.laterDrawerOpen) {
          resolvedFocusKey = "dump";
        } else {
          resolvedFocusKey = "root";
        }
      }
      if (resolvedFocusKey) {
        const focusEl = focusTargets.get(resolvedFocusKey) ?? focusTargets.get("root");
        if (focusEl) {
          focusEl.focus?.({ preventScroll: true });
          if (preservedFocusKey === resolvedFocusKey && preservedSelStart !== null && preservedSelEnd !== null && typeof focusEl.setSelectionRange === "function") {
            try {
              focusEl.setSelectionRange(preservedSelStart, preservedSelEnd);
            } catch {
            }
          }
        }
      }
    }
  };

  // src/obsidian/load-file-picker.ts
  var AGENDA_FILE_PATTERN = /^agenda-/i;
  function sortMarkdownFilesForLoadPicker(files) {
    const isAgenda = (f) => AGENDA_FILE_PATTERN.test(f.basename || f.name);
    const safeMtime = (f) => typeof f.stat?.mtime === "number" && Number.isFinite(f.stat.mtime) ? f.stat.mtime : 0;
    return files.filter((f) => {
      const lower = f.name.toLowerCase();
      return lower !== WORKSPACE_META_FILENAME && lower !== AGENDA_HISTORY_FILENAME;
    }).sort((a, b) => {
      const agendaDiff = Number(isAgenda(b)) - Number(isAgenda(a));
      if (agendaDiff !== 0) {
        return agendaDiff;
      }
      const mtimeDiff = safeMtime(b) - safeMtime(a);
      return mtimeDiff !== 0 ? mtimeDiff : a.path.localeCompare(b.path);
    });
  }

  // src/demo/browser-vault.ts
  function normalizePath(path) {
    return path.replace(/\\/g, "/").replace(/^\/+|\/+$/g, "").replace(/\/+/g, "/");
  }
  function makeTFile(path, stat) {
    const clean = normalizePath(path);
    const slashIdx = clean.lastIndexOf("/");
    const name = slashIdx === -1 ? clean : clean.slice(slashIdx + 1);
    const dotIdx = name.lastIndexOf(".");
    const extension = dotIdx <= 0 ? "" : name.slice(dotIdx + 1).toLowerCase();
    const basename = dotIdx <= 0 ? name : name.slice(0, dotIdx);
    return stat ? { path: clean, name, extension, basename, stat } : { path: clean, name, extension, basename };
  }
  var BrowserMemoryVault = class {
    files = /* @__PURE__ */ new Map();
    stats = /* @__PURE__ */ new Map();
    folders = /* @__PURE__ */ new Set();
    eventListeners = /* @__PURE__ */ new Map();
    changeListeners = /* @__PURE__ */ new Set();
    nextEventId = 1;
    nextMtime = 1;
    adapter;
    constructor() {
      this.adapter = {
        exists: async (normalizedPath) => {
          return this.files.has(normalizePath(normalizedPath));
        },
        read: async (normalizedPath) => {
          const clean = normalizePath(normalizedPath);
          const content = this.files.get(clean);
          if (content === void 0) {
            throw new Error(`File not found: ${clean}`);
          }
          return content;
        },
        write: async (normalizedPath, data) => {
          const clean = normalizePath(normalizedPath);
          if (!clean) {
            throw new Error("Invalid empty file path");
          }
          this.ensureParentFolders(clean);
          this.setFileContent(clean, data);
          this.notifyChange();
        },
        remove: async (normalizedPath) => {
          const clean = normalizePath(normalizedPath);
          this.files.delete(clean);
          this.stats.delete(clean);
          this.notifyChange();
        },
        rmdir: async (normalizedPath, recursive = true) => {
          const clean = normalizePath(normalizedPath);
          if (!clean) {
            return;
          }
          this.folders.delete(clean);
          if (recursive) {
            const prefix = `${clean}/`;
            for (const key of [...this.files.keys()]) {
              if (key.startsWith(prefix) || key === clean) {
                this.files.delete(key);
                this.stats.delete(key);
              }
            }
            for (const f of [...this.folders]) {
              if (f.startsWith(prefix)) {
                this.folders.delete(f);
              }
            }
          }
          this.notifyChange();
        }
      };
    }
    onChange(listener) {
      this.changeListeners.add(listener);
      return () => {
        this.changeListeners.delete(listener);
      };
    }
    notifyChange() {
      for (const listener of [...this.changeListeners]) {
        listener();
      }
    }
    emit(name, file, oldPath) {
      const map = this.eventListeners.get(name);
      if (!map) {
        return;
      }
      for (const listener of [...map.values()]) {
        listener(file, oldPath);
      }
    }
    ensureParentFolders(filePath) {
      const parts = filePath.split("/");
      let current = "";
      for (let i = 0; i < parts.length - 1; i++) {
        current = current ? `${current}/${parts[i]}` : parts[i];
        this.folders.add(current);
      }
    }
    setFileContent(cleanPath, data) {
      this.files.set(cleanPath, data);
      const stat = { mtime: this.nextMtime++, size: data.length };
      this.stats.set(cleanPath, stat);
      return makeTFile(cleanPath, stat);
    }
    clear() {
      this.files.clear();
      this.stats.clear();
      this.folders.clear();
      this.notifyChange();
    }
    listAllFiles() {
      return [...this.files.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([path, content]) => {
        const slashIdx = path.lastIndexOf("/");
        const name = slashIdx === -1 ? path : path.slice(slashIdx + 1);
        const lowerName = name.toLowerCase();
        return {
          path,
          name,
          content,
          isMeta: name.startsWith(".") || lowerName === WORKSPACE_META_FILENAME || lowerName === AGENDA_HISTORY_FILENAME
        };
      });
    }
    readRaw(path) {
      return this.files.get(normalizePath(path));
    }
    /**
     * Simulates an external edit (e.g., editing the `.md` file in Obsidian or Vim),
     * triggering Obsidian's `create` or `modify` Vault event.
     */
    async writeExternalFile(path, data) {
      const clean = normalizePath(path);
      if (!clean) {
        throw new Error("Invalid empty file path");
      }
      const existed = this.files.has(clean);
      this.ensureParentFolders(clean);
      const file = this.setFileContent(clean, data);
      this.emit(existed ? "modify" : "create", file);
      this.notifyChange();
      return file;
    }
    getMarkdownFiles() {
      const result = [];
      for (const path of this.files.keys()) {
        const f = makeTFile(path, this.stats.get(path));
        if (f.extension === "md") {
          result.push(f);
        }
      }
      return result;
    }
    getAbstractFileByPath(path) {
      const clean = normalizePath(path);
      if (this.files.has(clean)) {
        return makeTFile(clean, this.stats.get(clean));
      }
      if (this.folders.has(clean)) {
        const slashIdx = clean.lastIndexOf("/");
        const name = slashIdx === -1 ? clean : clean.slice(slashIdx + 1);
        return { path: clean, name };
      }
      return null;
    }
    async read(file) {
      const clean = normalizePath(file.path);
      const content = this.files.get(clean);
      if (content === void 0) {
        throw new Error(`File not found: ${clean}`);
      }
      return content;
    }
    async create(path, data) {
      const clean = normalizePath(path);
      if (!clean) {
        throw new Error("Invalid empty file path");
      }
      this.ensureParentFolders(clean);
      const file = this.setFileContent(clean, data);
      this.emit("create", file);
      this.notifyChange();
      return file;
    }
    async modify(file, data) {
      const clean = normalizePath(file.path);
      if (!clean || !this.files.has(clean)) {
        throw new Error(`File not found: ${clean}`);
      }
      const updated = this.setFileContent(clean, data);
      this.emit("modify", updated);
      this.notifyChange();
    }
    async delete(file) {
      const clean = normalizePath(file.path);
      if (!clean) {
        return;
      }
      const wasFolder = this.folders.delete(clean);
      if (wasFolder) {
        const prefix = `${clean}/`;
        for (const key of [...this.files.keys()]) {
          if (key.startsWith(prefix)) {
            this.files.delete(key);
            this.stats.delete(key);
          }
        }
        for (const sub of [...this.folders]) {
          if (sub.startsWith(prefix)) {
            this.folders.delete(sub);
          }
        }
      }
      this.files.delete(clean);
      this.stats.delete(clean);
      const slashIdx = clean.lastIndexOf("/");
      const name = slashIdx === -1 ? clean : clean.slice(slashIdx + 1);
      const normalizedFile = file.path === clean ? file : { ...file, path: clean, name };
      this.emit("delete", normalizedFile);
      this.notifyChange();
    }
    async createFolder(path) {
      const clean = normalizePath(path);
      if (clean.length > 0) {
        this.ensureParentFolders(clean);
        this.folders.add(clean);
      }
    }
    on(name, callback) {
      let map = this.eventListeners.get(name);
      if (!map) {
        map = /* @__PURE__ */ new Map();
        this.eventListeners.set(name, map);
      }
      const id = this.nextEventId++;
      map.set(id, callback);
      return { id };
    }
    offref(ref) {
      if (!ref || typeof ref.id !== "number") {
        return;
      }
      for (const map of this.eventListeners.values()) {
        map.delete(ref.id);
      }
    }
  };

  // src/demo/scenarios.ts
  var DEMO_TASKS_FOLDER = "StreamAndStones";
  var DEMO_SCENARIOS = [
    {
      id: "showcase",
      label: "Stream & Stones Showcase",
      description: "Complete Agenda demo at 17:23: Liquid tasks, a 7m Ghost gap before an 18:00 [STONE] meeting, a full stone jump, linked subtask rollup duration (20m + 2 subtasks = 50m), and a Later item.",
      initialClockIso: "2026-11-21T17:23:00",
      tasks: [
        {
          id: "2026-11-21-1701-a1b2-review-release-notes",
          title: "Review release notes",
          status: "todo",
          anchored: false,
          duration: 30,
          links: [],
          body: "# Review release notes\n\nCheck changelog highlights before publishing."
        },
        {
          id: "2026-11-21-1702-c3d4-team-sync-meeting",
          title: "Team sync meeting",
          status: "todo",
          anchored: true,
          due: "2026-11-21T18:00:00",
          duration: 30,
          links: [],
          body: "# Team sync meeting\n\nAnchored Stone at 18:00. Liquid tasks flow around this without splitting."
        },
        {
          id: "2026-11-21-1703-e5f6-ship-v1-announcement",
          title: "Ship v1 announcement",
          status: "todo",
          anchored: false,
          duration: 20,
          links: ["2026-11-21-1704-g7h8-record-demo-gif", "2026-11-21-1705-i9j0-verify-install-steps"],
          body: [
            "# Ship v1 announcement",
            "",
            "Parent task with two linked subtasks (BFS Rollup adds their todo durations automatically):",
            "- [[2026-11-21-1704-g7h8-record-demo-gif|Record demo GIF]]",
            "- [[2026-11-21-1705-i9j0-verify-install-steps|Verify install steps]]"
          ].join("\n")
        },
        {
          id: "2026-11-21-1704-g7h8-record-demo-gif",
          title: "Record demo GIF",
          status: "todo",
          anchored: false,
          duration: 15,
          links: [],
          body: "# Record demo GIF\n\nSubtask linked from Ship v1 announcement (+15m rollup)."
        },
        {
          id: "2026-11-21-1705-i9j0-verify-install-steps",
          title: "Verify install steps",
          status: "todo",
          anchored: false,
          duration: 15,
          links: [],
          body: "# Verify install steps\n\nSubtask linked from Ship v1 announcement (+15m rollup)."
        },
        {
          id: "2026-11-21-1706-k1l2-clean-up-backlog",
          title: "Clean up backlog ideas",
          status: "todo",
          anchored: false,
          duration: 25,
          links: [],
          body: "# Clean up backlog ideas\n\nDeferred to Later \u2014 still stored in the exact same flat folder."
        }
      ],
      meta: {
        version: 1,
        phase: "agenda",
        triageQueue: [],
        nowOrder: [
          "2026-11-21-1701-a1b2-review-release-notes",
          "2026-11-21-1702-c3d4-team-sync-meeting",
          "2026-11-21-1703-e5f6-ship-v1-announcement"
        ],
        laterOrder: [
          "2026-11-21-1706-k1l2-clean-up-backlog",
          "2026-11-21-1704-g7h8-record-demo-gif",
          "2026-11-21-1705-i9j0-verify-install-steps"
        ]
      }
    },
    {
      id: "triage",
      label: "Swipe Triage Queue",
      description: "4 freshly captured thoughts waiting in Phase 2 Triage. Drag cards left (Later) or right (Now), or use the buttons.",
      initialClockIso: "2026-11-21T17:23:00",
      tasks: [
        {
          id: "2026-11-21-1710-t1a1-finish-slides",
          title: "Finish demo slides for tomorrow",
          status: "todo",
          anchored: false,
          duration: 30,
          links: [],
          body: "# Finish demo slides for tomorrow"
        },
        {
          id: "2026-11-21-1711-t2b2-buy-coffee-beans",
          title: "Buy espresso coffee beans",
          status: "todo",
          anchored: false,
          duration: 15,
          links: [],
          body: "# Buy espresso coffee beans"
        },
        {
          id: "2026-11-21-1712-t3c3-reply-to-alex",
          title: "Reply to Alex about plugin feedback",
          status: "todo",
          anchored: false,
          duration: 10,
          links: [],
          body: "# Reply to Alex about plugin feedback"
        },
        {
          id: "2026-11-21-1713-t4d4-plan-weekend-hike",
          title: "Plan weekend hike route",
          status: "todo",
          anchored: false,
          duration: 20,
          links: [],
          body: "# Plan weekend hike route"
        }
      ],
      meta: {
        version: 1,
        phase: "triage",
        triageQueue: [
          "2026-11-21-1710-t1a1-finish-slides",
          "2026-11-21-1711-t2b2-buy-coffee-beans",
          "2026-11-21-1712-t3c3-reply-to-alex",
          "2026-11-21-1713-t4d4-plan-weekend-hike"
        ],
        nowOrder: [],
        laterOrder: []
      }
    },
    {
      id: "collision",
      label: "Present-Time & Stone Collision",
      description: "Shows a past-due Stone (17:10) pushed forward by Present Time (17:23), colliding with and pushing a second Stone (17:35), followed by a liquid task.",
      initialClockIso: "2026-11-21T17:23:00",
      tasks: [
        {
          id: "2026-11-21-1700-p1a1-overdue-standup",
          title: "Overdue standup (due 17:10)",
          status: "todo",
          anchored: true,
          due: "2026-11-21T17:10:00",
          duration: 20,
          links: [],
          body: "# Overdue standup (due 17:10)\n\nBecause current time is 17:23, Present-Time Primacy pushes this Stone to 17:23\u201317:43."
        },
        {
          id: "2026-11-21-1701-p2b2-client-call",
          title: "Client check-in (due 17:35)",
          status: "todo",
          anchored: true,
          due: "2026-11-21T17:35:00",
          duration: 15,
          links: [],
          body: "# Client check-in (due 17:35)\n\nPushed to 17:43\u201317:58 by Stone-Stone collision."
        },
        {
          id: "2026-11-21-1702-p3c3-send-summary-email",
          title: "Send summary email",
          status: "todo",
          anchored: false,
          duration: 15,
          links: [],
          body: "# Send summary email\n\nFlows cleanly right after the two colliding Stones."
        }
      ],
      meta: {
        version: 1,
        phase: "agenda",
        triageQueue: [],
        nowOrder: [
          "2026-11-21-1700-p1a1-overdue-standup",
          "2026-11-21-1701-p2b2-client-call",
          "2026-11-21-1702-p3c3-send-summary-email"
        ],
        laterOrder: []
      }
    },
    {
      id: "fresh",
      label: "Fresh Brain Dump",
      description: "Start from zero in Phase 1 Brain Dump. Type one thought per line and watch flat .md files appear immediately.",
      initialClockIso: "2026-11-21T17:23:00",
      tasks: [],
      meta: {
        version: 1,
        phase: "dump",
        triageQueue: [],
        nowOrder: [],
        laterOrder: []
      }
    }
  ];
  function getDemoScenario(id) {
    return DEMO_SCENARIOS.find((s) => s.id === id) ?? DEMO_SCENARIOS[0];
  }
  async function seedBrowserVault(vault, scenario, tasksFolder = DEMO_TASKS_FOLDER) {
    vault.clear();
    await vault.createFolder(tasksFolder);
    for (const task of scenario.tasks) {
      const path = joinVaultPath(tasksFolder, `${task.id}.md`);
      await vault.create(path, serializeTaskMarkdown(task));
    }
    const metaPath = joinVaultPath(tasksFolder, OBSIDIAN_META_FILENAME);
    await vault.adapter.write(metaPath, serializeWorkspaceMetaMarkdown(scenario.meta));
  }

  // src/demo/app.ts
  function parseLocalIso(iso) {
    const fallback = () => new Date(2026, 10, 21, 17, 23, 0, 0);
    if (typeof iso !== "string") {
      return fallback();
    }
    const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(iso.trim());
    if (!match) {
      return fallback();
    }
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const hour = Number(match[4]);
    const minute = Number(match[5]);
    const second = Number(match[6] ?? "0");
    if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 59) {
      return fallback();
    }
    const parsed = new Date(year, month - 1, day, hour, minute, second, 0);
    if (Number.isNaN(parsed.getTime()) || parsed.getFullYear() !== year || parsed.getMonth() !== month - 1 || parsed.getDate() !== day) {
      return fallback();
    }
    return parsed;
  }
  async function bootstrapDemoApp() {
    const params = new URLSearchParams(window.location.search);
    const initialScenarioParam = params.get("scenario") ?? "showcase";
    const initialTheme = params.get("theme") === "light" ? "light" : "dark";
    const initialBanner = params.get("banner");
    document.documentElement.dataset.theme = initialTheme;
    const pluginMount = document.getElementById("sns-plugin-mount");
    const scenarioSelect = document.getElementById("demo-scenario-select");
    const scenarioDesc = document.getElementById("demo-scenario-desc");
    const clockReadout = document.getElementById("demo-clock-readout");
    const fileListEl = document.getElementById("vault-file-list");
    const fileCountEl = document.getElementById("vault-file-count");
    const fileEditorEl = document.getElementById("vault-file-editor");
    const fileSelectedPathEl = document.getElementById("vault-selected-path");
    const saveExternalBtn = document.getElementById("vault-save-external");
    const externalStatusEl = document.getElementById("vault-external-status");
    const bannerEl = document.getElementById("demo-caption-banner");
    const themeBtn = document.getElementById("demo-theme-btn");
    const vaultToggleBtn = document.getElementById("demo-vault-toggle");
    const demoGridEl = document.getElementById("demo-grid");
    const vaultPaneEl = document.getElementById("demo-pane-vault");
    if (!pluginMount) {
      throw new Error("Missing #sns-plugin-mount element");
    }
    const vault = new BrowserMemoryVault();
    let simulatedNow = parseLocalIso(getDemoScenario(initialScenarioParam).initialClockIso);
    let liveClockTimer = null;
    let currentScenarioId = getDemoScenario(initialScenarioParam).id;
    let selectedFilePath = null;
    let repo = new ObsidianVaultRepository(vault, DEMO_TASKS_FOLDER);
    let viewModel;
    let syncController = null;
    let renderer = null;
    const setBanner = (text) => {
      if (!bannerEl) {
        return;
      }
      if (!text) {
        bannerEl.hidden = true;
        bannerEl.textContent = "";
      } else {
        bannerEl.hidden = false;
        bannerEl.textContent = text;
      }
    };
    setBanner(initialBanner);
    const updateClockReadout = () => {
      if (clockReadout) {
        clockReadout.textContent = `${formatHHMM(simulatedNow)}${liveClockTimer !== null ? " (live)" : " (sim)"}`;
      }
    };
    let lastLoadedEditorPath = null;
    let lastLoadedEditorContent = "";
    let activeDemoMenuEl = null;
    let activeDemoMenuCleanup = null;
    let activeDemoPickerEl = null;
    let activeDemoPickerCleanup = null;
    const dismissDemoMenu = () => {
      if (activeDemoMenuCleanup) {
        activeDemoMenuCleanup();
        activeDemoMenuCleanup = null;
      }
      if (activeDemoMenuEl) {
        activeDemoMenuEl.remove();
        activeDemoMenuEl = null;
      }
    };
    const dismissDemoPicker = (restoreFocus = false) => {
      if (activeDemoPickerCleanup) {
        activeDemoPickerCleanup();
        activeDemoPickerCleanup = null;
      }
      if (activeDemoPickerEl) {
        activeDemoPickerEl.remove();
        activeDemoPickerEl = null;
      }
      if (restoreFocus && !disposed) {
        pluginMount.focus();
      }
    };
    const dismissDemoOverlays = () => {
      dismissDemoMenu();
      dismissDemoPicker(false);
    };
    const showDemoTaskMenu = (pos, actions) => {
      dismissDemoOverlays();
      if (disposed || !actions || actions.length === 0) {
        return;
      }
      const menu = document.createElement("div");
      menu.className = "sns-demo-task-menu";
      menu.style.position = "fixed";
      menu.style.zIndex = "9999";
      menu.style.minWidth = "190px";
      menu.style.padding = "6px";
      menu.style.borderRadius = "8px";
      menu.style.border = "1px solid var(--background-modifier-border, #444)";
      menu.style.background = "var(--background-secondary, #222)";
      menu.style.boxShadow = "0 8px 24px rgba(0,0,0,0.35)";
      menu.style.display = "flex";
      menu.style.flexDirection = "column";
      menu.style.gap = "2px";
      const viewportW = Number.isFinite(window.innerWidth) ? window.innerWidth : 800;
      const viewportH = Number.isFinite(window.innerHeight) ? window.innerHeight : 600;
      const rawX = pos && Number.isFinite(pos.x) ? pos.x : viewportW / 2;
      const rawY = pos && Number.isFinite(pos.y) ? pos.y : viewportH / 2;
      const x = Math.min(Math.max(8, rawX), Math.max(8, viewportW - 210));
      const y = Math.min(Math.max(8, rawY), Math.max(8, viewportH - 280));
      menu.style.left = `${x}px`;
      menu.style.top = `${y}px`;
      for (const act of actions) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.textContent = act.label;
        btn.style.textAlign = "left";
        btn.style.padding = "6px 10px";
        btn.style.border = "none";
        btn.style.borderRadius = "5px";
        btn.style.background = "transparent";
        btn.style.color = "inherit";
        btn.style.cursor = "pointer";
        btn.addEventListener("click", (ev) => {
          ev.stopPropagation();
          dismissDemoMenu();
          act.action();
        });
        menu.appendChild(btn);
      }
      document.body.appendChild(menu);
      activeDemoMenuEl = menu;
      const onOutsideClick = (ev) => {
        if (activeDemoMenuEl && !activeDemoMenuEl.contains(ev.target)) {
          dismissDemoMenu();
        }
      };
      const onEscape = (ev) => {
        if (ev.key === "Escape") {
          dismissDemoMenu();
        }
      };
      activeDemoMenuCleanup = () => {
        document.removeEventListener("pointerdown", onOutsideClick, true);
        document.removeEventListener("keydown", onEscape, true);
      };
      document.addEventListener("pointerdown", onOutsideClick, true);
      document.addEventListener("keydown", onEscape, true);
    };
    const renderVaultInspector = (forceSyncEditor = false) => {
      const entries = vault.listAllFiles();
      const mdEntries = entries.filter((e) => !e.isMeta);
      if (fileCountEl) {
        fileCountEl.textContent = `${mdEntries.length} flat .md file${mdEntries.length === 1 ? "" : "s"} \xB7 0 subfolders`;
      }
      const selectedEntry = selectedFilePath ? entries.find((e) => e.path === selectedFilePath) : void 0;
      if (!selectedEntry) {
        selectedFilePath = mdEntries[mdEntries.length - 1]?.path ?? entries[0]?.path ?? null;
      }
      if (fileListEl) {
        fileListEl.innerHTML = "";
        if (entries.length === 0) {
          const empty = document.createElement("div");
          empty.className = "vault-empty";
          empty.textContent = "No files yet. Capture a thought in Phase 1 Brain Dump!";
          fileListEl.appendChild(empty);
        } else {
          for (const entry of entries) {
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = `vault-file-item${entry.path === selectedFilePath ? " is-selected" : ""}${entry.isMeta ? " is-meta" : ""}`;
            btn.textContent = entry.name;
            btn.title = entry.path;
            btn.addEventListener("click", () => {
              selectedFilePath = entry.path;
              renderVaultInspector(true);
            });
            fileListEl.appendChild(btn);
          }
        }
      }
      if (fileSelectedPathEl) {
        fileSelectedPathEl.textContent = selectedFilePath ?? "No file selected";
      }
      if (fileEditorEl) {
        const content = selectedFilePath ? vault.readRaw(selectedFilePath) ?? "" : "";
        const isDifferentFile = selectedFilePath !== lastLoadedEditorPath;
        const isDirty = !isDifferentFile && fileEditorEl.value !== lastLoadedEditorContent;
        if (forceSyncEditor || isDifferentFile || !isDirty) {
          fileEditorEl.value = content;
          lastLoadedEditorPath = selectedFilePath;
          lastLoadedEditorContent = content;
        }
        fileEditorEl.disabled = !selectedFilePath;
      }
      if (saveExternalBtn) {
        saveExternalBtn.disabled = !selectedFilePath;
      }
    };
    let disposed = false;
    let loadSeq = 0;
    let scenarioQueue = Promise.resolve();
    const domCleanups = [];
    const listen = (target, type, handler) => {
      if (!target) {
        return;
      }
      target.addEventListener(type, handler);
      domCleanups.push(() => {
        target.removeEventListener(type, handler);
      });
    };
    const stopLiveClock = () => {
      if (liveClockTimer !== null) {
        window.clearInterval(liveClockTimer);
        liveClockTimer = null;
      }
    };
    const unsubVault = vault.onChange(() => {
      if (!disposed) {
        renderVaultInspector(false);
      }
    });
    const showDemoLoadFilePicker = (targetPhase, seqAtOpen) => {
      dismissDemoOverlays();
      if (disposed || seqAtOpen !== loadSeq) {
        return;
      }
      const sortedFiles = sortMarkdownFilesForLoadPicker(vault.getMarkdownFiles());
      if (sortedFiles.length === 0) {
        viewModel.setTransientStatus("No Markdown (.md) files in demo vault to load.", "error");
        return;
      }
      const tasksByFilename = /* @__PURE__ */ new Map();
      for (const [id, task] of Object.entries(viewModel.engine.state.tasks)) {
        tasksByFilename.set(`${id}.md`, task.title);
      }
      const allItems = sortedFiles.map((file, idx) => {
        const raw = vault.readRaw(file.path) ?? "";
        const isSnapshot = /^agenda-/i.test(file.basename || file.name) || isAgendaExportMarkdown(raw);
        const hasLinksOrTodos = isSnapshot || isLinkListMarkdown(raw) || extractDigestCandidateTargets(raw).length > 0 || /^[ \t]*(?:[-*+]|\d+\.)\s+\[[ xX]\]\s+\S/m.test(raw);
        const headingMatch = /^#\s+(.+)$/m.exec(raw);
        const taskTitle = tasksByFilename.get(file.name) ?? headingMatch?.[1]?.trim() ?? "";
        const badge = isSnapshot ? "snapshot" : hasLinksOrTodos ? "links" : "task";
        const tier = isSnapshot ? 0 : hasLinksOrTodos ? 1 : 2;
        return {
          path: file.path,
          name: file.name,
          title: taskTitle || file.basename || file.name,
          badge,
          tier,
          baseOrder: idx
        };
      });
      allItems.sort((a, b) => a.tier !== b.tier ? a.tier - b.tier : a.baseOrder - b.baseOrder);
      let query = "";
      let selectedIdx = 0;
      let filteredItems = allItems;
      const commitPath = (chosenPath) => {
        dismissDemoPicker(false);
        void (async () => {
          try {
            if (disposed || seqAtOpen !== loadSeq) {
              return;
            }
            const { vaultPath, content } = await repo.readMarkdownFile(chosenPath);
            if (disposed || seqAtOpen !== loadSeq) {
              return;
            }
            await viewModel.loadFromLinkFile(content, targetPhase, vaultPath);
            if (disposed || seqAtOpen !== loadSeq) {
              return;
            }
            selectedFilePath = vaultPath;
            renderVaultInspector(true);
            pluginMount.focus();
          } catch (err) {
            if (!disposed && seqAtOpen === loadSeq) {
              viewModel.setTransientStatus(
                `Could not load "${chosenPath}": ${err instanceof Error ? err.message : String(err)}`,
                "error"
              );
              pluginMount.focus();
            }
          }
        })();
      };
      const backdrop = document.createElement("div");
      backdrop.className = "sns-demo-picker-backdrop";
      backdrop.setAttribute("data-role", "demo-load-picker");
      backdrop.addEventListener("click", () => {
        dismissDemoPicker(true);
      });
      const dialog = document.createElement("div");
      dialog.className = "sns-demo-picker-dialog";
      dialog.setAttribute("data-role", "demo-load-picker-dialog");
      dialog.setAttribute("role", "dialog");
      dialog.setAttribute("aria-modal", "true");
      dialog.addEventListener("click", (ev) => {
        ev.stopPropagation();
      });
      const header = document.createElement("div");
      header.className = "sns-demo-picker-header";
      const tr = createTranslator(void 0, viewModel.timeOptions.locale);
      const phaseLabel = targetPhase === "triage" ? tr("phase.triage") : tr("phase.agenda");
      const titleEl = document.createElement("span");
      titleEl.className = "sns-demo-picker-heading";
      titleEl.textContent = `Load Markdown file into ${phaseLabel}\u2026`;
      const closeBtn = document.createElement("button");
      closeBtn.type = "button";
      closeBtn.className = "sns-demo-picker-close";
      closeBtn.setAttribute("data-action", "demo-picker-close");
      closeBtn.textContent = "\xD7";
      closeBtn.addEventListener("click", () => {
        dismissDemoPicker(true);
      });
      header.appendChild(titleEl);
      header.appendChild(closeBtn);
      const input = document.createElement("input");
      input.type = "text";
      input.className = "sns-demo-picker-input";
      input.setAttribute("data-role", "demo-load-picker-input");
      const placeholder = `Select Markdown file to load into ${phaseLabel}\u2026`;
      input.placeholder = placeholder;
      input.setAttribute("placeholder", placeholder);
      const listEl = document.createElement("div");
      listEl.className = "sns-demo-picker-list";
      listEl.setAttribute("data-role", "demo-load-picker-list");
      const hintEl = document.createElement("div");
      hintEl.className = "sns-demo-picker-hint";
      hintEl.textContent = "\u2191/\u2193 navigate \xB7 Enter load \xB7 Esc cancel";
      const recomputeAndRenderList = () => {
        const trimmed = query.trim();
        if (trimmed.length === 0) {
          filteredItems = allItems;
        } else {
          const scored = [];
          for (const item of allItems) {
            const score = scoreMarkdownFileSearchMatch(item.path, trimmed, item.title);
            if (score !== null && score > 0) {
              scored.push({ item, score });
            }
          }
          scored.sort(
            (a, b) => b.score !== a.score ? b.score - a.score : a.item.tier !== b.item.tier ? a.item.tier - b.item.tier : a.item.baseOrder - b.item.baseOrder
          );
          filteredItems = scored.map((s) => s.item);
        }
        if (selectedIdx >= filteredItems.length) {
          selectedIdx = Math.max(0, filteredItems.length - 1);
        }
        if (selectedIdx < 0) {
          selectedIdx = 0;
        }
        listEl.innerHTML = "";
        if (filteredItems.length === 0) {
          const emptyEl = document.createElement("div");
          emptyEl.className = "sns-demo-picker-empty";
          emptyEl.textContent = "No matching Markdown (.md) files.";
          listEl.appendChild(emptyEl);
          return;
        }
        filteredItems.forEach((item, idx) => {
          const rowBtn = document.createElement("button");
          rowBtn.type = "button";
          rowBtn.className = `sns-demo-picker-item${idx === selectedIdx ? " is-selected" : ""}`;
          rowBtn.setAttribute("data-role", "demo-load-picker-item");
          rowBtn.setAttribute("data-path", item.path);
          const topRow = document.createElement("div");
          topRow.className = "sns-demo-picker-item-top";
          const itemTitle = document.createElement("span");
          itemTitle.className = "sns-demo-picker-item-title";
          itemTitle.textContent = item.title;
          const itemBadge = document.createElement("span");
          itemBadge.className = `sns-demo-picker-badge is-${item.badge}`;
          itemBadge.textContent = item.badge;
          topRow.appendChild(itemTitle);
          topRow.appendChild(itemBadge);
          const pathRow = document.createElement("code");
          pathRow.className = "sns-demo-picker-item-path";
          pathRow.textContent = item.path;
          rowBtn.appendChild(topRow);
          rowBtn.appendChild(pathRow);
          rowBtn.addEventListener("click", (ev) => {
            ev.stopPropagation();
            commitPath(item.path);
          });
          listEl.appendChild(rowBtn);
        });
      };
      input.addEventListener("input", () => {
        query = input.value ?? "";
        selectedIdx = 0;
        recomputeAndRenderList();
      });
      input.addEventListener("keydown", (ev) => {
        if (ev.key === "ArrowDown" || ev.ctrlKey && ev.key === "n") {
          ev.preventDefault();
          ev.stopPropagation();
          if (filteredItems.length > 0) {
            selectedIdx = (selectedIdx + 1) % filteredItems.length;
            recomputeAndRenderList();
          }
          return;
        }
        if (ev.key === "ArrowUp" || ev.ctrlKey && ev.key === "p") {
          ev.preventDefault();
          ev.stopPropagation();
          if (filteredItems.length > 0) {
            selectedIdx = (selectedIdx - 1 + filteredItems.length) % filteredItems.length;
            recomputeAndRenderList();
          }
          return;
        }
        if (ev.key === "Enter") {
          ev.preventDefault();
          ev.stopPropagation();
          const chosen = filteredItems[selectedIdx];
          if (chosen) {
            commitPath(chosen.path);
          }
          return;
        }
        if (ev.key === "Escape") {
          ev.preventDefault();
          ev.stopPropagation();
          dismissDemoPicker(true);
        }
      });
      dialog.appendChild(header);
      dialog.appendChild(input);
      dialog.appendChild(listEl);
      dialog.appendChild(hintEl);
      backdrop.appendChild(dialog);
      document.body.appendChild(backdrop);
      activeDemoPickerEl = backdrop;
      const onDocEscape = (ev) => {
        if (ev.key === "Escape") {
          ev.preventDefault();
          dismissDemoPicker(true);
        }
      };
      activeDemoPickerCleanup = () => {
        document.removeEventListener("keydown", onDocEscape, true);
      };
      document.addEventListener("keydown", onDocEscape, true);
      recomputeAndRenderList();
      input.focus();
    };
    const runLoadScenario = async (id, seq) => {
      if (disposed || seq !== loadSeq) {
        return;
      }
      dismissDemoOverlays();
      const scenario = getDemoScenario(id);
      currentScenarioId = scenario.id;
      simulatedNow = parseLocalIso(scenario.initialClockIso);
      stopLiveClock();
      syncController?.dispose();
      syncController = null;
      await seedBrowserVault(vault, scenario, DEMO_TASKS_FOLDER);
      if (disposed || seq !== loadSeq) {
        return;
      }
      const nextRepo = new ObsidianVaultRepository(vault, DEMO_TASKS_FOLDER);
      const { engine, warnings } = await PersistentEngine.open(nextRepo, {
        nowFn: () => simulatedNow
      });
      if (disposed || seq !== loadSeq) {
        await engine.flush().catch(() => {
        });
        return;
      }
      repo = nextRepo;
      viewModel = new ObsidianViewModel(engine, {
        nowFn: () => simulatedNow,
        initialWarnings: warnings
      });
      const demoRendererOptions = {
        onOpenTask: (taskId) => {
          const ownTask = Object.prototype.hasOwnProperty.call(engine.state.tasks, taskId) ? engine.state.tasks[taskId] : void 0;
          selectedFilePath = ownTask?.externalPath ?? repo.getTaskPath(taskId);
          renderVaultInspector(true);
        },
        onOpenFile: (vaultPath) => {
          const files = vault.getMarkdownFiles();
          const exact = files.find((f) => f.path === vaultPath);
          const bySuffix = exact ?? files.find((f) => f.path.endsWith(`/${vaultPath}`) || f.name === vaultPath);
          selectedFilePath = bySuffix?.path ?? vaultPath;
          renderVaultInspector(true);
        },
        onShowTaskMenu: (_task, pos, actions) => {
          showDemoTaskMenu(pos, actions);
        },
        onExportAgenda: async () => {
          const snapshot = viewModel.getSnapshot();
          const subTitle = snapshot.subAgendaTrail.length > 0 ? snapshot.subAgendaTrail[snapshot.subAgendaTrail.length - 1].title : null;
          const filename = buildAgendaExportFilename(viewModel.getNow(), subTitle, viewModel.timeOptions);
          const count = snapshot.timeline.filter((s) => s.kind === "task").length + snapshot.hiddenDoneCount;
          const writtenPath = await repo.writeMarkdownFile(filename, viewModel.exportAgendaMarkdown());
          selectedFilePath = writtenPath;
          const tr = createTranslator(void 0, viewModel.timeOptions.locale);
          viewModel.setTransientStatus(tr("status.exportedAgenda", { count, path: writtenPath }));
          renderVaultInspector(true);
        },
        onLoadFile: (targetPhase) => {
          showDemoLoadFilePicker(targetPhase, seq);
        }
      };
      if (!renderer) {
        renderer = new StreamAndStonesViewRenderer(
          pluginMount,
          document,
          viewModel,
          demoRendererOptions
        );
      } else {
        renderer.rebindViewModel(viewModel);
        renderer.updateOptions(demoRendererOptions);
      }
      syncController = new VaultSyncController(vault, repo, viewModel, { debounceMs: 80 });
      syncController.start();
      if (scenarioSelect) {
        scenarioSelect.value = scenario.id;
      }
      if (scenarioDesc) {
        scenarioDesc.textContent = scenario.description;
      }
      selectedFilePath = null;
      lastLoadedEditorPath = null;
      lastLoadedEditorContent = "";
      updateClockReadout();
      renderVaultInspector(true);
    };
    const loadScenario = (id) => {
      if (disposed) {
        return Promise.resolve();
      }
      const seq = ++loadSeq;
      const run = scenarioQueue.then(
        () => runLoadScenario(id, seq),
        () => runLoadScenario(id, seq)
      );
      scenarioQueue = run.catch(() => {
      });
      return run;
    };
    if (scenarioSelect) {
      scenarioSelect.innerHTML = "";
      for (const sc of DEMO_SCENARIOS) {
        const opt = document.createElement("option");
        opt.value = sc.id;
        opt.textContent = sc.label;
        scenarioSelect.appendChild(opt);
      }
      listen(scenarioSelect, "change", () => {
        void loadScenario(scenarioSelect.value);
      });
    }
    const advanceMinutes = (delta) => {
      if (disposed || !Number.isFinite(delta)) {
        return;
      }
      stopLiveClock();
      const nextMs = simulatedNow.getTime() + delta * 6e4;
      if (!Number.isFinite(nextMs)) {
        return;
      }
      const nextDate = new Date(nextMs);
      if (Number.isNaN(nextDate.getTime())) {
        return;
      }
      simulatedNow = nextDate;
      updateClockReadout();
      viewModel.tick();
    };
    listen(document.getElementById("clock-minus-5"), "click", () => advanceMinutes(-5));
    listen(document.getElementById("clock-plus-1"), "click", () => advanceMinutes(1));
    listen(document.getElementById("clock-plus-5"), "click", () => advanceMinutes(5));
    listen(document.getElementById("clock-plus-15"), "click", () => advanceMinutes(15));
    listen(document.getElementById("clock-live"), "click", () => {
      if (disposed) {
        return;
      }
      if (liveClockTimer !== null) {
        stopLiveClock();
      } else {
        simulatedNow = /* @__PURE__ */ new Date();
        liveClockTimer = window.setInterval(() => {
          if (disposed) {
            stopLiveClock();
            return;
          }
          simulatedNow = /* @__PURE__ */ new Date();
          updateClockReadout();
          viewModel.tick();
        }, 5e3);
      }
      updateClockReadout();
      viewModel.tick();
    });
    listen(document.getElementById("demo-reset-btn"), "click", () => {
      void loadScenario(currentScenarioId);
    });
    listen(themeBtn, "click", () => {
      if (disposed || !themeBtn) {
        return;
      }
      const next = document.documentElement.dataset.theme === "light" ? "dark" : "light";
      document.documentElement.dataset.theme = next;
      themeBtn.textContent = next === "light" ? "Dark" : "Light";
    });
    listen(vaultToggleBtn, "click", () => {
      if (disposed || !vaultToggleBtn || !vaultPaneEl || !demoGridEl) {
        return;
      }
      const nextHidden = !vaultPaneEl.hidden;
      vaultPaneEl.hidden = nextHidden;
      demoGridEl.classList.toggle("is-solo", nextHidden);
      vaultToggleBtn.classList.toggle("is-active", !nextHidden);
    });
    listen(saveExternalBtn, "click", async () => {
      if (disposed || !selectedFilePath || !fileEditorEl) {
        return;
      }
      const targetPath = selectedFilePath;
      const nextValue = fileEditorEl.value;
      lastLoadedEditorContent = nextValue;
      try {
        await vault.writeExternalFile(targetPath, nextValue);
        if (disposed) {
          return;
        }
        renderVaultInspector(true);
        if (externalStatusEl) {
          externalStatusEl.textContent = `Saved external edit to ${targetPath} \u2014 VaultSync auto-reloaded!`;
        }
      } catch (err) {
        if (!disposed && externalStatusEl) {
          externalStatusEl.textContent = `Could not save ${targetPath}: ${err instanceof Error ? err.message : String(err)}`;
        }
      }
    });
    await loadScenario(currentScenarioId);
    const clockParam = params.get("clock");
    if (clockParam) {
      simulatedNow = parseLocalIso(clockParam);
      updateClockReadout();
      viewModel.tick();
    }
    const selectParam = params.get("selectFile");
    if (selectParam) {
      selectedFilePath = selectParam;
      renderVaultInspector(true);
    }
    const handle = {
      loadScenario,
      setClockIso: (iso) => {
        if (disposed) {
          return;
        }
        stopLiveClock();
        simulatedNow = parseLocalIso(iso);
        updateClockReadout();
        viewModel.tick();
      },
      advanceMinutes,
      setTheme: (theme) => {
        if (disposed) {
          return;
        }
        document.documentElement.dataset.theme = theme === "light" ? "light" : "dark";
      },
      selectFile: (path) => {
        if (disposed) {
          return;
        }
        selectedFilePath = path;
        renderVaultInspector(true);
      },
      setBanner: (text) => {
        if (disposed) {
          return;
        }
        setBanner(text);
      },
      getViewModel: () => viewModel,
      getVault: () => vault,
      dispose: () => {
        if (disposed) {
          return;
        }
        disposed = true;
        loadSeq++;
        stopLiveClock();
        dismissDemoOverlays();
        for (const cleanup of domCleanups.splice(0)) {
          cleanup();
        }
        unsubVault();
        syncController?.dispose();
        syncController = null;
        renderer?.dispose();
        renderer = null;
        if (window.__SNS_DEMO__ === handle) {
          delete window.__SNS_DEMO__;
        }
      }
    };
    window.__SNS_DEMO__ = handle;
    return handle;
  }
  if (typeof window !== "undefined" && typeof document !== "undefined" && typeof document.getElementById === "function" && document.getElementById("sns-plugin-mount") !== null) {
    void bootstrapDemoApp();
  }
})();
