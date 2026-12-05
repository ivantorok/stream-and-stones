import { describe, expect, it } from 'vitest';
import {
  CoreStateMachine,
  createTranslator,
  DE_MESSAGES,
  DEFAULT_LOCALE,
  DEFAULT_TIME_ZONE,
  EN_MESSAGES,
  exportAgendaMarkdown,
  floorToMinute,
  formatHHMM,
  formatHHMMSS,
  formatLocalIsoDate,
  formatLocalIsoDateTime,
  formatMessage,
  formatTimeline,
  generateTaskId,
  getDateParts,
  getMessageCatalog,
  HU_MESSAGES,
  isValidTimeZone,
  LOCALE_LABELS,
  parseDueInput,
  parseTimestampInTimeZone,
  resolveContextualQuickAdd,
  SUPPORTED_LOCALES,
  t,
  type MessageKey,
  type TaskSlot,
} from '../../src/core/index.js';

describe('i18n and timezone preparation seams', () => {
  it('defaults to English locale and formats message parameters cleanly', () => {
    expect(DEFAULT_LOCALE).toBe('en');
    expect(t('app.name')).toBe('Stream & Stones');
    expect(t('timeline.stoneTag')).toBe('[STONE]');
    expect(t('status.addedAgenda', { title: 'Write spec' })).toBe('Added "Write spec" to Agenda.');
    expect(formatMessage('Hello {name} ({missing})', { name: 'World' })).toBe(
      'Hello World ({missing})',
    );
  });

  it('supports catalog override injection via createTranslator without modifying core logic', () => {
    const customT = createTranslator({
      'timeline.stoneTag': '[FIXED]',
      'quickAdd.agenda.label': 'Custom Add',
    });

    expect(customT('timeline.stoneTag')).toBe('[FIXED]');
    expect(customT('app.name')).toBe(EN_MESSAGES['app.name']);

    const slot: TaskSlot = {
      kind: 'task',
      task: {
        id: 't1',
        title: 'Standup',
        status: 'todo',
        anchored: true,
        due: '2026-11-22T18:00:00',
        duration: 30,
        links: [],
      },
      start: new Date(2026, 10, 22, 18, 0, 0, 0),
      end: new Date(2026, 10, 22, 18, 30, 0, 0),
      durationMinutes: 30,
      anchored: true,
    };

    expect(formatTimeline([slot], { translate: customT })).toBe(
      '18:00 - 18:30 [TASK] [FIXED] Standup (30m)',
    );

    const qa = resolveContextualQuickAdd(
      { phase: 'agenda', laterOpen: false, timeline: [], selectedIndex: 0 },
      customT,
    );
    expect(qa.promptLabel).toBe('Custom Add');
  });

  it('provides complete Hungarian (hu) and German (de) catalogs with matching placeholders', () => {
    expect(SUPPORTED_LOCALES).toEqual(['en', 'hu', 'de']);
    expect(LOCALE_LABELS).toEqual({
      en: 'English',
      hu: 'Magyar',
      de: 'Deutsch',
    });

    const extractPlaceholders = (text: string): string[] =>
      [...text.matchAll(/\{([a-zA-Z0-9_]+)\}/g)].map((m) => m[1]!).sort();

    const keys = Object.keys(EN_MESSAGES) as MessageKey[];
    for (const catalog of [HU_MESSAGES, DE_MESSAGES]) {
      expect(Object.keys(catalog).sort()).toEqual([...keys].sort());
      for (const key of keys) {
        expect(catalog[key].trim().length, `Empty translation for ${key}`).toBeGreaterThan(0);
        expect(extractPlaceholders(catalog[key]), `Placeholder mismatch for ${key}`).toEqual(
          extractPlaceholders(EN_MESSAGES[key]),
        );
      }
    }

    expect(getMessageCatalog('hu')).toBe(HU_MESSAGES);
    expect(getMessageCatalog('hu-HU')).toBe(HU_MESSAGES);
    expect(getMessageCatalog('de_DE')).toBe(DE_MESSAGES);
    expect(getMessageCatalog('fr')).toBe(EN_MESSAGES);

    const huT = createTranslator(undefined, 'hu');
    expect(huT('phase.agenda')).toBe('Napirend');
    expect(huT('status.addedAgenda', { title: 'Spec' })).toBe('"Spec" hozzáadva a Napirendhez.');

    const deT = createTranslator(undefined, 'de');
    expect(deT('phase.dump')).toBe('Gedankensammlung');
    expect(deT('status.addedAgenda', { title: 'Spec' })).toBe('"Spec" zur Agenda hinzugefügt.');

    const overrideHuT = createTranslator({ 'phase.agenda': 'Napi terv' }, 'hu');
    expect(overrideHuT('phase.agenda')).toBe('Napi terv');
    expect(overrideHuT('phase.later')).toBe(HU_MESSAGES['phase.later']);

    // Prototype-key locales and placeholders never leak Object.prototype properties (151)
    for (const pk of ['constructor', 'toString', 'valueOf', 'hasOwnProperty', '__proto__']) {
      expect(getMessageCatalog(pk)).toBe(EN_MESSAGES);
      expect(formatMessage(`Hello {${pk}}`, {})).toBe(`Hello {${pk}}`);
    }
  });

  it('centralizes local date/time formatting behind TimeFormatOptions', () => {
    expect(DEFAULT_TIME_ZONE).toBe('local');
    const date = new Date(2026, 10, 22, 9, 7, 45, 500);
    const opts = { timeZone: DEFAULT_TIME_ZONE, locale: DEFAULT_LOCALE };

    expect(getDateParts(date, opts)).toEqual({
      year: 2026,
      month: 11,
      day: 22,
      hours: 9,
      minutes: 7,
    });
    expect(floorToMinute(date, opts).getSeconds()).toBe(0);
    expect(formatHHMM(date, opts)).toBe('09:07');
    expect(formatHHMMSS(date, opts)).toBe('09:07:45');
    expect(formatLocalIsoDate(date, opts)).toBe('2026-11-22');
    expect(formatLocalIsoDateTime(date, opts)).toBe('2026-11-22T09:07:00');
    expect(parseDueInput('18:30', date, opts)).toBe('2026-11-22T18:30:00');
    expect(generateTaskId('Morning Review', date, 'abcd', opts)).toBe(
      '2026-11-22-0907-abcd-morning-review',
    );
  });
});

