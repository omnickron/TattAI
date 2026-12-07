import { describe, expect, it } from "vitest";
import { backToBackStarts } from "./compact";
import type { FairnessMember } from "./fairness";

const t = (hhmm: string) => new Date(`2026-12-10T${hhmm}:00Z`);
const slot = (hhmm: string, ids: string[], minutes = 30) => ({
  start: t(hhmm),
  tattooers: ids.map((tattooerId) => ({
    tattooerId,
    end: new Date(t(hhmm).getTime() + minutes * 60_000),
  })),
});
const member = (id: string, weight: number, count = 0): FairnessMember => ({
  tattooerId: id,
  weight,
  count,
  lastConsultationAt: null,
});

describe("back-to-back times (compact days)", () => {
  it("marks times right after and right before an existing appointment", () => {
    const starts = backToBackStarts({
      slots: ["10:00", "11:00", "12:00", "13:30", "15:00"].map((h) => slot(h, ["a"])),
      members: [member("a", 1)],
      booked: new Map([["a", [{ start: t("12:30"), end: t("13:00") }]]]),
      bufferMinutes: new Map([["a", 0]]),
    });
    // 12:00–12:30 ends where the appointment starts; 13:00 is taken, 13:30 is 30 min later
    expect([...starts]).toEqual([t("12:00").getTime()]);
  });

  it("counts the buffer as still adjacent", () => {
    const starts = backToBackStarts({
      slots: [slot("13:15", ["a"]), slot("13:30", ["a"])],
      members: [member("a", 1)],
      booked: new Map([["a", [{ start: t("12:30"), end: t("13:00") }]]]),
      bufferMinutes: new Map([["a", 15]]),
    });
    expect([...starts]).toEqual([t("13:15").getTime()]);
  });

  it("only for the person the fair distribution would pick", () => {
    // b is behind its share and gets the time – the adjacent appointment belongs to a
    const input = {
      slots: [slot("13:00", ["a", "b"])],
      members: [member("a", 1, 5), member("b", 1, 0)],
      booked: new Map([["a", [{ start: t("12:30"), end: t("13:00") }]]]),
      bufferMinutes: new Map<string, number>(),
    };
    expect(backToBackStarts(input).size).toBe(0);
    // Now b has the appointment before → preferred
    input.booked = new Map([["b", [{ start: t("12:30"), end: t("13:00") }]]]);
    expect([...backToBackStarts(input)]).toEqual([t("13:00").getTime()]);
  });
});
