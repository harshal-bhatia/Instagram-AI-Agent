export type QuietHours = {
  start: string | null;
  end: string | null;
  timeZone: string;
};

export type QuietPeriod = { start: Date; end: Date };

const MINUTE = 60 * 1000;
const DAY_MINUTES = 24 * 60;

const TIME = /^([01]\d|2[0-3]):([0-5]\d)(?::\d\d(?:\.\d+)?)?$/;

export function parseTime(value: unknown): number | null {
  const match = typeof value === "string" ? TIME.exec(value) : null;
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

const mod = (n: number) => ((n % DAY_MINUTES) + DAY_MINUTES) % DAY_MINUTES;

function localMinutes(date: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone,
  }).formatToParts(date);
  const part = (type: string) =>
    Number(parts.find((p) => p.type === type)?.value);
  return part("hour") * 60 + part("minute");
}

function settle(guess: Date, target: number, timeZone: string): Date {
  const off = mod(target - localMinutes(guess, timeZone));
  const shift = off > DAY_MINUTES / 2 ? off - DAY_MINUTES : off;
  return new Date(guess.getTime() + shift * MINUTE);
}

export function quietPeriod(now: Date, hours: QuietHours): QuietPeriod | null {
  const start = parseTime(hours.start);
  const end = parseTime(hours.end);
  if (start === null || end === null || start === end) return null;

  const current = localMinutes(now, hours.timeZone);
  const sinceStart = mod(current - start);
  // Counting from the start also handles ranges that pass midnight.
  if (sinceStart >= mod(end - start)) return null;

  const minute = Math.floor(now.getTime() / MINUTE) * MINUTE;
  return {
    start: settle(
      new Date(minute - sinceStart * MINUTE),
      start,
      hours.timeZone,
    ),
    end: settle(
      new Date(minute + mod(end - current) * MINUTE),
      end,
      hours.timeZone,
    ),
  };
}
