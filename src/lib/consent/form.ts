/**
 * Online consent form (decision of 26.12.2026): the studio builds its own form from blocks.
 * Pure helpers (types, parsing, validation of the customer's answers); tested in form.test.ts.
 */
import { z } from "zod";

export const CONSENT_FIELD_TYPES = ["text", "input", "date", "yesno", "signature"] as const;
export type ConsentFieldType = (typeof CONSENT_FIELD_TYPES)[number];

export const FIELD_TYPE_LABELS: Record<ConsentFieldType, string> = {
  text: "Textabsatz",
  input: "Eingabefeld",
  date: "Datum",
  yesno: "Ja/Nein-Frage",
  signature: "Unterschrift",
};

export interface ConsentField {
  id: string;
  type: ConsentFieldType;
  /** Paragraph text for "text", otherwise the label/question */
  label: string;
  required: boolean;
  /** Input field: several lines (e.g. address) */
  multiline?: boolean;
}

export type ConsentAnswers = Record<string, string>;

const fieldSchema = z.object({
  id: z.string().regex(/^[a-z0-9_-]{1,40}$/i),
  type: z.enum(CONSENT_FIELD_TYPES),
  label: z.string().trim().max(5000),
  required: z.boolean().default(false),
  multiline: z.boolean().optional(),
});

export const MAX_FIELDS = 80;

/** Fields as stored (invalid entries are dropped, so an old row never breaks the page). */
export function parseFields(raw: unknown): ConsentField[] {
  if (!Array.isArray(raw)) return [];
  const out: ConsentField[] = [];
  for (const f of raw.slice(0, MAX_FIELDS)) {
    const r = fieldSchema.safeParse(f);
    if (r.success && (r.data.label || r.data.type === "signature")) out.push(r.data);
  }
  return out;
}

/** Validates the builder's input; returns a problem in German or the clean fields. */
export function checkFormFields(
  raw: unknown,
): { ok: true; fields: ConsentField[] } | { ok: false; message: string } {
  if (!Array.isArray(raw)) return { ok: false, message: "Ungültiges Formular." };
  if (raw.length > MAX_FIELDS) return { ok: false, message: `Höchstens ${MAX_FIELDS} Bausteine.` };
  const fields: ConsentField[] = [];
  const ids = new Set<string>();
  for (const f of raw) {
    const r = fieldSchema.safeParse(f);
    if (!r.success) return { ok: false, message: "Ein Baustein ist ungültig." };
    if (ids.has(r.data.id)) return { ok: false, message: "Doppelte Baustein-Kennung." };
    ids.add(r.data.id);
    if (r.data.type !== "signature" && !r.data.label)
      return {
        ok: false,
        message: `Bitte fülle alle Bausteine aus (${FIELD_TYPE_LABELS[r.data.type]} ist leer).`,
      };
    fields.push({
      ...r.data,
      required: r.data.type === "text" ? false : r.data.required,
      multiline: r.data.type === "input" ? Boolean(r.data.multiline) : undefined,
    });
  }
  return { ok: true, fields };
}

/** Starting point until the studio enters its own texts. */
export const DEFAULT_FIELDS: ConsentField[] = [
  {
    id: "intro",
    type: "text",
    label:
      "Bitte fülle dieses Formular vor deinem Termin aus. Deine Angaben behandeln wir vertraulich.",
    required: false,
  },
  { id: "name", type: "input", label: "Vor- und Nachname", required: true },
  { id: "address", type: "input", label: "Adresse", required: true, multiline: true },
  { id: "birthdate", type: "date", label: "Geburtsdatum", required: true },
  { id: "health", type: "yesno", label: "Hast du Allergien oder Vorerkrankungen?", required: true },
  { id: "signature", type: "signature", label: "Unterschrift", required: true },
];

const SIGNATURE_PREFIX = "data:image/png;base64,";
/** ~300 KB of PNG is plenty for a signature drawn on a phone */
export const MAX_SIGNATURE_LENGTH = 400_000;

/** Checks the customer's answers against the form; returns the clean answers. */
export function checkAnswers(
  fields: ConsentField[],
  input: Record<string, string>,
):
  { ok: true; answers: ConsentAnswers; signature: string | null } | { ok: false; message: string } {
  const answers: ConsentAnswers = {};
  let signature: string | null = null;
  for (const f of fields) {
    if (f.type === "text") continue;
    const v = (input[f.id] ?? "").trim();
    const name = f.label || FIELD_TYPE_LABELS[f.type];
    if (!v) {
      if (f.required)
        return {
          ok: false,
          message:
            f.type === "signature"
              ? "Bitte unterschreibe das Formular."
              : `Bitte fülle „${name}“ aus.`,
        };
      continue;
    }
    if (f.type === "input") answers[f.id] = v.slice(0, f.multiline ? 2000 : 300);
    else if (f.type === "date") {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(v)))
        return { ok: false, message: `„${name}“ ist kein gültiges Datum.` };
      answers[f.id] = v;
    } else if (f.type === "yesno") {
      if (v !== "yes" && v !== "no") return { ok: false, message: `Bitte beantworte „${name}“.` };
      answers[f.id] = v;
    } else if (f.type === "signature") {
      if (!v.startsWith(SIGNATURE_PREFIX) || v.length > MAX_SIGNATURE_LENGTH)
        return { ok: false, message: "Die Unterschrift konnte nicht gelesen werden." };
      signature = v;
      answers[f.id] = "signed";
    }
  }
  return { ok: true, answers, signature };
}

/** Readable answer for the record view. */
export function answerText(f: ConsentField, answers: ConsentAnswers): string {
  const v = answers[f.id];
  if (!v) return "–";
  if (f.type === "yesno") return v === "yes" ? "Ja" : "Nein";
  if (f.type === "date") {
    const [y, m, d] = v.split("-");
    return `${d}.${m}.${y}`;
  }
  return v;
}
