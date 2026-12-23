import {
  AvailabilityType,
  PeriodicityType,
} from '@app/abstract/lib/types/event';

import {
  currentOccurrence,
  deriveScheduleFields,
  isOpenAt,
  listOccurrences,
  mergeWindows,
  nextOccurrence,
  OccurrenceRule,
  opensOn,
  previousOccurrence,
} from './occurrences';

const d = (y: number, m: number, day: number, h = 0, min = 0) =>
  new Date(y, m - 1, day, h, min);

const hm = (hours: number, minutes = 0) => ({ hours, minutes });

const rule = (overrides: Partial<OccurrenceRule>): OccurrenceRule => ({
  availabilityType: AvailabilityType.ScheduledAccess,
  periodicityType: PeriodicityType.Daily,
  timeFrom: hm(9),
  timeTo: hm(17),
  allowAccessBeforeFromTime: false,
  startDate: null,
  endDate: null,
  selectedDate: null,
  weekdays: null,
  interval: 1,
  lengthDays: 0,
  ...overrides,
});

const pairs = (list: Array<{ open: Date; close: Date }>) =>
  list.map(x => [x.open.getTime(), x.close.getTime()]);

describe('deriveScheduleFields', () => {
  it('derives lengthDays 1 for a window that crosses midnight and 0 otherwise', () => {
    const base = {
      availabilityType: AvailabilityType.ScheduledAccess,
      periodicityType: PeriodicityType.Daily,
      selectedDate: null,
    };
    expect(
      deriveScheduleFields({ ...base, timeFrom: hm(22), timeTo: hm(6) })
        .lengthDays,
    ).toBe(1);
    expect(
      deriveScheduleFields({ ...base, timeFrom: hm(9), timeTo: hm(17) })
        .lengthDays,
    ).toBe(0);
    // A legacy start == end row stays a zero-length window that never opens
    expect(
      deriveScheduleFields({ ...base, timeFrom: hm(9), timeTo: hm(9) })
        .lengthDays,
    ).toBe(0);
  });

  it('derives weekdays from selectedDate for WEEKLY, ISO Sunday as 7', () => {
    const sunday = d(2026, 12, 20);
    expect(
      deriveScheduleFields({
        availabilityType: AvailabilityType.ScheduledAccess,
        periodicityType: PeriodicityType.Weekly,
        timeFrom: hm(9),
        timeTo: hm(17),
        selectedDate: sunday,
      }).weekdays,
    ).toEqual([7]);
  });

  it('derives [1..5] for WEEKDAYS and null for the rest', () => {
    const input = {
      availabilityType: AvailabilityType.ScheduledAccess,
      timeFrom: hm(9),
      timeTo: hm(17),
      selectedDate: d(2026, 12, 20),
    };
    expect(
      deriveScheduleFields({
        ...input,
        periodicityType: PeriodicityType.Weekdays,
      }).weekdays,
    ).toEqual([1, 2, 3, 4, 5]);
    expect(
      deriveScheduleFields({ ...input, periodicityType: PeriodicityType.Daily })
        .weekdays,
    ).toBeNull();
  });

  it('keeps fields the backend sent, and lengthDays null for AlwaysAvailable', () => {
    expect(
      deriveScheduleFields({
        availabilityType: AvailabilityType.ScheduledAccess,
        periodicityType: PeriodicityType.Weekly,
        timeFrom: hm(9),
        timeTo: hm(17),
        selectedDate: d(2026, 12, 20),
        weekdays: [1, 4],
        interval: 2,
        lengthDays: 3,
      }),
    ).toEqual({ weekdays: [1, 4], interval: 2, lengthDays: 3 });
    expect(
      deriveScheduleFields({
        availabilityType: AvailabilityType.AlwaysAvailable,
        periodicityType: PeriodicityType.Always,
        timeFrom: null,
        timeTo: null,
        selectedDate: null,
      }).lengthDays,
    ).toBeNull();
  });
});

