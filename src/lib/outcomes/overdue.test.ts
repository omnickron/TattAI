import { describe, expect, it } from "vitest";
import { needsOutcomeReminder } from "./overdue";

const now = new Date("2026-12-26T12:00:00Z");
const daysAgo = (d: number) => new Date(now.getTime() - d * 86_400_000);

describe("reminder for open consultations", () => {
  it("stays quiet with few, recent open consultations", () => {
    expect(needsOutcomeReminder({ count: 0, oldestEndsAt: null }, now)).toBe(false);
    expect(needsOutcomeReminder({ count: 4, oldestEndsAt: daysAgo(6.9) }, now)).toBe(false);
  });
  it("reminds when one is at least 7 days old", () => {
    expect(needsOutcomeReminder({ count: 1, oldestEndsAt: daysAgo(7) }, now)).toBe(true);
  });
  it("reminds with 5 or more open, however recent", () => {
    expect(needsOutcomeReminder({ count: 5, oldestEndsAt: daysAgo(0.1) }, now)).toBe(true);
  });
});
