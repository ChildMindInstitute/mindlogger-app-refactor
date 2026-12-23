import {
  addDays,
  addMonths,
  differenceInCalendarDays,
  differenceInCalendarISOWeeks,
  getISODay,
  isSameDay,
  startOfDay,
} from 'date-fns';

import {
  AvailabilityType,
  PeriodicityType,
} from '@app/abstract/lib/types/event';
import { HourMinute } from '@app/shared/lib/types/dateTime';

/**
 * One schedule rule as the device evaluates it. Every instant this module
 * produces is a device-local wall-clock Date: the backend stores naive local
 * times, so an occurrence opens at "09:00 on the phone's clock" wherever the
 * phone is.
 */
export type OccurrenceRule = {
  availabilityType: AvailabilityType;
  periodicityType: PeriodicityType;
  timeFrom: HourMinute | null;
  timeTo: HourMinute | null;
  allowAccessBeforeFromTime: boolean;
  startDate: Date | null;
  endDate: Date | null;
  selectedDate: Date | null;
  /** ISO weekdays, 1 = Monday ... 7 = Sunday. Set for WEEKLY and WEEKDAYS. */
  weekdays: number[] | null;
  /** Every N days (DAILY) or N weeks (WEEKLY, WEEKDAYS). 1 for the rest. */
  interval: number;
  /** The occurrence closes lengthDays days after the day it opens, at timeTo. */
  lengthDays: number | null;
};

export type Occurrence = {
  /** Scheduled open: the open day at timeFrom. Identifies the occurrence. */
  open: Date;
  /** Exclusive close, clipped at the end of endDate. */
  close: Date;
  /** When access starts: the start of the open day if early access is on. */
  accessFrom: Date;
};

export type ScheduleFieldsInput = {
  availabilityType: AvailabilityType;
  periodicityType: PeriodicityType;
  timeFrom: HourMinute | null;
  timeTo: HourMinute | null;
  selectedDate: Date | null;
  weekdays?: number[] | null;
  interval?: number | null;
  lengthDays?: number | null;
};

const WEEKDAYS_ISO = [1, 2, 3, 4, 5];

/**
 * Interval counting starts at startDate: the backend refuses an interval above
 * 1 without one, and with interval 1 the anchor does not matter. Weeks are ISO
 * weeks (Monday first): the week holding startDate and every Nth after it.
 * selectedDate keeps its legacy meanings only (the ONCE day, the legacy WEEKLY
 * weekday, the MONTHLY day).
 */
const getIntervalAnchor = (rule: OccurrenceRule): Date | null => rule.startDate;

/** How far ahead nextOccurrence looks: covers a monthly rule and a 52-week interval. */
const SEARCH_HORIZON_DAYS = 400;

const toMinutes = ({ hours, minutes }: HourMinute) => hours * 60 + minutes;

const atTime = (day: Date, time: HourMinute | null): Date =>
  new Date(
    day.getFullYear(),
    day.getMonth(),
    day.getDate(),
    time?.hours ?? 0,
    time?.minutes ?? 0,
  );

const mod = (value: number, divisor: number) =>
  ((value % divisor) + divisor) % divisor;

/**
 * Fills weekdays, interval and lengthDays for an event that does not carry
 * them (a backend from before the schedule-model change), from the old fields.
 */
export function deriveScheduleFields(input: ScheduleFieldsInput): {
  weekdays: number[] | null;
  interval: number;
  lengthDays: number | null;
} {
  const { availabilityType, periodicityType, timeFrom, timeTo } = input;

  let weekdays: number[] | null = input.weekdays ?? null;

  if (input.weekdays === undefined || input.weekdays === null) {
    if (periodicityType === PeriodicityType.Weekdays) {
      weekdays = WEEKDAYS_ISO;
    } else if (
      periodicityType === PeriodicityType.Weekly &&
      input.selectedDate
    ) {
      weekdays = [getISODay(input.selectedDate)];
    } else {
      weekdays = null;
    }
  }

  const interval =
    input.interval && input.interval >= 1 ? Math.floor(input.interval) : 1;

  let lengthDays: number | null;

  if (input.lengthDays !== undefined) {
    lengthDays = input.lengthDays;
  } else if (availabilityType === AvailabilityType.AlwaysAvailable) {
    lengthDays = null;
  } else {
    lengthDays =
      timeFrom && timeTo && toMinutes(timeTo) < toMinutes(timeFrom) ? 1 : 0;
  }

  return { weekdays, interval, lengthDays };
}

