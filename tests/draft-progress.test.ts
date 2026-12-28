import { describe, expect, it } from "vitest";

import { createLatestValueSender } from "@/server/realtime/draft-progress";

const tick = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("createLatestValueSender", () => {
  it("sends the first value straight away", async () => {
    const sent: string[] = [];
    const sender = createLatestValueSender(async (v: string) => {
      sent.push(v);
    }, 50);
    sender.push("Hi");
    await sender.flush();
    expect(sent).toEqual(["Hi"]);
  });

  it("skips values that were replaced before they could be sent", async () => {
    const sent: string[] = [];
    const sender = createLatestValueSender(async (v: string) => {
      sent.push(v);
    }, 40);
    for (const text of ["B", "Bl", "Blu", "Blue", "Blue mug"])
      sender.push(text);
    await sender.flush();
    // The first goes at once; the rest collapse into the newest.
    expect(sent).toEqual(["B", "Blue mug"]);
  });

  it("waits the minimum interval between sends", async () => {
    const times: number[] = [];
    const sender = createLatestValueSender(async () => {
      times.push(Date.now());
    }, 60);
    sender.push(1);
    await tick(5);
    sender.push(2);
    await sender.flush();
    expect(times).toHaveLength(2);
    expect(times[1] - times[0]).toBeGreaterThanOrEqual(55);
  });

  it("sends one at a time, in order, even when sending is slow", async () => {
    const sent: number[] = [];
    let inFlight = 0;
    let maxInFlight = 0;
    const sender = createLatestValueSender(async (v: number) => {
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await tick(15);
      sent.push(v);
      inFlight--;
    }, 0);
    for (let i = 1; i <= 5; i++) {
      sender.push(i);
      await tick(5);
    }
    await sender.flush();
    expect(maxInFlight).toBe(1);
    expect(sent.at(-1)).toBe(5);
    expect([...sent].sort((a, b) => a - b)).toEqual(sent);
  });

  it("starts again after going idle", async () => {
    const sent: string[] = [];
    const sender = createLatestValueSender(async (v: string) => {
      sent.push(v);
    }, 0);
    sender.push("a");
    await sender.flush();
    sender.push("b");
    await sender.flush();
    expect(sent).toEqual(["a", "b"]);
  });
});