describe('IANA timezone support', () => {
  // Use a fixed UTC instant: 2026-11-22T14:30:00Z
  const utcInstant = new Date('2026-11-22T14:30:00Z');

  it('resolves getDateParts in America/New_York (UTC-5 in November)', () => {
    const parts = getDateParts(utcInstant, { timeZone: 'America/New_York' });
    // 14:30 UTC = 09:30 EST
    expect(parts).toEqual({
      year: 2026,
      month: 11,
      day: 22,
      hours: 9,
      minutes: 30,
    });
  });

  it('resolves getDateParts in Asia/Tokyo (UTC+9, no DST)', () => {
    const parts = getDateParts(utcInstant, { timeZone: 'Asia/Tokyo' });
    // 14:30 UTC = 23:30 JST
    expect(parts).toEqual({
      year: 2026,
      month: 11,
      day: 22,
      hours: 23,
      minutes: 30,
    });
  });

  it('handles date boundary crossover in Pacific/Auckland (UTC+13 in November NZDT)', () => {
    const parts = getDateParts(utcInstant, { timeZone: 'Pacific/Auckland' });
    // 14:30 UTC on Nov 22 = 03:30 NZDT on Nov 23
    expect(parts).toEqual({
      year: 2026,
      month: 11,
      day: 23,
      hours: 3,
      minutes: 30,
    });
  });

  it('formats HH:MM and ISO date in a specific timezone', () => {
    const opts = { timeZone: 'America/Los_Angeles' as const };
    // 14:30 UTC = 06:30 PST
    expect(formatHHMM(utcInstant, opts)).toBe('06:30');
    expect(formatHHMMSS(new Date('2026-11-22T14:30:47Z'), opts)).toBe('06:30:47');
    expect(formatLocalIsoDate(utcInstant, opts)).toBe('2026-11-22');
    expect(formatLocalIsoDateTime(utcInstant, opts)).toBe('2026-11-22T06:30:00');
  });

  it('generates task ID in target timezone', () => {
    const opts = { timeZone: 'America/New_York' as const };
    const id = generateTaskId('Deploy hotfix', utcInstant, 'abcd', opts);
    // 14:30 UTC = 09:30 EST → "0930" in the ID
    expect(id).toBe('2026-11-22-0930-abcd-deploy-hotfix');
  });

  it('parseDueInput resolves HH:MM onto the IANA-aware calendar day', () => {
    // In Auckland, utcInstant (Nov 22 14:30 UTC) is Nov 23 03:30 NZDT
    const opts = { timeZone: 'Pacific/Auckland' as const };
    const due = parseDueInput('10:00', utcInstant, opts);
    // The reference date in Auckland is 2026-11-23, so result should be 2026-11-23T10:00:00
    expect(due).toBe('2026-11-23T10:00:00');
  });

  it('floorToMinute zeroes seconds/ms for IANA timezone', () => {
    const dateWithSeconds = new Date('2026-11-22T14:30:45.123Z');
    const floored = floorToMinute(dateWithSeconds, { timeZone: 'Europe/Berlin' });
    // Should zero out seconds and ms, keeping the same minute
    expect(floored.getTime()).toBe(new Date('2026-11-22T14:30:00.000Z').getTime());
  });

  it('handles midnight (hour 0) correctly in UTC', () => {
    const midnight = new Date('2026-11-23T00:05:09Z');
    const parts = getDateParts(midnight, { timeZone: 'UTC' });
    expect(parts.hours).toBe(0);
    expect(parts.minutes).toBe(5);
    expect(parts.day).toBe(23);
    expect(formatHHMMSS(midnight, { timeZone: 'UTC' })).toBe('00:05:09');
  });

  it('formatTimeline renders times in the specified IANA timezone', () => {
    const slots: TaskSlot[] = [
      {
        kind: 'task',
        task: {
          id: 'tz-test',
          title: 'Cross-timezone call',
          status: 'todo',
          anchored: false,
          duration: 30,
          links: [],
        },
        start: new Date('2026-11-22T14:00:00Z'),
        end: new Date('2026-11-22T14:30:00Z'),
        durationMinutes: 30,
        anchored: false,
      },
    ];
    // In America/New_York (EST, UTC-5): 14:00–14:30 UTC → 09:00–09:30
    expect(formatTimeline(slots, { timeZone: 'America/New_York' })).toBe(
      '09:00 - 09:30 [TASK] Cross-timezone call (30m)',
    );
    // In Asia/Tokyo (JST, UTC+9): 14:00–14:30 UTC → 23:00–23:30
    expect(formatTimeline(slots, { timeZone: 'Asia/Tokyo' })).toBe(
      '23:00 - 23:30 [TASK] Cross-timezone call (30m)',
    );
  });

  it('validates IANA timezone strings cleanly', () => {
    expect(isValidTimeZone('local')).toBe(true);
    expect(isValidTimeZone('America/New_York')).toBe(true);
    expect(isValidTimeZone('Asia/Tokyo')).toBe(true);
    expect(isValidTimeZone('  Europe/Budapest  ')).toBe(true);
    expect(isValidTimeZone('')).toBe(false);
    expect(isValidTimeZone('   ')).toBe(false);
    expect(isValidTimeZone('Mars/Olympus_Mons')).toBe(false);
  });

  it('parses naive ISO timestamps in the configured IANA timezone and rejects impossible calendar dates', () => {
    // 2026-11-22T09:00:00 in America/New_York (EST, UTC-5) === 2026-11-22T14:00:00Z
    expect(
      parseTimestampInTimeZone('2026-11-22T09:00:00', { timeZone: 'America/New_York' }),
    ).toBe(Date.parse('2026-11-22T14:00:00Z'));

    // 2026-11-22T23:00:00 in Asia/Tokyo (JST, UTC+9) === 2026-11-22T14:00:00Z
    expect(
      parseTimestampInTimeZone('2026-11-22T23:00:00', { timeZone: 'Asia/Tokyo' }),
    ).toBe(Date.parse('2026-11-22T14:00:00Z'));

    // Explicit offset ignores options.timeZone
    expect(
      parseTimestampInTimeZone('2026-11-22T14:00:00Z', { timeZone: 'America/New_York' }),
    ).toBe(Date.parse('2026-11-22T14:00:00Z'));

    // Invalid calendar date (Feb 30) returns NaN in both IANA and local zones
    expect(
      Number.isNaN(parseTimestampInTimeZone('2026-02-30T10:00:00', { timeZone: 'Asia/Tokyo' })),
    ).toBe(true);
    expect(
      Number.isNaN(parseTimestampInTimeZone('2026-02-30T10:00:00', { timeZone: 'local' })),
    ).toBe(true);

    // Fractional seconds with >3 digits still resolve in configured IANA timezone (not host local)
    expect(
      parseTimestampInTimeZone('2026-11-22T09:00:00.123456', { timeZone: 'America/New_York' }),
    ).toBe(Date.parse('2026-11-22T14:00:00.123Z'));

    // floorToMinute floors UTC epoch ms directly without jumping 1h back across DST fall-back
    const dstInstant = new Date('2026-10-25T01:30:45.678Z');
    expect(floorToMinute(dstInstant, { timeZone: 'local' }).getTime()).toBe(
      Date.parse('2026-10-25T01:30:00.000Z'),
    );
  });

  describe('Flexible parseDueInput time-of-day formats', () => {
    const ref = new Date(2026, 10, 22, 9, 0, 0); // 2026-11-22
    const refDateIso = '2026-11-22';

    it('parses compact 4-digit and 3-digit military time without colons', () => {
      expect(parseDueInput('1700', ref)).toBe(`${refDateIso}T17:00:00`);
      expect(parseDueInput('0930', ref)).toBe(`${refDateIso}T09:30:00`);
      expect(parseDueInput('0000', ref)).toBe(`${refDateIso}T00:00:00`);
      expect(parseDueInput('2359', ref)).toBe(`${refDateIso}T23:59:00`);
      expect(parseDueInput('930', ref)).toBe(`${refDateIso}T09:30:00`);
      expect(parseDueInput('800', ref)).toBe(`${refDateIso}T08:00:00`);
      expect(parseDueInput('115', ref)).toBe(`${refDateIso}T01:15:00`);
      expect(parseDueInput('005', ref)).toBe(`${refDateIso}T00:05:00`);
    });

    it('parses European dot and comma delimiters', () => {
      expect(parseDueInput('17.00', ref)).toBe(`${refDateIso}T17:00:00`);
      expect(parseDueInput('9.05', ref)).toBe(`${refDateIso}T09:05:00`);
      expect(parseDueInput('9.30', ref)).toBe(`${refDateIso}T09:30:00`);
      expect(parseDueInput('17,00', ref)).toBe(`${refDateIso}T17:00:00`);
      expect(parseDueInput('9,05', ref)).toBe(`${refDateIso}T09:05:00`);
      expect(parseDueInput('9,30', ref)).toBe(`${refDateIso}T09:30:00`);
    });

    it('parses hour markers with h / H', () => {
      expect(parseDueInput('17h00', ref)).toBe(`${refDateIso}T17:00:00`);
      expect(parseDueInput('9h05', ref)).toBe(`${refDateIso}T09:05:00`);
      expect(parseDueInput('17H30', ref)).toBe(`${refDateIso}T17:30:00`);
      expect(parseDueInput('17h', ref)).toBe(`${refDateIso}T17:00:00`);
      expect(parseDueInput('9h', ref)).toBe(`${refDateIso}T09:00:00`);
      expect(parseDueInput('0h', ref)).toBe(`${refDateIso}T00:00:00`);
      expect(parseDueInput('23H', ref)).toBe(`${refDateIso}T23:00:00`);
    });

    it('parses 12-hour clock AM / PM notation', () => {
      expect(parseDueInput('5pm', ref)).toBe(`${refDateIso}T17:00:00`);
      expect(parseDueInput('5 PM', ref)).toBe(`${refDateIso}T17:00:00`);
      expect(parseDueInput('5:30pm', ref)).toBe(`${refDateIso}T17:30:00`);
      expect(parseDueInput('5.30pm', ref)).toBe(`${refDateIso}T17:30:00`);
      expect(parseDueInput('5,30 pm', ref)).toBe(`${refDateIso}T17:30:00`);
      expect(parseDueInput('9am', ref)).toBe(`${refDateIso}T09:00:00`);
      expect(parseDueInput('12am', ref)).toBe(`${refDateIso}T00:00:00`);
      expect(parseDueInput('12pm', ref)).toBe(`${refDateIso}T12:00:00`);
      expect(parseDueInput('12:30am', ref)).toBe(`${refDateIso}T00:30:00`);
      expect(parseDueInput('12:30pm', ref)).toBe(`${refDateIso}T12:30:00`);
    });

    it('handles leading and trailing whitespace cleanly', () => {
      expect(parseDueInput('   1700   ', ref)).toBe(`${refDateIso}T17:00:00`);
      expect(parseDueInput('   5:30 pm   ', ref)).toBe(`${refDateIso}T17:30:00`);
    });

    it('rejects out-of-range hours and minutes with error.invalidTime', () => {
      expect(() => parseDueInput('2400', ref)).toThrow(/invalid time/i);
      expect(() => parseDueInput('2500', ref)).toThrow(/invalid time/i);
      expect(() => parseDueInput('1760', ref)).toThrow(/invalid time/i);
      expect(() => parseDueInput('24:00', ref)).toThrow(/invalid time/i);
      expect(() => parseDueInput('25:00', ref)).toThrow(/invalid time/i);
      expect(() => parseDueInput('9:60', ref)).toThrow(/invalid time/i);
      expect(() => parseDueInput('17.60', ref)).toThrow(/invalid time/i);
      expect(() => parseDueInput('17,60', ref)).toThrow(/invalid time/i);
      expect(() => parseDueInput('24h', ref)).toThrow(/invalid time/i);
      expect(() => parseDueInput('0pm', ref)).toThrow(/invalid time/i);
      expect(() => parseDueInput('13pm', ref)).toThrow(/invalid time/i);
      expect(() => parseDueInput('5:60pm', ref)).toThrow(/invalid time/i);
    });

    it('rejects bare 1-2 digits, date-only strings, empty inputs, and gibberish with error.invalidDue', () => {
      expect(() => parseDueInput('9', ref)).toThrow(/invalid due/i);
      expect(() => parseDueInput('12', ref)).toThrow(/invalid due/i);
      expect(() => parseDueInput('2026-11-22', ref)).toThrow(/invalid due/i);
      expect(() => parseDueInput('nonsense', ref)).toThrow(/invalid due/i);
      expect(() => parseDueInput('', ref)).toThrow(/empty/i);
      expect(() => parseDueInput('   ', ref)).toThrow(/empty/i);
    });

    it('respects configured IANA timezone for calendar day resolution', () => {
      // In Auckland, utcInstant (Nov 22 14:30 UTC) is Nov 23 03:30 NZDT
      const utcInstant = new Date('2026-11-22T14:30:00Z');
      const opts = { timeZone: 'Pacific/Auckland' as const };
      expect(parseDueInput('1700', utcInstant, opts)).toBe('2026-11-23T17:00:00');
      expect(parseDueInput('930', utcInstant, opts)).toBe('2026-11-23T09:30:00');
      expect(parseDueInput('5pm', utcInstant, opts)).toBe('2026-11-23T17:00:00');
    });

    it('localizes parseDueInput errors and CoreStateMachine timeOptions/exports via locale', () => {
      expect(() => parseDueInput('', ref, { locale: 'hu' })).toThrow(HU_MESSAGES['error.emptyDue']);
      expect(() => parseDueInput('25:00', ref, { locale: 'de' })).toThrow('Ungültige Zeit');
      expect(() => parseDueInput('nonsense', ref, { locale: 'hu' })).toThrow(
        'Érvénytelen határidő',
      );

      const machine = new CoreStateMachine({ locale: 'hu', timeZone: 'UTC' });
      expect(machine.locale).toBe('hu');
      expect(machine.timeOptions).toEqual({ timeZone: 'UTC', locale: 'hu' });

      const task = machine.appendThought('Teszt feladat', new Date('2026-11-22T09:00:00Z'));
      machine.triageNext('now');
      machine.setAnchored(task.id, true, '2026-11-22T10:00:00');

      const huExport = machine.exportAgendaMarkdown(new Date('2026-11-22T09:00:00Z'));
      expect(huExport).toContain(HU_MESSAGES['phase.agenda']);
      expect(huExport).toContain(HU_MESSAGES['timeline.stoneTag']);

      machine.setLocale('de');
      expect(machine.locale).toBe('de');
      expect(machine.timeOptions.locale).toBe('de');
      const deExport = machine.exportAgendaMarkdown(new Date('2026-11-22T09:00:00Z'));
      expect(deExport).toContain(DE_MESSAGES['phase.agenda']);
      expect(deExport).toContain(DE_MESSAGES['timeline.stoneTag']);

      // Direct formatTimeline & exportAgendaMarkdown respect timeOptions.locale without an explicit translate fn
      const slots = machine.getTimeline(new Date('2026-11-22T09:00:00Z'));
      const huFormatted = formatTimeline(slots, { timeZone: 'UTC', locale: 'hu' });
      expect(huFormatted).toContain(HU_MESSAGES['timeline.ghostTag']);
      expect(huFormatted).toContain(HU_MESSAGES['timeline.taskTag']);
      expect(huFormatted).toContain(HU_MESSAGES['timeline.stoneTag']);

      const deDirectExport = exportAgendaMarkdown({
        slots,
        exportedAt: new Date('2026-11-22T09:00:00Z'),
        timeOptions: { timeZone: 'UTC', locale: 'de' },
      });
      expect(deDirectExport).toContain(DE_MESSAGES['phase.agenda']);
      expect(deDirectExport).toContain(DE_MESSAGES['timeline.stoneTag']);
    });
  });
});
