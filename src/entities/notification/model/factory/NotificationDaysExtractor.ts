import { addDays, subDays, subMonths, subWeeks } from 'date-fns';

import { EntityProgression } from '@app/abstract/lib/types/entityProgress';
import {
  AvailabilityType,
  PeriodicityType,
} from '@app/abstract/lib/types/event';
import {
  isMultiDayWindow,
  OccurrenceRule,
  opensOn,
  toOccurrenceRule,
} from '@app/entities/event/model/operations/occurrences';
import { ILogger } from '@app/shared/lib/types/logger';

import { NotificationUtility } from './NotificationUtility';

export class NotificationDaysExtractor {
  private utility: NotificationUtility;

  private logger: ILogger;

  constructor(
    appletId: string,
    progressions: EntityProgression[],
    logger: ILogger,
  ) {
    this.utility = new NotificationUtility(appletId, progressions);
    this.logger = logger;
  }

  private getDayFrom(
    firstScheduleDay: Date,
    periodStartDay: Date | null,
  ): Date {
    let dayFrom;
    if (!periodStartDay) {
      dayFrom = firstScheduleDay;
    } else {
      dayFrom =
        periodStartDay > firstScheduleDay ? periodStartDay : firstScheduleDay;
    }
    return dayFrom;
  }

  private getDayTo(lastScheduleDay: Date, periodEndDay: Date | null): Date {
    let dayTo;
    if (!periodEndDay) {
      dayTo = lastScheduleDay;
    } else {
      dayTo = periodEndDay < lastScheduleDay ? periodEndDay : lastScheduleDay;
    }
    return dayTo;
  }

  /**
   * The days an occurrence opens on, from far enough back that a long window
   * opened earlier is still covered, to the last schedule day. One predicate,
   * opensOn, decides for every periodicity, so intervals and weekday sets are
   * honoured here exactly as the activity list honours them.
   *
   * Callers without a rule (the extractor tests) get one built from the
   * periodicity and scheduledDay, the way the old per-periodicity loops read
   * them.
   */
  public extract(
    firstScheduleDay: Date,
    lastScheduleDay: Date,
    eventDayFrom: Date | null,
    eventDayTo: Date | null,
    periodicity: PeriodicityType,
    scheduledDay: Date,
    rule?: OccurrenceRule,
  ): Date[] {
    const dayFrom = this.getDayFrom(firstScheduleDay, eventDayFrom);

    const dayTo = this.getDayTo(lastScheduleDay, eventDayTo);

    const occurrenceRule: OccurrenceRule =
      rule ??
      toOccurrenceRule({
        availability: {
          availabilityType: AvailabilityType.ScheduledAccess,
          periodicityType: periodicity,
          timeFrom: null,
          timeTo: null,
          startDate: eventDayFrom,
          endDate: eventDayTo,
        },
        selectedDate: scheduledDay,
      });

    let start: Date;

    // Weekly and monthly count forward from the scheduled day, never before
    // it, and not further back than a week or a month.
    const later = (a: Date, b: Date) => (a > b ? a : b);

    switch (periodicity) {
      case PeriodicityType.Weekly:
        start = later(scheduledDay, this.utility.aWeekAgoDay);
        break;
      case PeriodicityType.Monthly:
        start = later(scheduledDay, subMonths(this.utility.currentDay, 1));
        break;
      case PeriodicityType.Weekdays: {
        start = later(subDays(dayFrom, 1), this.utility.aWeekAgoDay);
        break;
      }
      default:
        start = subDays(dayFrom, 1);
    }

    // A window longer than a day that opened before the schedule start is
    // still open: reach back far enough to pick up its open day.
    if (isMultiDayWindow(occurrenceRule)) {
      start = subDays(start, occurrenceRule.lengthDays ?? 0);
    }

    let eventDays: Date[] = [];

    for (let day = start; day <= dayTo; day = addDays(day, 1)) {
      if (
        periodicity === PeriodicityType.Always ||
        opensOn(occurrenceRule, day)
      ) {
        eventDays.push(day);
      }
    }

    eventDays = eventDays.filter(day => !eventDayFrom || day >= eventDayFrom);

    return eventDays;
  }

  public extractForReminders(
    lastScheduleDay: Date,
    eventDayFrom: Date | null,
    eventDayTo: Date | null,
    periodicity: PeriodicityType,
    scheduledDay: Date,
    rule?: OccurrenceRule,
  ): Date[] {
    let eventDays: Date[] = [];

    const dayTo = this.getDayTo(lastScheduleDay, eventDayTo);

    const occurrenceRule: OccurrenceRule =
      rule ??
      toOccurrenceRule({
        availability: {
          availabilityType: AvailabilityType.ScheduledAccess,
          periodicityType: periodicity,
          timeFrom: null,
          timeTo: null,
          startDate: eventDayFrom,
          endDate: eventDayTo,
        },
        selectedDate: scheduledDay,
      });

    let lastDay = scheduledDay;

    if (scheduledDay < subMonths(this.utility.currentDay, 2)) {
      if (occurrenceRule.interval === 1) {
        this.logger.warn(
          '[NotificationDaysExtractor.extractForReminders]: scheduledDay is far in the past: ' +
            scheduledDay.toString(),
        );
        return eventDays;
      }
      // A long interval leaves the last open day months back while the next
      // one is ahead: count back from today to reach it.
      lastDay = this.utility.currentDay;
    }

    let reminderStartDay: Date = lastDay;

    switch (periodicity) {
      case PeriodicityType.Always:
      case PeriodicityType.Daily:
      case PeriodicityType.Weekdays: {
        reminderStartDay = subDays(lastDay, 7);
        break;
      }
      case PeriodicityType.Weekly: {
        reminderStartDay = subWeeks(lastDay, 4);
        break;
      }
      case PeriodicityType.Monthly: {
        reminderStartDay = subMonths(lastDay, 2);
      }
    }

    for (let day = reminderStartDay; day <= dayTo; day = addDays(day, 1)) {
      const opens =
        periodicity === PeriodicityType.Always || opensOn(occurrenceRule, day);
      const inWeekdaysWindow =
        periodicity !== PeriodicityType.Weekdays ||
        day >= this.utility.aWeekAgoDay;
      if (opens && inWeekdaysWindow) {
        eventDays.push(day);
      }
    }

    eventDays = eventDays.filter(day => !eventDayFrom || day >= eventDayFrom);

    return eventDays;
  }
}
