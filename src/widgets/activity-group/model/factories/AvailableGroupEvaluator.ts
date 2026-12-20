import { IEvaluator } from '@app/abstract/lib/interfaces/evaluator';
import { EntityProgression } from '@app/abstract/lib/types/entityProgress';
import { AvailabilityType } from '@app/abstract/lib/types/event';
import { ScheduleEvent } from '@app/entities/event/lib/types/event';

import { GroupUtility } from './GroupUtility';
import { EventEntity } from '../../lib/types/activityGroupsBuilder';

export class AvailableGroupEvaluator implements IEvaluator<
  EventEntity,
  ScheduleEvent
> {
  private utility: GroupUtility;

  constructor(appletId: string, entityProgressions: EntityProgression[]) {
    this.utility = new GroupUtility(appletId, entityProgressions);
  }

  private isEventValidForAlwaysAvailable(
    event: ScheduleEvent,
    targetSubjectId: string | null,
  ): boolean {
    const isOneTimeCompletion = event.availability.oneTimeCompletion;

    const progressionRecord = this.utility.getProgressionRecord(
      event,
      targetSubjectId,
    );

    const isNeverCompleted = !progressionRecord;

    return (isOneTimeCompletion && isNeverCompleted) || !isOneTimeCompletion;
  }

  /**
   * An event is available when one of its occurrences is live now (access has
   * started, the occurrence has not closed) and that occurrence has not been
   * completed. Occurrences carry their own dates, times, length and the
   * end-date clip, so there is no separate date-range or crossing-midnight case.
   */
  public isEventInGroup(
    event: ScheduleEvent,
    targetSubjectId: string | null,
  ): boolean {
    const { availabilityType } = event.availability;

    if (availabilityType === AvailabilityType.AlwaysAvailable) {
      return (
        this.utility.getLiveOccurrences(event).length > 0 &&
        this.isEventValidForAlwaysAvailable(event, targetSubjectId)
      );
    }

    if (availabilityType !== AvailabilityType.ScheduledAccess) {
      return false;
    }

    return !!this.utility.getAvailableOccurrence(event, targetSubjectId);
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
