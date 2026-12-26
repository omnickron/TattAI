import { describe, expect, it } from "vitest";
import { answerText, checkAnswers, checkFormFields, DEFAULT_FIELDS, parseFields } from "./form";

const sig = "data:image/png;base64,iVBORw0KGgo=";

describe("consent form", () => {
  it("accepts the default form and rejects empty blocks and duplicate ids", () => {
    expect(checkFormFields(DEFAULT_FIELDS).ok).toBe(true);
    expect(checkFormFields([{ id: "a", type: "text", label: "", required: false }]).ok).toBe(false);
    const f = { id: "a", type: "input", label: "Name", required: true };
    expect(checkFormFields([f, f]).ok).toBe(false);
    expect(parseFields([{ id: "x", type: "unknown", label: "?" }, f])).toHaveLength(1);
  });

  it("checks required answers, dates, yes/no and the signature", () => {
    const ok = {
      name: "Lena Berg",
      address: "Hauptstr. 1\n12345 Berlin",
      birthdate: "1995-04-12",
      health: "no",
      signature: sig,
    };
    const r = checkAnswers(DEFAULT_FIELDS, ok);
    expect(r).toMatchObject({ ok: true, signature: sig });
    expect(checkAnswers(DEFAULT_FIELDS, { ...ok, name: " " }).ok).toBe(false);
    expect(checkAnswers(DEFAULT_FIELDS, { ...ok, birthdate: "12.04.1995" }).ok).toBe(false);
    expect(checkAnswers(DEFAULT_FIELDS, { ...ok, health: "maybe" }).ok).toBe(false);
    expect(checkAnswers(DEFAULT_FIELDS, { ...ok, signature: "" })).toMatchObject({
      ok: false,
      message: "Bitte unterschreibe das Formular.",
    });
    if (r.ok) {
      expect(answerText(DEFAULT_FIELDS[3], r.answers)).toBe("12.04.1995");
      expect(answerText(DEFAULT_FIELDS[4], r.answers)).toBe("Nein");
    }
  });
});
