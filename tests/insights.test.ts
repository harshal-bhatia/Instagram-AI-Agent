import { describe, expect, it } from "vitest";

import { axisTicks } from "@/lib/chart";
import {
  autoSendSuggestions,
  bucketDays,
  busiestHours,
  comparison,
  parsePeriod,
  percent,
  type Insights,
} from "@/server/insights/report";

const day = (i: number) =>
  new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10);
const days = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ day: day(i), dms: 1, comments: 2 }));

describe("bucketDays", () => {
  it("keeps one bar per day for a month", () => {
    const buckets = bucketDays(days(30));
    expect(buckets).toHaveLength(30);
    expect(buckets[0]).toEqual({
      from: day(0),
      to: day(0),
      dms: 1,
      comments: 2,
    });
  });

  it("groups longer periods into weeks that end today", () => {
    const buckets = bucketDays(days(90));
    expect(buckets).toHaveLength(13);
    expect(buckets.at(-1)).toEqual({
      from: day(83),
      to: day(89),
      dms: 7,
      comments: 14,
    });
    // The first bar holds what's left over, and nothing is lost.
    expect(buckets[0]!.dms).toBe(6);
    expect(buckets.reduce((sum, b) => sum + b.dms, 0)).toBe(90);
  });
});

describe("comparison", () => {
  const compare = (messages: number, previousMessages: number) =>
    comparison({ messages, previousMessages } as Insights, 30);

  it("says how much changed", () => {
    expect(compare(120, 100)).toBe("20% more than the 30 days before");
    expect(compare(75, 100)).toBe("25% less than the 30 days before");
    expect(compare(100, 100)).toBe("Same as the 30 days before");
  });

  it("stays quiet when there's too little to compare", () => {
    expect(compare(50, 0)).toBeNull();
    expect(compare(9, 3)).toBeNull();
  });
});

describe("autoSendSuggestions", () => {
  const options = { allowed: ["price_question", "shipping"], alreadyOn: [] };
  const intent = (
    name: string,
    asWritten: number,
    edited = 0,
    rejected = 0,
  ) => ({
    intent: name,
    total: asWritten + edited + rejected,
    asWritten,
    edited,
    rejected,
  });

  it("suggests what the owner nearly always sends unchanged", () => {
    expect(
      autoSendSuggestions([intent("price_question", 18, 1, 1)], options),
    ).toHaveLength(1);
  });

  it("never suggests risky kinds, ones already on, or on thin evidence", () => {
    const none = (i: ReturnType<typeof intent>, extra = {}) =>
      expect(autoSendSuggestions([i], { ...options, ...extra })).toEqual([]);
    none(intent("complaint", 50));
    none(intent("shipping", 9));
    none(intent("shipping", 17, 3));
    none(intent("shipping", 50), { alreadyOn: ["shipping"] });
  });
});

describe("busiestHours", () => {
  it("finds the busiest three hours, also across midnight", () => {
    const hours = Array<number>(24).fill(0);
    hours[23] = 10;
    hours[0] = 12;
    hours[1] = 8;
    expect(busiestHours(hours)).toEqual({ from: 23, to: 2 });
  });

  it("needs enough messages to call it a pattern", () => {
    const hours = Array<number>(24).fill(0);
    hours[9] = 19;
    expect(busiestHours(hours)).toBeNull();
  });
});

describe("small helpers", () => {
  it("accepts only the periods on offer", () => {
    expect(parsePeriod("7")).toBe(7);
    expect(parsePeriod("365")).toBe(30);
    expect(parsePeriod(undefined)).toBe(30);
    expect(parsePeriod(["7", "90"])).toBe(30);
  });

  it("doesn't divide by zero", () => {
    expect(percent(0, 0)).toBeNull();
    expect(percent(1, 3)).toBe(33);
  });

  it("picks round axis numbers that fit the tallest column", () => {
    expect(axisTicks(1)).toEqual([0, 1, 2]);
    expect(axisTicks(7)).toEqual([0, 5, 10]);
    expect(axisTicks(40)).toEqual([0, 20, 40]);
    expect(axisTicks(41)).toEqual([0, 50, 100]);
  });
});
