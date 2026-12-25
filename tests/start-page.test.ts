import { describe, expect, it } from "vitest";
import { isStartPage, startPath } from "@/lib/users/start-page";

describe("start page of the app (decision of 25.12.2026)", () => {
  it("opens the overview or the calendar", () => {
    expect(startPath("OVERVIEW")).toBe("/");
    expect(startPath("CALENDAR")).toBe("/calendar");
    expect(startPath(null)).toBe("/");
  });
  it("accepts only known pages", () => {
    expect(isStartPage("CALENDAR")).toBe(true);
    expect(isStartPage("/admin")).toBe(false);
    expect(isStartPage(null)).toBe(false);
  });
});