describe('opensOn', () => {
  it('every 3 days does not drift across Jan 1 (no dayspan dayOfYear)', () => {
    const r = rule({ interval: 3, startDate: d(2026, 12, 29) });
    const days = [];
    for (let i = 0; i < 10; i++) {
      const day = d(2026, 12, 29 + i);
      if (opensOn(r, day)) {
        days.push(day.getTime());
      }
    }
    expect(days).toEqual([
      d(2026, 12, 29).getTime(),
      d(2027, 1, 1).getTime(),
      d(2027, 1, 4).getTime(),
      d(2027, 1, 7).getTime(),
    ]);
  });

  it('every 2 weeks on Sat + Mon uses Monday-start weeks from the startDate week', () => {
    // startDate Wed 2026-12-02: its week is Mon 11-30 .. Sun 12-06
    const r = rule({
      periodicityType: PeriodicityType.Weekly,
      weekdays: [1, 6],
      interval: 2,
      startDate: d(2026, 12, 2),
    });
    const on = (day: Date) => opensOn(r, day);
    expect(on(d(2026, 11, 30))).toBe(false); // before startDate
    expect(on(d(2026, 12, 5))).toBe(true); // Sat, on-week
    expect(on(d(2026, 12, 7))).toBe(false); // Mon, off-week
    expect(on(d(2026, 12, 12))).toBe(false); // Sat, off-week
    expect(on(d(2026, 12, 14))).toBe(true); // Mon, on-week
    expect(on(d(2026, 12, 19))).toBe(true); // Sat, on-week
  });

  it('a Sunday-only weekly rule opens on Sundays (ISO 7, not getDay 0)', () => {
    const r = rule({
      periodicityType: PeriodicityType.Weekly,
      weekdays: [7],
    });
    expect(opensOn(r, d(2026, 12, 20))).toBe(true);
    expect(opensOn(r, d(2026, 12, 21))).toBe(false);
  });

  it('monthly on the 31st clamps in short months and returns to the 31st', () => {
    const r = rule({
      periodicityType: PeriodicityType.Monthly,
      selectedDate: d(2027, 1, 31),
    });
    expect(opensOn(r, d(2027, 2, 28))).toBe(true);
    expect(opensOn(r, d(2027, 3, 31))).toBe(true);
    expect(opensOn(r, d(2027, 3, 28))).toBe(false);
    expect(opensOn(r, d(2027, 4, 30))).toBe(true);
    expect(opensOn(r, d(2027, 5, 31))).toBe(true);
  });

  it('bounds open days by startDate and endDate', () => {
    const r = rule({ startDate: d(2026, 12, 10), endDate: d(2026, 12, 12) });
    expect(opensOn(r, d(2026, 12, 9))).toBe(false);
    expect(opensOn(r, d(2026, 12, 10))).toBe(true);
    expect(opensOn(r, d(2026, 12, 12))).toBe(true);
    expect(opensOn(r, d(2026, 12, 13))).toBe(false);
  });
});

