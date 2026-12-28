import { describe, expect, it } from "vitest";

import { parseTime, quietPeriod } from "@/server/notifications/quiet-hours";

const india = { start: "22:00:00", end: "08:00:00", timeZone: "Asia/Kolkata" };
const at = (iso: string, hours = india) => {
  const period = quietPeriod(new Date(iso), hours);
  return period && [period.start.toISOString(), period.end.toISOString()];
};

describe("quiet hours", () => {
  it("are off until both times are set", () => {
    const now = new Date("2026-12-17T20:00:00Z");
    expect(quietPeriod(now, { ...india, start: null, end: null })).toBeNull();
    expect(quietPeriod(now, { ...india, end: null })).toBeNull();
    expect(quietPeriod(now, { ...india, end: "22:00" })).toBeNull();
  });

  it("cover the night on both sides of midnight, in the owner's time zone", () => {
    const night = ["2026-12-17T16:30:00.000Z", "2026-12-18T02:30:00.000Z"];
    expect(at("2026-12-17T17:00:40Z")).toEqual(night); // 10:30 PM
    expect(at("2026-12-17T21:30:00Z")).toEqual(night); // 3:00 AM
  });

  it("start on time and end on time", () => {
    expect(at("2026-12-17T16:29:59Z")).toBeNull(); // 9:59 PM
    expect(at("2026-12-17T16:30:00Z")).not.toBeNull(); // 10:00 PM
    expect(at("2026-12-18T02:29:59Z")).not.toBeNull(); // 7:59 AM
    expect(at("2026-12-18T02:30:00Z")).toBeNull(); // 8:00 AM
  });

  it("work within one day", () => {
    const lunch = { start: "13:00", end: "14:00", timeZone: "UTC" };
    expect(at("2026-12-17T13:30:00Z", lunch)).toEqual([
      "2026-12-17T13:00:00.000Z",
      "2026-12-17T14:00:00.000Z",
    ]);
    expect(at("2026-12-17T12:00:00Z", lunch)).toBeNull();
  });

  it("end at the right local time when the clocks change overnight", () => {
    const newYork = { ...india, timeZone: "America/New_York" };
    // Clocks go forward at 2 AM on 8 March 2026: 8 AM is then UTC-4.
    expect(at("2026-03-08T04:00:00Z", newYork)).toEqual([
      "2026-03-08T03:00:00.000Z",
      "2026-03-08T12:00:00.000Z",
    ]);
    // And back at 2 AM on 1 November 2026: 8 AM is then UTC-5.
    expect(at("2026-11-01T03:00:00Z", newYork)).toEqual([
      "2026-11-01T02:00:00.000Z",
      "2026-11-01T13:00:00.000Z",
    ]);
  });

  it("only accept real times", () => {
    expect(parseTime("08:05")).toBe(485);
    expect(parseTime("23:59:00")).toBe(1439);
    for (const bad of ["24:00", "8:00", "", "12:60", null, 5]) {
      expect(parseTime(bad)).toBeNull();
    }
  });
});
