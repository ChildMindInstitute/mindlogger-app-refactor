import { addMonths, isEqual, startOfDay, subDays, subMonths } from 'date-fns';

import {
  AvailabilityType,
  PeriodicityType,
} from '@app/abstract/lib/types/event';

import { IScheduledDateCalculator } from './IScheduledDateCalculator';
import {
  buildOccurrence,
  nextOccurrence,
  opensOn,
  previousOccurrence,
  toOccurrenceRule,
} from './occurrences';
import {
  EventAvailability,
  ScheduleEvent,
} from '../../lib/types/scheduledDateCalculator';

const cache = new Map();

export class ScheduledDateCalculator implements IScheduledDateCalculator {
  constructor() {}

  private setTime(target: Date, availability: EventAvailability) {
    if (availability.timeFrom) {
      target.setHours(availability.timeFrom.hours);
      target.setMinutes(availability.timeFrom.minutes);
    }
  }

  private getNow() {
    return new Date();
  }

  private calculateForMonthly(
    selectedDate: Date,
    availability: EventAvailability,
  ): Date | null {
    const today = startOfDay(this.getNow());

    let date = new Date(selectedDate);

    if (selectedDate > today) {
      let months = 0;

      while (date > today) {
        months++;
        date = subMonths(selectedDate, months);
      }
    }

    if (selectedDate < today) {
      let months = 0;

      while (date < today) {
        months++;
        date = addMonths(selectedDate, months);
      }
      if (date > today) {
        date = subMonths(date, 1);
      }
    }

    this.setTime(date, availability);

    return date;
  }

  private calculateForSpecificDay(
    specificDay: Date,
    availability: EventAvailability,
  ): Date | null {
    const yesterday = subDays(startOfDay(this.getNow()), 1);

    if (specificDay < yesterday) {
      return null;
    }

    const selectedYear = specificDay.getFullYear();
    const selectedMonth = specificDay.getMonth();
    const selectedDay = specificDay.getDate();

    const result = new Date(selectedYear, selectedMonth, selectedDay);
    this.setTime(result, availability);
    return result;
  }

  /**
   * The occurrence date the rest of the app keys on: the open of today's
   * occurrence when one opens today, otherwise the most recent one that opened,
   * otherwise the next. A once event stays listed while its occurrence closed
   * no earlier than the start of yesterday, so a multi-day once window keeps
   * its date for as long as it is open.
   */
  private calculateScheduledAt(event: ScheduleEvent): Date | null {
    const { availability, selectedDate } = event;

    const now = this.getNow();

    if (selectedDate && !isEqual(selectedDate, startOfDay(selectedDate))) {
      throw new Error(
        '[ScheduledDateCalculator]: selectedDate contains time set',
      );
    }

    if (availability.availabilityType === AvailabilityType.AlwaysAvailable) {
      return this.calculateForSpecificDay(startOfDay(now), availability);
    }

    // MONTHLY keeps its own reference date: the most recent monthly day on or
    // before today, read without the period dates. It only dates the event;
    // whether it is open comes from the occurrences.
    if (availability.periodicityType === PeriodicityType.Monthly) {
      return this.calculateForMonthly(selectedDate!, availability);
    }

    const rule = toOccurrenceRule(event);
    const today = startOfDay(now);

    if (opensOn(rule, today)) {
      return buildOccurrence(rule, today).open;
    }

    const occurrence =
      previousOccurrence(rule, now) ?? nextOccurrence(rule, now);

    if (!occurrence) {
      return null;
    }

    if (
      rule.periodicityType === PeriodicityType.Once &&
      occurrence.close < subDays(today, 1)
    ) {
      return null;
    }

    return occurrence.open;
  }

  public calculate(
    event: ScheduleEvent,
    useCache: boolean = true,
  ): Date | null {
    if (!useCache) {
      return this.calculateScheduledAt(event);
    }

    const today = this.getNow().toDateString();

    const key =
      JSON.stringify(event.availability) +
      (event.selectedDate?.getTime() ?? '') +
      today;

    if (cache.has(key)) {
      return cache.get(key);
    }

    const result = this.calculateScheduledAt(event);
    cache.set(key, result);

    return result;
  }
}