describe('listOccurrences and mergeWindows', () => {
  it('a once window from Dec 1 09:00 to Dec 5 17:00 is one occurrence', () => {
    const r = rule({
      periodicityType: PeriodicityType.Once,
      selectedDate: d(2026, 12, 1),
      lengthDays: 4,
    });
    const occ = listOccurrences(r, d(2026, 11, 1), d(2027, 1, 1));
    expect(pairs(occ)).toEqual([
      [d(2026, 12, 1, 9).getTime(), d(2026, 12, 5, 17).getTime()],
    ]);
  });

  it('an overnight daily window is clipped at the end of endDate', () => {
    const r = rule({
      timeFrom: hm(22),
      timeTo: hm(6),
      lengthDays: 1,
      startDate: d(2026, 12, 10),
      endDate: d(2026, 12, 11),
    });
    const occ = listOccurrences(r, d(2026, 12, 1), d(2027, 1, 1));
    expect(pairs(occ)).toEqual([
      [d(2026, 12, 10, 22).getTime(), d(2026, 12, 11, 6).getTime()],
      [d(2026, 12, 11, 22).getTime(), d(2026, 12, 12, 0).getTime()],
    ]);
  });

  it('daily lengthDays 2 overlaps into one continuous window', () => {
    const r = rule({
      lengthDays: 2,
      startDate: d(2026, 12, 10),
      endDate: d(2026, 12, 12),
    });
    const occ = listOccurrences(r, d(2026, 12, 1), d(2027, 1, 1));
    expect(occ).toHaveLength(3);
    expect(pairs(mergeWindows(occ))).toEqual([
      [d(2026, 12, 10, 9).getTime(), d(2026, 12, 13, 0).getTime()],
    ]);
  });

  it('all day as 00:00 to 00:00 with lengthDays 1: touching windows stay separate', () => {
    const r = rule({
      timeFrom: hm(0),
      timeTo: hm(0),
      lengthDays: 1,
      startDate: d(2026, 12, 10),
      endDate: d(2026, 12, 11),
    });
    expect(
      pairs(mergeWindows(listOccurrences(r, d(2026, 12, 1), d(2027, 1, 1)))),
    ).toEqual([
      [d(2026, 12, 10).getTime(), d(2026, 12, 11).getTime()],
      [d(2026, 12, 11).getTime(), d(2026, 12, 12).getTime()],
    ]);
    expect(isOpenAt(r, d(2026, 12, 11))).toBe(true);
  });

  it('Iteration 4: weekly Mon 07:30 to Wed 08:00', () => {
    const r = rule({
      periodicityType: PeriodicityType.Weekly,
      weekdays: [1],
      timeFrom: hm(7, 30),
      timeTo: hm(8),
      lengthDays: 2,
    });
    const occ = listOccurrences(r, d(2026, 12, 14), d(2026, 12, 28));
    expect(pairs(occ)).toEqual([
      [d(2026, 12, 14, 7, 30).getTime(), d(2026, 12, 16, 8).getTime()],
      [d(2026, 12, 21, 7, 30).getTime(), d(2026, 12, 23, 8).getTime()],
    ]);
    expect(isOpenAt(r, d(2026, 12, 15, 23))).toBe(true);
    expect(isOpenAt(r, d(2026, 12, 16, 8))).toBe(false);
  });

  it('lists an occurrence whole when it only overlaps the range edge', () => {
    const r = rule({
      periodicityType: PeriodicityType.Once,
      selectedDate: d(2026, 12, 1),
      lengthDays: 4,
    });
    expect(pairs(listOccurrences(r, d(2026, 12, 3), d(2026, 12, 4)))).toEqual([
      [d(2026, 12, 1, 9).getTime(), d(2026, 12, 5, 17).getTime()],
    ]);
  });

  it('a legacy start == end window has no occurrence and never opens', () => {
    const r = rule({ timeFrom: hm(9), timeTo: hm(9), lengthDays: 0 });
    expect(listOccurrences(r, d(2026, 12, 10), d(2026, 12, 11))).toEqual([]);
    expect(isOpenAt(r, d(2026, 12, 10, 9))).toBe(false);
  });
});

describe('access before the start time', () => {
  const r = rule({
    allowAccessBeforeFromTime: true,
    timeFrom: hm(9),
    timeTo: hm(17),
    startDate: d(2026, 12, 10),
  });

  it('keeps the scheduled open as identity and opens the window at 00:00', () => {
    const occ = listOccurrences(r, d(2026, 12, 10), d(2026, 12, 11));
    expect(occ[0].open).toEqual(d(2026, 12, 10, 9));
    expect(occ[0].accessFrom).toEqual(d(2026, 12, 10));
    expect(isOpenAt(r, d(2026, 12, 10, 7))).toBe(true);
    expect(isOpenAt(r, d(2026, 12, 10, 18))).toBe(false);
  });
});