/** Whether a ScheduledAccess rule has an occurrence opening on this day. */
export function opensOn(rule: OccurrenceRule, day: Date): boolean {
  const date = startOfDay(day);

  if (rule.startDate && date < startOfDay(rule.startDate)) {
    return false;
  }
  if (rule.endDate && date > startOfDay(rule.endDate)) {
    return false;
  }

  const anchor = getIntervalAnchor(rule);
  const interval = rule.interval >= 1 ? rule.interval : 1;

  switch (rule.periodicityType) {
    case PeriodicityType.Once:
      return !!rule.selectedDate && isSameDay(date, rule.selectedDate);

    case PeriodicityType.Daily:
    case PeriodicityType.Always:
      if (interval === 1 || !anchor) {
        return true;
      }
      return (
        mod(differenceInCalendarDays(date, startOfDay(anchor)), interval) === 0
      );

    case PeriodicityType.Weekly:
    case PeriodicityType.Weekdays: {
      let weekdays = rule.weekdays;
      if (!weekdays) {
        if (rule.periodicityType === PeriodicityType.Weekdays) {
          weekdays = WEEKDAYS_ISO;
        } else {
          weekdays = rule.selectedDate ? [getISODay(rule.selectedDate)] : [];
        }
      }

      if (!weekdays.includes(getISODay(date))) {
        return false;
      }
      if (interval === 1 || !anchor) {
        return true;
      }
      return (
        mod(
          differenceInCalendarISOWeeks(date, startOfDay(anchor)),
          interval,
        ) === 0
      );
    }

    case PeriodicityType.Monthly: {
      if (!rule.selectedDate) {
        return false;
      }
      const selected = startOfDay(rule.selectedDate);
      const months =
        (date.getFullYear() - selected.getFullYear()) * 12 +
        date.getMonth() -
        selected.getMonth();
      // addMonths from the original date clamps the 31st to the month's end
      // and returns to the 31st afterwards, as the calculator always did.
      return isSameDay(addMonths(selected, months), date);
    }

    default:
      return false;
  }
}

/** The occurrence that opens on this day (call opensOn first). */
export function buildOccurrence(rule: OccurrenceRule, day: Date): Occurrence {
  const open = atTime(day, rule.timeFrom);
  let close = atTime(addDays(day, rule.lengthDays ?? 0), rule.timeTo);

  if (rule.endDate) {
    const periodEnd = addDays(startOfDay(rule.endDate), 1);
    if (close > periodEnd) {
      close = periodEnd;
    }
  }

  const accessFrom = rule.allowAccessBeforeFromTime ? startOfDay(day) : open;

  return { open, close, accessFrom };
}

/** The one window of an AlwaysAvailable rule, unbounded where it has no dates. */
export function alwaysAvailableOccurrence(rule: OccurrenceRule): Occurrence {
  const open = rule.startDate
    ? atTime(rule.startDate, rule.timeFrom)
    : new Date(-8.64e15);
  const close = rule.endDate
    ? addDays(startOfDay(rule.endDate), 1)
    : new Date(8.64e15);

  const accessFrom =
    rule.startDate && rule.allowAccessBeforeFromTime
      ? startOfDay(rule.startDate)
      : open;

  return { open, close, accessFrom };
}

/**
 * Whether a window spans more than the old model could: past its open day, and
 * not just overnight. 22:00 to 06:00 with lengthDays 1 is the old overnight
 * window; 09:00 to 17:00 with lengthDays 1 runs into a second full day.
 */
