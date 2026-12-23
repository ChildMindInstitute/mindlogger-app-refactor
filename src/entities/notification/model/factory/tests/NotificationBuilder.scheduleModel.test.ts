import { addDays } from 'date-fns';

import {
  AvailabilityType,
  NotificationTriggerType,
  PeriodicityType,
} from '@app/abstract/lib/types/event';
import { getDefaultScheduledDateCalculator } from '@app/entities/event/model/operations/scheduledDateCalculatorInstance';
import {
  InactiveReason,
  NotificationType,
  ScheduleEvent,
} from '@app/entities/notification/lib/types/notificationBuilder';

import { createBuilder, getEmptyEvent, getEventEntity } from './testHelpers';
import { INotificationBuilder } from '../INotificationBuilder';

const mockNow = (builder: INotificationBuilder, now: Date) => {
  //@ts-ignore
  builder.utility.now = new Date(now);
  //@ts-ignore
  builder.reminderCreator.utility.now = new Date(now);
  //@ts-ignore
  builder.notificationDaysExtractor.utility.now = new Date(now);
};

const scheduledAtFor = (event: ScheduleEvent, now: Date) => {
  const calculator = getDefaultScheduledDateCalculator();
  //@ts-ignore
  calculator.getNow = jest.fn().mockReturnValue(new Date(now));
  return calculator.calculate(event, false);
};

const fixedAt = (hours: number, minutes = 0) => ({
  triggerType: NotificationTriggerType.FIXED,
  at: { hours, minutes },
  from: null,
  to: null,
});

const build = (event: ScheduleEvent, now: Date, completedAt?: Date) => {
  event.scheduledAt = scheduledAtFor(event, now);
  const builder = createBuilder(getEventEntity(event), completedAt);
  mockNow(builder, now);
  return builder.build().events[0];
};

const triggers = (result: ReturnType<typeof build>) =>
  result.notifications.map(x => new Date(x.scheduledAt).toString());

const at = (day: Date, hours: number, minutes = 0) =>
  new Date(day.getFullYear(), day.getMonth(), day.getDate(), hours, minutes);

