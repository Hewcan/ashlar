import { DateTime } from 'luxon';

export interface SprintSchedule {
  timezone: string;
  sprintStartDay: number;
  sprintStartTime: string;
}

export interface SprintWindow {
  startsAt: Date;
  endsAt: Date;
  name: string;
}

/** Last scheduled start at or before the given moment, in local time (so DST is respected). */
function boundary(schedule: SprintSchedule, moment: Date): DateTime {
  const [hour, minute] = schedule.sprintStartTime.split(':').map(Number);
  const local = DateTime.fromJSDate(moment, { zone: schedule.timezone });
  if (!local.isValid) throw new Error(`Invalid time zone "${schedule.timezone}"`);
  const daysBack = (local.weekday - schedule.sprintStartDay + 7) % 7;
  const start = local.minus({ days: daysBack }).set({ hour, minute, second: 0, millisecond: 0 });
  return start.toMillis() > local.toMillis() ? start.minus({ weeks: 1 }) : start;
}

/** The week that contains the given moment. */
export function sprintWindow(schedule: SprintSchedule, moment: Date): SprintWindow {
  const start = boundary(schedule, moment);
  return {
    startsAt: start.toJSDate(),
    endsAt: start.plus({ weeks: 1 }).toJSDate(),
    name: `Sprint ${start.toFormat("kkkk-'W'WW")}`,
  };
}