export function isMultiDayWindow(rule: OccurrenceRule): boolean {
  const lengthDays = rule.lengthDays ?? 0;
  const { timeFrom, timeTo } = rule;

  if (lengthDays !== 1) {
    return lengthDays > 1;
  }
  return !!timeFrom && !!timeTo && toMinutes(timeTo) >= toMinutes(timeFrom);
}

/**
 * Every occurrence that overlaps [from, to), unmerged, in open order, each
 * listed whole. An occurrence that never opens (close <= open, a legacy
 * start == end row) is not listed: it has no window and nothing to complete.
 */
export function listOccurrences(
  rule: OccurrenceRule,
  from: Date,
  to: Date,
): Occurrence[] {
  if (rule.availabilityType === AvailabilityType.AlwaysAvailable) {
    const occurrence = alwaysAvailableOccurrence(rule);
    return occurrence.accessFrom < to && occurrence.close > from
      ? [occurrence]
      : [];
  }

  if (rule.availabilityType !== AvailabilityType.ScheduledAccess) {
    return [];
  }

  const lookBack = (rule.lengthDays ?? 0) + 1;
  const result: Occurrence[] = [];

  for (
    let day = addDays(startOfDay(from), -lookBack);
    day < to;
    day = addDays(day, 1)
  ) {
    if (!opensOn(rule, day)) {
      continue;
    }
    const occurrence = buildOccurrence(rule, day);
    if (occurrence.close <= occurrence.open) {
      continue;
    }
    if (occurrence.accessFrom < to && occurrence.close > from) {
      result.push(occurrence);
    }
  }

  return result;
}

/**
 * Occurrences merged where they overlap (not where they only touch): when a
 * respondent can start the activity. A window starts at accessFrom, so early
 * access opens it at the start of the open day.
 */
export function mergeWindows(
  occurrences: Occurrence[],
): Array<{ open: Date; close: Date }> {
  const sorted = occurrences
    .filter(x => x.close > x.open)
    .map(x => ({ open: x.accessFrom, close: x.close }))
    .sort((a, b) => a.open.getTime() - b.open.getTime());

  const merged: Array<{ open: Date; close: Date }> = [];

  for (const window of sorted) {
    const last = merged[merged.length - 1];
    if (last && window.open < last.close) {
      if (window.close > last.close) {
        last.close = window.close;
      }
    } else {
      merged.push({ ...window });
    }
  }

  return merged;
}

/** Whether a respondent can start the activity at this instant. */
export function isOpenAt(rule: OccurrenceRule, at: Date): boolean {
  return currentOccurrence(rule, at) !== null;
}

/**
 * The occurrence a respondent can use now (access started, not closed). Where
 * occurrences overlap, the one that opened first wins, so a completion is
 * counted against the oldest open occurrence.
 */
export function currentOccurrence(
  rule: OccurrenceRule,
  now: Date,
): Occurrence | null {
  const next = new Date(now.getTime() + 1);
  const live = listOccurrences(rule, now, next).filter(
    x => x.accessFrom <= now && now < x.close,
  );
  return live[0] ?? null;
}

/** A once event has one day to look at, however far from now it is. */
function onceOccurrence(rule: OccurrenceRule): Occurrence | null {
  const { selectedDate } = rule;
  return selectedDate && opensOn(rule, selectedDate)
    ? buildOccurrence(rule, startOfDay(selectedDate))
    : null;
}

/** The first occurrence that opens strictly after now, within the search horizon. */
export function nextOccurrence(
  rule: OccurrenceRule,
  now: Date,
): Occurrence | null {
  if (rule.availabilityType === AvailabilityType.AlwaysAvailable) {
    const occurrence = alwaysAvailableOccurrence(rule);
    return occurrence.open > now ? occurrence : null;
  }

  if (rule.periodicityType === PeriodicityType.Once) {
    const occurrence = onceOccurrence(rule);
    return occurrence && occurrence.open > now ? occurrence : null;
  }

  for (let i = 0; i <= SEARCH_HORIZON_DAYS; i++) {
    const day = addDays(startOfDay(now), i);
    if (rule.endDate && day > startOfDay(rule.endDate)) {
      return null;
    }
    if (opensOn(rule, day)) {
      const occurrence = buildOccurrence(rule, day);
      if (occurrence.open > now) {
        return occurrence;
      }
    }
  }

  return null;
}

