import { describe, expect, it } from "vitest";

import { searchPattern } from "@/lib/search";
import {
  formatDateTime,
  formatDuration,
  formatRelative,
  isValidTimeZone,
  listTimeZones,
  replyWindowLabel,
  replyWindowUrgent,
} from "@/lib/time";

const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const now = Date.parse("2026-12-14T10:00:00Z");
const ago = (ms: number) => new Date(now - ms).toISOString();
const ahead = (ms: number) => new Date(now + ms).toISOString();

describe("time formatting", () => {
  it("shows times in the owner's time zone", () => {
    const iso = "2026-12-14T10:00:00Z";
    expect(formatDateTime(iso, "Asia/Kolkata")).toMatch(/14 Dec.*3:30\spm/);
    expect(formatDateTime(iso, "UTC")).toMatch(/14 Dec.*10:00\sam/);
  });

  it("falls back to UTC for an unknown time zone", () => {
    expect(isValidTimeZone("Mars/Base")).toBe(false);
    expect(formatDateTime("2026-12-14T10:00:00Z", "Mars/Base")).toMatch(
      /10:00\sam/,
    );
  });

  it("lists time zones, including UTC", () => {
    const zones = listTimeZones();
    expect(zones).toContain("UTC");
    expect(zones).toContain("Asia/Kolkata");
  });

  it("says how long ago, for the last day", () => {
    expect(formatRelative(ago(20 * 1000), now)).toBe("just now");
    expect(formatRelative(ago(5 * MIN), now)).toBe("5 min ago");
    expect(formatRelative(ago(3 * HOUR + 10 * MIN), now)).toBe("3 h ago");
    expect(formatRelative(ago(30 * HOUR), now)).toBeNull();
  });

  it("counts down Instagram's reply window", () => {
    expect(replyWindowLabel(ahead(5 * HOUR), now)).toBe("Reply within 5 h");
    expect(replyWindowLabel(ahead(20 * MIN), now)).toBe("Reply within 20 min");
    expect(replyWindowLabel(ahead(5 * 24 * HOUR), now)).toBe(
      "Reply within 5 days",
    );
    expect(replyWindowLabel(ago(1), now)).toBe(
      "Instagram's reply window has closed",
    );
    expect(replyWindowUrgent(ahead(90 * MIN), now)).toBe(true);
    expect(replyWindowUrgent(ahead(5 * HOUR), now)).toBe(false);
  });

  it("formats durations", () => {
    expect(formatDuration(40 * 1000)).toBe("40 s");
    expect(formatDuration(6 * MIN)).toBe("6 min");
    expect(formatDuration(2 * HOUR + 10 * MIN)).toBe("2 h 10 min");
    expect(formatDuration(3 * HOUR)).toBe("3 h");
  });
});

describe("searchPattern", () => {
  it("wraps words for ILIKE", () => {
    expect(searchPattern("blue mug")).toBe("%blue mug%");
  });

  it("drops characters that would break the filter", () => {
    expect(searchPattern('a,b(c)%_"*\\')).toBe("%a b c%");
    expect(searchPattern(" ,,, ")).toBeNull();
  });

  it("ignores a leading @ on usernames", () => {
    expect(searchPattern("@test.customer")).toBe("%test.customer%");
  });
});
