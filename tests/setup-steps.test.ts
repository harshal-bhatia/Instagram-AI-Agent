import { describe, expect, it, vi } from "vitest";

vi.mock("@/components/admin/admin-only", () => ({ AdminDetail: () => null }));

import { setupSteps } from "@/app/(dashboard)/dashboard/setup-guide";

const none = {
  instagram: false,
  brand: false,
  facts: false,
  firstReply: false,
};

describe("setupSteps", () => {
  it("starts with Instagram and marks what's done", () => {
    const steps = setupSteps({ ...none, instagram: true, canConnect: true });
    expect(steps.map((step) => step.done)).toEqual([true, false, false, false]);
    expect(steps[0]!.action?.href).toBe("/api/instagram/connect");
  });

  it("offers no button for connecting until the server can do it", () => {
    const steps = setupSteps({ ...none, canConnect: false });
    expect(steps[0]!.action).toBeNull();
    // The next step that can be taken is still offered.
    expect(steps.find((s) => !s.done && s.action)?.title).toBe(
      "Introduce your brand",
    );
    expect(steps[0]!.description).not.toMatch(/INSTAGRAM_|\.env/);
  });
});