describe('NotificationBuilder: schedule model (lengthDays, interval, weekdays)', () => {
  const today = new Date(2026, 11, 1); // Tue 2026-12-01
  const now = at(today, 8);

  it('notifies on every day of a multi-day once window, inside the window only', () => {
    const event = getEmptyEvent();
    event.availability.availabilityType = AvailabilityType.ScheduledAccess;
    event.availability.periodicityType = PeriodicityType.Once;
    event.availability.timeFrom = { hours: 9, minutes: 0 };
    event.availability.timeTo = { hours: 17, minutes: 0 };
    event.availability.lengthDays = 4; // Dec 1 09:00 to Dec 5 17:00
    event.selectedDate = today;
    // 08:00 falls before the open on day 1; 18:00 after the close on day 5
    event.notificationSettings.notifications = [fixedAt(8), fixedAt(18)];

    const result = build(event, now);

    expect(triggers(result)).toEqual(
      [
        at(today, 18),
        at(addDays(today, 1), 8),
        at(addDays(today, 1), 18),
        at(addDays(today, 2), 8),
        at(addDays(today, 2), 18),
        at(addDays(today, 3), 8),
        at(addDays(today, 3), 18),
        at(addDays(today, 4), 8),
      ].map(x => x.toString()),
    );
  });

  it('keeps notifying a multi-day once window that opened three days ago', () => {
    const event = getEmptyEvent();
    event.availability.availabilityType = AvailabilityType.ScheduledAccess;
    event.availability.periodicityType = PeriodicityType.Once;
    event.availability.timeFrom = { hours: 9, minutes: 0 };
    event.availability.timeTo = { hours: 17, minutes: 0 };
    event.availability.lengthDays = 4;
    event.selectedDate = addDays(today, -3);
    event.notificationSettings.notifications = [fixedAt(12)];

    const result = build(event, now);

    expect(result.breakReason).toBeUndefined();
    const active = result.notifications.filter(x => x.isActive);
    // Nov 28 09:00 to Dec 2 17:00: today's and tomorrow's noon are ahead
    expect(active.map(x => new Date(x.scheduledAt).toString())).toEqual([
      at(today, 12).toString(),
      at(addDays(today, 1), 12).toString(),
    ]);
  });

  it('keeps notifying an every-5-days window of 3 days that opened two days ago', () => {
    // Opens Nov 29, Dec 4, Dec 9 ...; each closes 3 days later at 17:00.
    // Today (Dec 1) is day 3 of the Nov 29 window, which no day from
    // yesterday on opens: only the long-window lookback reaches it.
    const event = getEmptyEvent();
    event.availability.availabilityType = AvailabilityType.ScheduledAccess;
    event.availability.periodicityType = PeriodicityType.Daily;
    event.availability.timeFrom = { hours: 9, minutes: 0 };
    event.availability.timeTo = { hours: 17, minutes: 0 };
    event.availability.interval = 5;
    event.availability.lengthDays = 3;
    event.availability.startDate = addDays(today, -2);
    event.availability.endDate = addDays(today, 60);
    event.notificationSettings.notifications = [fixedAt(12)];

    const result = build(event, now);

    expect(result.breakReason).toBeUndefined();
    const active = result.notifications
      .filter(x => x.isActive)
      .slice(0, 6)
      .map(x => new Date(x.scheduledAt).toString());
    expect(active).toEqual(
      [
        at(today, 12),
        at(addDays(today, 1), 12),
        at(addDays(today, 3), 12),
        at(addDays(today, 4), 12),
        at(addDays(today, 5), 12),
        at(addDays(today, 6), 12),
      ].map(x => x.toString()),
    );
  });

  it('marks every day of an occurrence completed once it is completed', () => {
    const event = getEmptyEvent();
    event.availability.availabilityType = AvailabilityType.ScheduledAccess;
    event.availability.periodicityType = PeriodicityType.Once;
    event.availability.timeFrom = { hours: 9, minutes: 0 };
    event.availability.timeTo = { hours: 17, minutes: 0 };
    event.availability.lengthDays = 2;
    event.selectedDate = today;
    event.notificationSettings.notifications = [fixedAt(12)];

    const result = build(event, at(today, 13), at(today, 10));

    expect(
      result.notifications.map(x => [x.isActive, x.inactiveReason]),
    ).toEqual([
      // today's noon is already past at 13:00
      [false, InactiveReason.Outdated],
      [false, InactiveReason.ActivityCompleted],
      [false, InactiveReason.ActivityCompleted],
    ]);
  });

  it('notifies only on the days an every-3-days rule opens', () => {
    const event = getEmptyEvent();
    event.availability.availabilityType = AvailabilityType.ScheduledAccess;
    event.availability.periodicityType = PeriodicityType.Daily;
    event.availability.timeFrom = { hours: 9, minutes: 0 };
    event.availability.timeTo = { hours: 17, minutes: 0 };
    event.availability.startDate = today;
    event.availability.interval = 3;
    event.notificationSettings.notifications = [fixedAt(12)];

    const result = build(event, now);

    expect(triggers(result)).toEqual(
      [0, 3, 6, 9, 12].map(n => at(addDays(today, n), 12).toString()),
    );
  });

  it('notifies on each day of a weekly Mon + Thu set', () => {
    const event = getEmptyEvent();
    event.availability.availabilityType = AvailabilityType.ScheduledAccess;
    event.availability.periodicityType = PeriodicityType.Weekly;
    event.availability.timeFrom = { hours: 9, minutes: 0 };
    event.availability.timeTo = { hours: 17, minutes: 0 };
    event.availability.weekdays = [1, 4];
    event.selectedDate = addDays(today, -1); // Mon 2026-11-30
    event.notificationSettings.notifications = [fixedAt(12)];

    const result = build(event, now);

    const days = result.notifications
      .filter(x => x.isActive)
      .map(x => new Date(x.scheduledAt).getDay());
    expect(days.length).toBeGreaterThan(0);
    expect(days.every(day => day === 1 || day === 4)).toBe(true);
    expect(days).toContain(1);
    expect(days).toContain(4);
  });

  it('notifies on the weekdays of a WEEKLY event, not on the weekday of selectedDate', () => {
    const event = getEmptyEvent();
    event.availability.availabilityType = AvailabilityType.ScheduledAccess;
    event.availability.periodicityType = PeriodicityType.Weekly;
    event.availability.timeFrom = { hours: 9, minutes: 0 };
    event.availability.timeTo = { hours: 17, minutes: 0 };
    event.availability.weekdays = [1];
    event.availability.startDate = addDays(today, -1); // Mon 2026-11-30
    event.selectedDate = addDays(today, 2); // Thu 2026-12-03
    event.notificationSettings.notifications = [fixedAt(12)];

    const result = build(event, now);

    const active = result.notifications.filter(x => x.isActive);
    expect(active.map(x => new Date(x.scheduledAt).toString())).toEqual([
      at(addDays(today, 6), 12).toString(), // Mon 2026-12-07
      at(addDays(today, 13), 12).toString(), // Mon 2026-12-14
    ]);
  });

  it('fires an incomplete-activity reminder on day 2 of a 5-day window', () => {
    const event = getEmptyEvent();
    event.availability.availabilityType = AvailabilityType.ScheduledAccess;
    event.availability.periodicityType = PeriodicityType.Once;
    event.availability.timeFrom = { hours: 9, minutes: 0 };
    event.availability.timeTo = { hours: 17, minutes: 0 };
    event.availability.lengthDays = 4; // Dec 1 09:00 to Dec 5 17:00
    event.selectedDate = today;
    event.notificationSettings.reminder = {
      activityIncomplete: 1,
      reminderTime: { hours: 10, minutes: 0 },
    };

    const result = build(event, now);

    const reminders = result.notifications.filter(
      x => x.type === NotificationType.Reminder,
    );
    expect(
      reminders.map(x => [new Date(x.scheduledAt).toString(), x.isActive]),
    ).toEqual([[at(addDays(today, 1), 10).toString(), true]]);
  });

  it('keeps a notification before timeFrom on the open day when early access is on', () => {
    const event = getEmptyEvent();
    event.availability.availabilityType = AvailabilityType.ScheduledAccess;
    event.availability.periodicityType = PeriodicityType.Once;
    event.availability.timeFrom = { hours: 9, minutes: 0 };
    event.availability.timeTo = { hours: 17, minutes: 0 };
    event.availability.allowAccessBeforeFromTime = true;
    event.availability.lengthDays = 2;
    event.selectedDate = today;
    event.notificationSettings.notifications = [fixedAt(8)];

    const result = build(event, at(today, 7));

    expect(triggers(result)).toEqual(
      [0, 1, 2].map(n => at(addDays(today, n), 8).toString()),
    );
  });

  it('notifies and reminds on day 2 of a window from 09:00 to 17:00 the next day', () => {
    const event = getEmptyEvent();
    event.availability.availabilityType = AvailabilityType.ScheduledAccess;
    event.availability.periodicityType = PeriodicityType.Once;
    event.availability.timeFrom = { hours: 9, minutes: 0 };
    event.availability.timeTo = { hours: 17, minutes: 0 };
    event.availability.lengthDays = 1; // Dec 1 09:00 to Dec 2 17:00
    event.selectedDate = today;
    event.notificationSettings.notifications = [fixedAt(12)];
    event.notificationSettings.reminder = {
      activityIncomplete: 1,
      reminderTime: { hours: 10, minutes: 0 },
    };

    const result = build(event, now);

    expect(
      result.notifications.map(x => [
        x.type,
        new Date(x.scheduledAt).toString(),
        x.isActive,
      ]),
    ).toEqual([
      [NotificationType.Regular, at(today, 12).toString(), true],
      [NotificationType.Regular, at(addDays(today, 1), 12).toString(), true],
      [NotificationType.Reminder, at(addDays(today, 1), 10).toString(), true],
    ]);
  });

  it('keeps an overnight window a one-day window', () => {
    const event = getEmptyEvent();
    event.availability.availabilityType = AvailabilityType.ScheduledAccess;
    event.availability.periodicityType = PeriodicityType.Once;
    event.availability.timeFrom = { hours: 22, minutes: 0 };
    event.availability.timeTo = { hours: 6, minutes: 0 };
    event.availability.lengthDays = 1; // what the backend stores for it
    event.selectedDate = today;
    event.notificationSettings.notifications = [fixedAt(23), fixedAt(5)];

    const result = build(event, now);

    expect(triggers(result)).toEqual(
      [at(today, 23), at(addDays(today, 1), 5)].map(x => x.toString()),
    );
    expect(result.notifications.every(x => x.isSpreadInEventSet)).toBe(true);
  });

  it.each([1, 2])(
    'notifies once a day when daily windows with lengthDays %i overlap',
    lengthDays => {
      const event = getEmptyEvent();
      event.availability.availabilityType = AvailabilityType.ScheduledAccess;
      event.availability.periodicityType = PeriodicityType.Daily;
      event.availability.timeFrom = { hours: 9, minutes: 0 };
      event.availability.timeTo = { hours: 17, minutes: 0 };
      event.availability.lengthDays = lengthDays;
      event.notificationSettings.notifications = [fixedAt(12)];

      const active = build(event, now)
        .notifications.filter(x => x.isActive)
        .map(x => x.scheduledAt);

      expect(new Set(active).size).toBe(active.length);
      expect(active.slice(0, 3)).toEqual(
        [0, 1, 2].map(n => at(addDays(today, n), 12).valueOf()),
      );
    },
  );

  it('keeps the notification for a window opened after the completion', () => {
    // Completed Dec 1 at 10:00, inside the windows of Nov 29, Nov 30 and
    // Dec 1. The one opening Dec 2 is not completed, so Dec 2 still notifies.
    const event = getEmptyEvent();
    event.availability.availabilityType = AvailabilityType.ScheduledAccess;
    event.availability.periodicityType = PeriodicityType.Daily;
    event.availability.timeFrom = { hours: 9, minutes: 0 };
    event.availability.timeTo = { hours: 17, minutes: 0 };
    event.availability.lengthDays = 2;
    event.notificationSettings.notifications = [fixedAt(12)];

    const result = build(event, at(today, 11), at(today, 10));

    const active = result.notifications
      .filter(x => x.isActive)
      .map(x => new Date(x.scheduledAt).toString());
    expect(active[0]).toBe(at(addDays(today, 1), 12).toString());
    expect(active).not.toContain(at(today, 12).toString());
  });

  it('reminds for the next window of a rule that last opened 80 days ago', () => {
    // Every 90 days from Sep 12: the next open is Dec 11, inside the two
    // weeks that are scheduled ahead.
    const event = getEmptyEvent();
    event.availability.availabilityType = AvailabilityType.ScheduledAccess;
    event.availability.periodicityType = PeriodicityType.Daily;
    event.availability.timeFrom = { hours: 9, minutes: 0 };
    event.availability.timeTo = { hours: 17, minutes: 0 };
    event.availability.interval = 90;
    event.availability.startDate = addDays(today, -80);
    event.notificationSettings.reminder = {
      activityIncomplete: 0,
      reminderTime: { hours: 10, minutes: 0 },
    };

    const result = build(event, now);

    expect(
      result.notifications.map(x => [
        x.type,
        new Date(x.scheduledAt).toString(),
        x.isActive,
      ]),
    ).toEqual([
      [NotificationType.Reminder, at(addDays(today, 10), 10).toString(), true],
    ]);
  });

  it.each([
    [false, [18, 24 + 8, 24 + 18]], // opens at 09:00, so 08:00 waits a day
    [true, [8, 18, 24 + 8]], // opens at 00:00
  ])(
    'waits for an always-available event to open on its start date (early access %s)',
    (early, expectedHours) => {
      const startDate = addDays(today, 1); // Wed 2026-12-02
      const event = getEmptyEvent();
      event.availability.availabilityType = AvailabilityType.AlwaysAvailable;
      event.availability.periodicityType = PeriodicityType.Always;
      event.availability.timeFrom = { hours: 9, minutes: 0 };
      event.availability.timeTo = null;
      event.availability.startDate = startDate;
      event.availability.allowAccessBeforeFromTime = early;
      event.notificationSettings.notifications = [fixedAt(8), fixedAt(18)];

      const active = build(event, now)
        .notifications.filter(x => x.isActive)
        .map(x => x.scheduledAt);

      expect(active.slice(0, 3)).toEqual(
        expectedHours.map(hours => at(startDate, hours).valueOf()),
      );
    },
  );
});
