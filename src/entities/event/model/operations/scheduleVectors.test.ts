import fs from 'fs';
import path from 'path';

import { ScheduleEventDto } from '@app/shared/api/services/IEventsService';

import {
  isOpenAt,
  listOccurrences,
  mergeWindows,
  toOccurrenceRule,
} from './occurrences';
import { ScheduledDateCalculator } from './ScheduledDateCalculator';
import { mapEventFromDto } from '../mappers';

/**
 * Shared schedule vectors, emitted by the backend's occurrence expander and
 * checked in to the backend, the app and the web app. Every case goes through
 * the device's own mapper, so the mapper is under test too.
 *
 * The DST cases depend on the device zone: run them with
 *   TZ=America/New_York yarn jest scheduleVectors
 * In any other zone they are skipped, and everything else still runs.
 */
const VECTORS_PATH = path.join(
  __dirname,
  '__fixtures__',
  'schedule-vectors.json',
);

type VectorCase = {
  name: string;
  tags?: string[];
  event: {
    availabilityType: string;
    selectedDate?: string | null;
    availability: Record<string, unknown>;
  };
  range: { from: string; to: string };
  occurrences: Array<[string, string]>;
  windows: Array<[string | null, string | null]>;
  probes: Array<{ at: string; open: boolean }>;
};

type VectorFile = {
  version: number;
  timeZoneForProbes: string;
  cases: VectorCase[];
};

const parseLocal = (value: string): Date => {
  const [date, time = '00:00'] = value.split('T');
  const [y, m, d] = date.split('-').map(Number);
  const [h, min] = time.split(':').map(Number);
  return new Date(y, m - 1, d, h, min);
};

const pad = (n: number) => String(n).padStart(2, '0');

const UNBOUNDED_MS = 8.64e15;

const formatBound = (value: Date): string | null =>
  Math.abs(value.getTime()) >= UNBOUNDED_MS ? null : formatLocal(value);

const formatLocal = (value: Date): string =>
  `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}T${pad(value.getHours())}:${pad(value.getMinutes())}`;

const toDto = (vector: VectorCase): ScheduleEventDto => {
  const { availabilityType, selectedDate, availability } = vector.event;
  return {
    id: `vector:${vector.name}`,
    entityId: 'vector-entity',
    availabilityType,
    availability: availability as unknown as ScheduleEventDto['availability'],
    notificationSettings: null,
    selectedDate: selectedDate ?? null,
    timers: { timer: null, idleTimer: null },
  };
};

const deviceZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

const vectors: VectorFile | null = fs.existsSync(VECTORS_PATH)
  ? (JSON.parse(fs.readFileSync(VECTORS_PATH, 'utf8')) as VectorFile)
  : null;

describe('shared schedule vectors', () => {
  if (!vectors) {
    it.skip('schedule-vectors.json is not checked in yet', () => {});
    return;
  }

  const zoneMatches = deviceZone === vectors.timeZoneForProbes;

  for (const vector of vectors.cases) {
    const isZoneDependent = (vector.tags ?? []).some(tag => /^dst/i.test(tag));
    const run = isZoneDependent && !zoneMatches ? it.skip : it;

    run(vector.name, () => {
      const rule = toOccurrenceRule(mapEventFromDto(toDto(vector)));
      const from = parseLocal(vector.range.from);
      const to = parseLocal(vector.range.to);

      const occurrences = listOccurrences(rule, from, to);

      // A timeFrom inside the skipped hour is listed as its naive instant; the
      // device resolves it forward on its own clock, so that case is checked
      // on its probes only ("opens no later than 03:30").
      const isSkippedHour = (vector.tags ?? []).some(tag =>
        /dst-gap/i.test(tag),
      );

      // An AlwaysAvailable event has no occurrence identity (occurrences [])
      // and one window whose ends are null where unbounded.
      const isAlways = vector.event.availabilityType === 'AlwaysAvailable';

      if (!isSkippedHour) {
        expect(
          isAlways
            ? []
            : occurrences.map(x => [formatLocal(x.open), formatLocal(x.close)]),
        ).toEqual(vector.occurrences);

        expect(
          mergeWindows(occurrences).map(x => [
            formatBound(x.open),
            formatBound(x.close),
          ]),
        ).toEqual(vector.windows);
      }

      for (const probe of vector.probes) {
        expect({
          at: probe.at,
          open: isOpenAt(rule, parseLocal(probe.at)),
        }).toEqual(probe);
      }
    });
  }
});

describe('mapEventFromDto and the new schedule fields', () => {
  const base: ScheduleEventDto = {
    id: 'e1',
    entityId: 'a1',
    availabilityType: 'ScheduledAccess',
    availability: {
      oneTimeCompletion: false,
      periodicityType: 'WEEKLY',
      timeFrom: { hours: 9, minutes: 0 },
      timeTo: { hours: 17, minutes: 0 },
      allowAccessBeforeFromTime: false,
      startDate: '2026-12-01',
      endDate: null,
    },
    notificationSettings: null,
    selectedDate: '2026-12-20',
    timers: { timer: null, idleTimer: null },
  };

  it('copies weekdays, interval and lengthDays when the backend sends them', () => {
    const event = mapEventFromDto({
      ...base,
      availability: {
        ...base.availability,
        weekdays: [1, 7],
        interval: 2,
        lengthDays: 3,
      },
    });
    expect(event.availability.weekdays).toEqual([1, 7]);
    expect(event.availability.interval).toBe(2);
    expect(event.availability.lengthDays).toBe(3);
  });

  it('opens a WEEKLY event on its weekdays, not on the weekday of selectedDate', () => {
    const event = mapEventFromDto({
      ...base,
      availability: {
        ...base.availability,
        startDate: '2026-11-30', // Monday
        weekdays: [1],
      },
      selectedDate: '2026-12-03', // Thursday
    });

    const opens = listOccurrences(
      toOccurrenceRule(event),
      new Date(2026, 10, 30),
      new Date(2026, 11, 21),
    ).map(x => formatLocal(x.open));
    expect(opens).toEqual([
      '2026-11-30T09:00',
      '2026-12-07T09:00',
      '2026-12-14T09:00',
    ]);

    const thursdayNoon = new Date(2026, 11, 3, 12);
    const calculator = new ScheduledDateCalculator();
    //@ts-ignore
    calculator.getNow = () => thursdayNoon;
    expect(calculator.calculate(event, false)).toEqual(
      new Date(2026, 10, 30, 9),
    );
  });

  it('leaves them undefined on an older backend, and the rule derives them', () => {
    const event = mapEventFromDto(base);
    expect(event.availability.weekdays).toBeUndefined();
    const rule = toOccurrenceRule(event);
    expect(rule.weekdays).toEqual([7]); // 2026-12-20 is a Sunday: ISO 7
    expect(rule.interval).toBe(1);
    expect(rule.lengthDays).toBe(0);
  });
});
