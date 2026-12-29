import { IEvaluator } from '@app/abstract/lib/interfaces/evaluator';
import { EntityProgression } from '@app/abstract/lib/types/entityProgress';
import { AvailabilityType } from '@app/abstract/lib/types/event';
import { ScheduleEvent } from '@app/entities/event/lib/types/event';

import { GroupUtility } from './GroupUtility';
import { EventEntity } from '../../lib/types/activityGroupsBuilder';

export class ScheduledGroupEvaluator implements IEvaluator<
  EventEntity,
  ScheduleEvent
> {
  private utility: GroupUtility;

  constructor(appletId: string, entityProgressions: EntityProgression[]) {
    this.utility = new GroupUtility(appletId, entityProgressions);
  }

  /**
   * An event is scheduled when its next occurrence opens later today, nothing
   * of it is live now, and it has no early access (with early access it shows
   * as available instead).
   */
  public isEventInGroup(
    event: ScheduleEvent,
    targetSubjectId: string | null,
  ): boolean {
    const { availabilityType, allowAccessBeforeFromTime } = event.availability;

    if (
      availabilityType !== AvailabilityType.ScheduledAccess ||
      allowAccessBeforeFromTime
    ) {
      return false;
    }

    if (this.utility.getLiveOccurrences(event).length > 0) {
      return false;
    }

    const next = this.utility.getNextOccurrence(event);

    if (!next || !this.utility.isToday(next.open)) {
      return false;
    }

    // A completion made today hides the preview, unless it belonged to an
    // earlier overnight or multi-day occurrence that closed this morning.
    if (
      this.utility.isEventCompletedToday(event, targetSubjectId) &&
      (!this.utility.isSpreadToNextDay(event) ||
        !this.utility.isCompletedInsideAnOccurrence(event, targetSubjectId))
    ) {
      return false;
    }

    return true;
  }

  public evaluate(eventsEntities: Array<EventEntity>): Array<EventEntity> {
    const result: Array<EventEntity> = [];

    for (const eventEntity of eventsEntities) {
      if (
        this.isEventInGroup(
          eventEntity.event,
          eventEntity.assignment?.target.id || null,
        )
      ) {
        result.push(eventEntity);
      }
    }

    return result;
  }
}
