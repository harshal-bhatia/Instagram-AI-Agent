import { describe, expect, it } from "vitest";

import { isAdminEmail } from "@/lib/auth/admin";
import { customerName } from "@/lib/customer";
import { authProblem, sendProblem } from "@/lib/friendly-errors";

describe("isAdminEmail", () => {
  it("matches the address whatever its case", () => {
    expect(isAdminEmail("Owner@Shop.com", " owner@shop.com ")).toBe(true);
  });

  it("is never true without ADMIN_EMAIL, or for anyone else", () => {
    expect(isAdminEmail("", undefined)).toBe(false);
    expect(isAdminEmail("", "")).toBe(false);
    expect(isAdminEmail(undefined, undefined)).toBe(false);
    expect(isAdminEmail("owner@shop.com", undefined)).toBe(false);
    expect(isAdminEmail("owner@shop.com.evil.com", "owner@shop.com")).toBe(
      false,
    );
  });
});

describe("sendProblem", () => {
  it("asks for a new connection when Instagram access is gone", () => {
    const problem = sendProblem(
      "Instagram said: Error validating access token: Session has expired",
    );
    expect(problem.reconnect).toBe(true);
    expect(problem.text).not.toMatch(/token|session/i);
  });

  it("explains the 24-hour limit", () => {
    const problem = sendProblem(
      "This message is sent outside of allowed window.",
    );
    expect(problem).toMatchObject({ reconnect: false });
    expect(problem.text).toContain("24 hours");
  });

  it("never repeats an error it doesn't know", () => {
    expect(sendProblem("HTTP 500: upstream_timeout").text).not.toMatch(
      /500|upstream/,
    );
    expect(sendProblem(null).text).toContain("wasn't sent");
  });
});

describe("authProblem", () => {
  it("says what to do, and falls back to plain words", () => {
    expect(authProblem("email_not_confirmed")).toContain("Confirm your email");
    expect(authProblem("unexpected_failure")).not.toContain("unexpected");
    expect(authProblem(undefined)).toContain("try again");
  });
});

describe("customerName", () => {
  it("uses the username, or the end of the ID", () => {
    expect(customerName("priya", "178414000012345")).toBe("@priya");
    expect(customerName(null, "178414000012345")).toBe("Customer 2345");
    expect(customerName(null, "")).toBe("A customer");
  });
});
