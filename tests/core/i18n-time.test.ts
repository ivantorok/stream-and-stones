import { describe, expect, it } from 'vitest';
import {
  createTranslator,
  DEFAULT_LOCALE,
  DEFAULT_TIME_ZONE,
  EN_MESSAGES,
  floorToMinute,
  formatHHMM,
  formatLocalIsoDate,
  formatLocalIsoDateTime,
  formatMessage,
  formatTimeline,
  generateTaskId,
  getDateParts,
  parseDueInput,
  resolveContextualQuickAdd,
  t,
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
    expect(formatLocalIsoDate(date, opts)).toBe('2026-11-22');
    expect(formatLocalIsoDateTime(date, opts)).toBe('2026-11-22T09:07:00');
    expect(parseDueInput('18:30', date, opts)).toBe('2026-11-22T18:30:00');
    expect(generateTaskId('Morning Review', date, 'abcd', opts)).toBe(
      '2026-11-22-0907-abcd-morning-review',
    );
  });
});