describe('AlwaysAvailable', () => {
  it('opens at startDate + timeFrom and closes at the end of endDate', () => {
    const r = rule({
      availabilityType: AvailabilityType.AlwaysAvailable,
      periodicityType: PeriodicityType.Always,
      timeFrom: hm(14),
      timeTo: hm(9),
      startDate: d(2026, 12, 10),
      endDate: d(2026, 12, 12),
      lengthDays: null,
    });
    expect(isOpenAt(r, d(2026, 12, 10, 13, 59))).toBe(false);
    expect(isOpenAt(r, d(2026, 12, 10, 14))).toBe(true);
    expect(isOpenAt(r, d(2026, 12, 12, 23, 59))).toBe(true);
    expect(isOpenAt(r, d(2026, 12, 13))).toBe(false);
  });

  it('with early access opens at the start of startDate, before timeFrom', () => {
    const r = rule({
      availabilityType: AvailabilityType.AlwaysAvailable,
      periodicityType: PeriodicityType.Always,
      startDate: d(2026, 12, 1),
      lengthDays: null,
    });
    const early = { ...r, allowAccessBeforeFromTime: true };

    expect(isOpenAt(early, d(2026, 11, 30, 23, 59))).toBe(false);
    expect(isOpenAt(early, d(2026, 12, 1))).toBe(true);
    expect(isOpenAt(early, d(2026, 12, 1, 8))).toBe(true);
    expect(isOpenAt(r, d(2026, 12, 1, 8))).toBe(false);
    expect(isOpenAt(r, d(2026, 12, 1, 9))).toBe(true);
  });

  it('with no dates is always open', () => {
    const r = rule({
      availabilityType: AvailabilityType.AlwaysAvailable,
      periodicityType: PeriodicityType.Always,
      timeFrom: null,
      timeTo: null,
      lengthDays: null,
    });
    expect(isOpenAt(r, d(2026, 12, 20, 3))).toBe(true);
  });
});

describe('currentOccurrence, nextOccurrence, previousOccurrence', () => {
  const r = rule({
    lengthDays: 2,
    startDate: d(2026, 12, 10),
    endDate: d(2026, 12, 20),
  });

  it('picks the oldest live occurrence where occurrences overlap', () => {
    expect(currentOccurrence(r, d(2026, 12, 12, 10))?.open).toEqual(
      d(2026, 12, 10, 9),
    );
  });

  it('finds the next and previous opens', () => {
    expect(nextOccurrence(r, d(2026, 12, 12, 10))?.open).toEqual(
      d(2026, 12, 13, 9),
    );
    expect(previousOccurrence(r, d(2026, 12, 12, 10))?.open).toEqual(
      d(2026, 12, 12, 9),
    );
    expect(nextOccurrence(r, d(2026, 12, 20, 10))).toBeNull();
  });
});

describe('a once event far in the future', () => {
  it('finds the next open of a once event more than 400 days away', () => {
    const r = rule({
      periodicityType: PeriodicityType.Once,
      selectedDate: d(2028, 4, 14),
    });
    expect(nextOccurrence(r, d(2026, 12, 1, 8))?.open).toEqual(
      d(2028, 4, 14, 9),
    );
    expect(nextOccurrence(r, d(2028, 4, 14, 9))).toBeNull();
    expect(nextOccurrence(r, d(2028, 4, 20))).toBeNull();
  });
});

describe('daylight saving (wall-clock instants; run with TZ=America/New_York)', () => {
  it('keeps wall-clock open and close across spring-forward and fall-back', () => {
    const spring = rule({
      timeFrom: hm(1),
      timeTo: hm(3, 30),
      startDate: d(2026, 3, 8),
      endDate: d(2026, 3, 8),
    });
    const [s] = listOccurrences(spring, d(2026, 3, 8), d(2026, 3, 9));
    expect([
      s.open.getHours(),
      s.close.getHours(),
      s.close.getMinutes(),
    ]).toEqual([1, 3, 30]);

    const fall = rule({
      timeFrom: hm(0, 30),
      timeTo: hm(2, 30),
      startDate: d(2026, 11, 1),
      endDate: d(2026, 11, 1),
    });
    const [f] = listOccurrences(fall, d(2026, 11, 1), d(2026, 11, 2));
    expect([
      f.open.getHours(),
      f.close.getHours(),
      f.close.getMinutes(),
    ]).toEqual([0, 2, 30]);
  });

  it('a timeFrom inside the skipped hour opens no later than 03:30', () => {
    const r = rule({
      timeFrom: hm(2, 30),
      timeTo: hm(5),
      startDate: d(2026, 3, 8),
      endDate: d(2026, 3, 8),
    });
    const [o] = listOccurrences(r, d(2026, 3, 8), d(2026, 3, 9));
    expect(o.open.getHours() * 60 + o.open.getMinutes()).toBeLessThanOrEqual(
      3 * 60 + 30,
    );
    expect(isOpenAt(r, d(2026, 3, 8, 4))).toBe(true);
  });
});
