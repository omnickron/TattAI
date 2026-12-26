"use client";

import { useState, useTransition } from "react";
import { ConsentFields } from "@/components/consent/consent-fields";
import { Button, Card, CardTitle, Input, Textarea } from "@/components/ui";
import {
  CONSENT_FIELD_TYPES,
  FIELD_TYPE_LABELS,
  type ConsentField,
  type ConsentFieldType,
} from "@/lib/consent/form";
import { saveConsentFormAction } from "./actions";

const newId = () => Math.random().toString(36).slice(2, 10);

const PLACEHOLDER: Record<ConsentFieldType, string> = {
  text: "Text, z. B. Hinweise zur Pflege oder rechtliche Erklärung …",
  input: "Beschriftung, z. B. Vor- und Nachname",
  date: "Beschriftung, z. B. Geburtsdatum",
  yesno: "Frage, z. B. Bist du schwanger oder stillst du?",
  signature: "Beschriftung, z. B. Unterschrift",
};

export function ConsentBuilder({
  initialTitle,
  initialFields,
  initialMessage,
  saved,
}: {
  initialTitle: string;
  initialFields: ConsentField[];
  initialMessage: string;
  saved: boolean;
}) {
  const [messageText, setMessageText] = useState(initialMessage);
  const [title, setTitle] = useState(initialTitle);
  const [fields, setFields] = useState(initialFields);
  const [state, setState] = useState<{ ok: boolean; message: string } | null>(
    saved ? null : { ok: true, message: "Vorlage – passe die Texte an und speichere." },
  );
  const [pending, start] = useTransition();

  const update = (i: number, patch: Partial<ConsentField>) =>
    setFields((fs) => fs.map((f, j) => (j === i ? { ...f, ...patch } : f)));
  const move = (i: number, d: number) =>
    setFields((fs) => {
      const j = i + d;
      if (j < 0 || j >= fs.length) return fs;
      const next = [...fs];
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });
  const add = (type: ConsentFieldType) =>
    setFields((fs) => [
      ...fs,
      {
        id: newId(),
        type,
        label: type === "signature" ? "Unterschrift" : "",
        required: type !== "text",
      },
    ]);

  const save = () =>
    start(async () => setState(await saveConsentFormAction({ title, fields, messageText })));

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <div className="space-y-3">
        <Card>
          <label className="block text-sm font-medium">
            Überschrift
            <Input value={title} onChange={(e) => setTitle(e.target.value)} className="mt-1" />
          </label>
        </Card>
        {fields.map((f, i) => (
          <Card key={f.id} className="space-y-2">
            <div className="flex items-center justify-between gap-2 text-sm">
              <span className="font-medium">{FIELD_TYPE_LABELS[f.type]}</span>
              <span className="flex gap-1">
                <Button
                  type="button"
                  variant="ghost"
                  aria-label="Nach oben"
                  onClick={() => move(i, -1)}
                  disabled={i === 0}
                >
                  ↑
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  aria-label="Nach unten"
                  onClick={() => move(i, 1)}
                  disabled={i === fields.length - 1}
                >
                  ↓
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  aria-label="Entfernen"
                  onClick={() => setFields((fs) => fs.filter((_, j) => j !== i))}
                >
                  ✕
                </Button>
              </span>
            </div>
            {f.type === "text" ? (
              <Textarea
                rows={4}
                value={f.label}
                placeholder={PLACEHOLDER.text}
                onChange={(e) => update(i, { label: e.target.value })}
              />
            ) : (
              <Input
                value={f.label}
                placeholder={PLACEHOLDER[f.type]}
                onChange={(e) => update(i, { label: e.target.value })}
              />
            )}
            {f.type !== "text" && (
              <div className="flex flex-wrap gap-4 text-sm">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={f.required}
                    onChange={(e) => update(i, { required: e.target.checked })}
                  />
                  Pflichtfeld
                </label>
                {f.type === "input" && (
                  <label className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={Boolean(f.multiline)}
                      onChange={(e) => update(i, { multiline: e.target.checked })}
                    />
                    mehrzeilig (z. B. Adresse)
                  </label>
                )}
              </div>
            )}
          </Card>
        ))}
        <Card>
          <CardTitle>Baustein hinzufügen</CardTitle>
          <div className="flex flex-wrap gap-2">
            {CONSENT_FIELD_TYPES.map((t) => (
              <Button key={t} type="button" variant="secondary" onClick={() => add(t)}>
                + {FIELD_TYPE_LABELS[t]}
              </Button>
            ))}
          </div>
        </Card>
        <Card>
          <CardTitle>WhatsApp-Nachricht mit dem Link</CardTitle>
          <p className="mb-2 text-sm text-ink-soft">
            Geht beim Knopf „Einverständniserklärung senden“ am Kontakt raus, wenn der Kunde in den
            letzten 24 Stunden geschrieben hat. Platzhalter: {"{{Vorname}}"}, {"{{TattooDatum}}"},{" "}
            {"{{TattooUhrzeit}}"}, {"{{Tätowierer}}"}, {"{{Studio}}"} und {"{{Link}}"}. Sonst nutzt
            NEEDL die genehmigte Vorlage „Einverständniserklärung“ (WhatsApp → Vorlagen).
          </p>
          <Textarea rows={5} value={messageText} onChange={(e) => setMessageText(e.target.value)} />
        </Card>
        <div className="sticky bottom-3 flex items-center gap-3 rounded-xl border border-line bg-surface p-3 shadow-sm">
          <Button type="button" onClick={save} disabled={pending}>
            {pending ? "Speichert …" : "Speichern"}
          </Button>
          {state && (
            <span
              role="status"
              className={state.ok ? "text-sm text-ink-soft" : "text-sm text-red-600"}
            >
              {state.message}
            </span>
          )}
        </div>
      </div>
      <Card className="h-fit lg:sticky lg:top-4">
        <CardTitle>Vorschau</CardTitle>
        <div className="rounded-xl bg-white p-5 text-neutral-900">
          <h2 className="mb-4 text-lg font-semibold">{title}</h2>
          <ConsentFields fields={fields.filter((f) => f.label || f.type === "signature")} preview />
        </div>
      </Card>
    </div>
  );
}
