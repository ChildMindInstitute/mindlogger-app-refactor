import { addDays, startOfDay } from 'date-fns';

import { AvailabilityType } from '@app/abstract/lib/types/event';
import { isSourceLessOrEqual } from '@app/shared/lib/utils/dateTime';

import {
  latestLiveOccurrence,
  toOccurrenceRule,
} from './operations/occurrences';
import { ScheduleEvent } from '../lib/types/event';

interface IDayOverlapDetector {
  isSpreadToNextDay(event: ScheduleEvent): boolean;
}

export class AvailableToEvaluator {
  private dayOverlapDetector: IDayOverlapDetector;

  constructor(dayOverlapDetector: IDayOverlapDetector) {
    this.dayOverlapDetector = dayOverlapDetector;
  }

  private getNow = () => new Date();

  private getToday = () => startOfDay(this.getNow());

  private getTomorrow = () => addDays(this.getToday(), 1);

  public evaluate(event: ScheduleEvent): Date | null {
    if (
      event.availability.availabilityType !== AvailabilityType.ScheduledAccess
    ) {
      return null;
    }

    // The close of the occurrence the respondent works in (the newest live
    // one, the same occurrence the answer's scheduledTime names) covers every
    // shape: overnight, multi-day and the end-date clip. The evaluator is only
    // asked about events in the available group, which always have one.
    const live = latestLiveOccurrence(toOccurrenceRule(event), this.getNow());

    if (live) {
      return live.close;
    }

    // Fallback for an event with no live occurrence (hand-built test events
    // without dates): today's or tomorrow's timeTo, as before.
    const isSpread = this.dayOverlapDetector.isSpreadToNextDay(event);

    const { hours, minutes } = event.availability.timeTo!;

    if (!isSpread) {
      const to = this.getToday();
      to.setHours(hours);
      to.setMinutes(minutes);
      return to;
    }

    const now = this.getNow();

    const isNextDayOfAvailabilityPeriod = isSourceLessOrEqual({
      timeSource: {
        hours: now.getHours(),
        minutes: now.getMinutes(),
      },
      timeTarget: { hours, minutes },
    });

    const to = !isNextDayOfAvailabilityPeriod
      ? this.getTomorrow()
      : this.getToday();

    to.setHours(hours);
    to.setMinutes(minutes);

    return to;
  }
}
