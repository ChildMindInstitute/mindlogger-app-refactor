import {
  addDays,
  addYears,
  isEqual,
  startOfDay,
  subDays,
  subSeconds,
  subYears,
} from 'date-fns';

import {
  EntityProgression,
  EntityProgressionCompleted,
  EntityProgressionInProgress,
} from '@app/abstract/lib/types/entityProgress';
import { AvailabilityType } from '@app/abstract/lib/types/event';
import { ScheduleEvent } from '@app/entities/event/lib/types/event';
import {
  listOccurrences,
  nextOccurrence,
  Occurrence,
  toOccurrenceRule,
} from '@app/entities/event/model/operations/occurrences';
import { getTimeToComplete } from '@app/entities/event/model/timers';
import { DatesFromTo, HourMinute } from '@app/shared/lib/types/dateTime';

const ManyYears = 100;

export class GroupUtility {
  protected appletId: string;

  protected entityProgressions: EntityProgression[];

  constructor(appletId: string, entityProgressions: EntityProgression[]) {
    this.appletId = appletId;
    this.entityProgressions = entityProgressions;
  }

  public getNow = () => new Date();

  public getToday = () => startOfDay(this.getNow());

  public getYesterday = () => subDays(this.getToday(), 1);

  public getEndOfDay = (date: Date = this.getToday()) =>
    subSeconds(addDays(date, 1), 1);

  public getTomorrow = () => addDays(this.getToday(), 1);

  public isToday(date: Date | null | undefined): boolean {
    if (!date) {
      return false;
    }
    return isEqual(this.getToday(), startOfDay(date));
  }

  public isYesterday(date: Date | null | undefined): boolean {
    if (!date) {
      return false;
    }
    return isEqual(this.getYesterday(), startOfDay(date));
  }

  public getProgressionRecord(
    event: ScheduleEvent,
    targetSubjectId: string | null,
  ): EntityProgression | null {
    return (
      this.entityProgressions.find(progression => {
        return (
          progression.appletId === this.appletId &&
          progression.entityId === event.entityId &&
          progression.eventId === event.id &&
          progression.targetSubjectId === targetSubjectId
        );
      }) || null
    );
  }

  public getEventCompletedAt(
    event: ScheduleEvent,
    targetSubjectId: string | null,
  ): Date | null {
    const progressRecord = this.getProgressionRecord(
      event,
      targetSubjectId,
    ) as EntityProgressionCompleted | null;
    return progressRecord?.endedAtTimestamp &&
      progressRecord.endedAtTimestamp > 0
      ? new Date(progressRecord.endedAtTimestamp)
      : null;
  }

  public isEventInProgress(
    event: ScheduleEvent,
    targetSubjectId: string | null,
  ): boolean {
    const record = this.getProgressionRecord(event, targetSubjectId);
    if (!record) {
      return false;
    }
    return (
      record.status === 'in-progress' &&
      !!record.startedAtTimestamp &&
      !(record as unknown as EntityProgressionCompleted).endedAtTimestamp
    );
  }

  public isInInterval(
    interval: Partial<DatesFromTo>,
    valueToCheck: Date | null,
    including: 'from' | 'to' | 'both' | 'none',
  ): boolean {
    if (!valueToCheck) {
      return false;
    }

    const deepPast = subYears(this.getToday(), ManyYears);
    const deepFuture = addYears(this.getToday(), ManyYears);

    const from = interval.from ?? deepPast;
    const to = interval.to ?? deepFuture;

    switch (including) {
      case 'both':
        return from <= valueToCheck && valueToCheck <= to;
      case 'from':
        return from <= valueToCheck && valueToCheck < to;
      case 'to':
        return from < valueToCheck && valueToCheck <= to;
      case 'none':
        return from < valueToCheck && valueToCheck < to;
    }
  }

  /**
   * Whether the event's occurrences close on a later day than they open. True
   * for an overnight window and for any window with lengthDays >= 1.
   */
  public static isSpreadToNextDay(event: ScheduleEvent): boolean {
    return (
      event.availability.availabilityType ===
        AvailabilityType.ScheduledAccess &&
      (toOccurrenceRule(event).lengthDays ?? 0) >= 1
    );
  }

  public isSpreadToNextDay(event: ScheduleEvent): boolean {
    return GroupUtility.isSpreadToNextDay(event);
  }

  private occurrencesLiveAt(event: ScheduleEvent, at: Date): Occurrence[] {
    return listOccurrences(
      toOccurrenceRule(event),
      at,
      new Date(at.getTime() + 1),
    ).filter(x => x.accessFrom <= at && at < x.close);
  }

  /** Occurrences a respondent could use right now, oldest first. */
  public getLiveOccurrences(event: ScheduleEvent): Occurrence[] {
    return this.occurrencesLiveAt(event, this.getNow());
  }

  /**
   * Whether the latest completion counts against this occurrence. A completion
   * counts against every occurrence that was live when it was made, so one
   * completion inside an overlap closes all the overlapping occurrences.
   */
  public isCompletedInOccurrence(
    event: ScheduleEvent,
    occurrence: Occurrence,
    targetSubjectId: string | null,
  ): boolean {
    const completedAt = this.getEventCompletedAt(event, targetSubjectId);
    return (
      !!completedAt &&
      occurrence.accessFrom <= completedAt &&
      completedAt < occurrence.close
    );
  }

  /** Whether the latest completion was made inside some occurrence. */
  public isCompletedInsideAnOccurrence(
    event: ScheduleEvent,
    targetSubjectId: string | null,
  ): boolean {
    const completedAt = this.getEventCompletedAt(event, targetSubjectId);
    return (
      !!completedAt && this.occurrencesLiveAt(event, completedAt).length > 0
    );
  }

  /** The oldest live occurrence the latest completion does not count against. */
  public getAvailableOccurrence(
    event: ScheduleEvent,
    targetSubjectId: string | null,
  ): Occurrence | null {
    return (
      this.getLiveOccurrences(event).find(
        x => !this.isCompletedInOccurrence(event, x, targetSubjectId),
      ) ?? null
    );
  }

  /** The first occurrence that opens after now. */
  public getNextOccurrence(event: ScheduleEvent): Occurrence | null {
    return nextOccurrence(toOccurrenceRule(event), this.getNow());
  }

  public isEventCompletedToday(
    event: ScheduleEvent,
    targetSubjectId: string | null,
  ): boolean {
    const date = this.getEventCompletedAt(event, targetSubjectId);

    return !!date && this.isToday(date);
  }

  public getEventTimeToComplete(
    event: ScheduleEvent,
    targetSubjectId: string | null,
  ): HourMinute | null {
    if (!event.timers.timer) {
      throw new Error(
        '[GroupUtility.getTimeToComplete] Timer is not specified',
      );
    }

    const progression = this.getProgressionRecord(
      event,
      targetSubjectId,
    ) as EntityProgressionInProgress | null;

    return getTimeToComplete(
      event.timers.timer,
      new Date(progression!.startedAtTimestamp),
      this.getNow(),
    );
  }
}
