import {
  AvailabilityType,
  PeriodicityType,
} from '@app/abstract/lib/types/event';
import { ScheduleEvent } from '@app/entities/event/lib/types/event';
import { ScheduledDateCalculator } from '@app/entities/event/model/operations/ScheduledDateCalculator';

import { getScheduledDate } from '../operations';

const event = (overrides: Partial<ScheduleEvent['availability']>) =>
  ({
    id: 'e1',
    entityId: 'a1',
    selectedDate: null,
    scheduledAt: null,
    timers: { timer: null, idleTimer: null },
    notificationSettings: { notifications: [], reminder: null },
    availability: {
      availabilityType: AvailabilityType.ScheduledAccess,
      periodicityType: PeriodicityType.Daily,
      oneTimeCompletion: false,
      allowAccessBeforeFromTime: false,
      timeFrom: { hours: 22, minutes: 0 },
      timeTo: { hours: 6, minutes: 0 },
      startDate: new Date(2026, 11, 1),
      endDate: new Date(2026, 11, 10),
      ...overrides,
    },
  }) as ScheduleEvent;

describe('getScheduledDate: the occurrence an answer is given in', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it('after midnight in an overnight window is yesterday 22:00, not tonight', () => {
    jest.useFakeTimers().setSystemTime(new Date(2026, 11, 5, 2, 0));
    expect(getScheduledDate(new ScheduledDateCalculator(), event({}))).toEqual(
      new Date(2026, 11, 4, 22, 0).valueOf(),
    );
  });

  it('with overlapping live occurrences is the newest open', () => {
    // Daily 09:00-17:00 lasting 2 days: at Dec 5 12:00 the occurrences that
    // opened Dec 3, Dec 4 and Dec 5 are all live; the answer belongs to Dec 5.
    jest.useFakeTimers().setSystemTime(new Date(2026, 11, 5, 12, 0));
    const overlapping = event({
      timeFrom: { hours: 9, minutes: 0 },
      timeTo: { hours: 17, minutes: 0 },
      lengthDays: 2,
    });
    expect(
      getScheduledDate(new ScheduledDateCalculator(), overlapping),
    ).toEqual(new Date(2026, 11, 5, 9, 0).valueOf());
  });

  it('inside a multi-day once window is the open on the day it opened', () => {
    jest.useFakeTimers().setSystemTime(new Date(2026, 11, 3, 12, 0));
    const once = event({
      periodicityType: PeriodicityType.Once,
      timeFrom: { hours: 9, minutes: 0 },
      timeTo: { hours: 17, minutes: 0 },
      lengthDays: 4,
      startDate: null,
      endDate: null,
    });
    once.selectedDate = new Date(2026, 11, 1);
    expect(getScheduledDate(new ScheduledDateCalculator(), once)).toEqual(
      new Date(2026, 11, 1, 9, 0).valueOf(),
    );
  });
});