/** The most recent occurrence that opened at or before now, within the horizon. */
export function previousOccurrence(
  rule: OccurrenceRule,
  now: Date,
): Occurrence | null {
  if (rule.availabilityType === AvailabilityType.AlwaysAvailable) {
    const occurrence = alwaysAvailableOccurrence(rule);
    return occurrence.open <= now ? occurrence : null;
  }

  if (rule.periodicityType === PeriodicityType.Once) {
    const occurrence = onceOccurrence(rule);
    return occurrence && occurrence.open <= now ? occurrence : null;
  }

  for (let i = 0; i <= SEARCH_HORIZON_DAYS; i++) {
    const day = addDays(startOfDay(now), -i);
    if (rule.startDate && day < startOfDay(rule.startDate)) {
      return null;
    }
    if (opensOn(rule, day)) {
      const occurrence = buildOccurrence(rule, day);
      if (occurrence.open <= now) {
        return occurrence;
      }
    }
  }

  return null;
}

/** The event shape every reader passes in: the app's three ScheduleEvent types all fit it. */
export type OccurrenceEventInput = {
  availability: {
    availabilityType: AvailabilityType;
    periodicityType: PeriodicityType;
    timeFrom: HourMinute | null;
    timeTo: HourMinute | null;
    startDate: Date | null;
    endDate: Date | null;
    allowAccessBeforeFromTime?: boolean;
    weekdays?: number[] | null;
    interval?: number | null;
    lengthDays?: number | null;
  };
  selectedDate: Date | null;
  scheduledAt?: Date | null;
};

/**
 * The day that stands in for selectedDate when an event has none.
 *
 * Production events always carry selectedDate for ONCE, WEEKLY and MONTHLY,
 * and scheduledAt is computed from it, so the two agree. Hand-built events in
 * the evaluator tests leave selectedDate null and set scheduledAt instead; this
 * fallback keeps those tests meaningful. It is not a feature: do not build on
 * an event without selectedDate.
 */
function getSelectedDateOrScheduledDay(
  event: OccurrenceEventInput,
): Date | null {
  if (event.selectedDate) {
    return event.selectedDate;
  }
  return event.scheduledAt ? startOfDay(event.scheduledAt) : null;
}

/** Builds the rule this module evaluates from an event, deriving absent fields. */
export function toOccurrenceRule(event: OccurrenceEventInput): OccurrenceRule {
  const { availability } = event;
  const selectedDate = getSelectedDateOrScheduledDay(event);

  const derived = deriveScheduleFields({
    availabilityType: availability.availabilityType,
    periodicityType: availability.periodicityType,
    timeFrom: availability.timeFrom,
    timeTo: availability.timeTo,
    selectedDate,
    weekdays: availability.weekdays,
    interval: availability.interval,
    lengthDays: availability.lengthDays,
  });

  return {
    availabilityType: availability.availabilityType,
    periodicityType: availability.periodicityType,
    timeFrom: availability.timeFrom,
    timeTo: availability.timeTo,
    allowAccessBeforeFromTime: !!availability.allowAccessBeforeFromTime,
    startDate: availability.startDate,
    endDate: availability.endDate,
    selectedDate,
    ...derived,
  };
}

/**
 * The live occurrence a respondent is working in: the newest one. A
 * completion counts against every occurrence live when it was made, so if any
 * live occurrence is still uncompleted, the newest one is.
 */
export function latestLiveOccurrence(
  rule: OccurrenceRule,
  now: Date,
): Occurrence | null {
  const next = new Date(now.getTime() + 1);
  const live = listOccurrences(rule, now, next).filter(
    x => x.accessFrom <= now && now < x.close,
  );
  return live[live.length - 1] ?? null;
}
