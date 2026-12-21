"use client";

import { startTransition, useActionState, useRef, useState } from "react";
import { Button, Input, Select, TimeSelect } from "@/components/ui";
import type { ActionState } from "@/lib/action-state";

/** Book a consultation right from the call list (reached on the phone). */
export function BookFromCall({
  action,
  tattooers,
  modes,
  today,
}: {
  action: (prev: ActionState, formData: FormData) => Promise<ActionState>;
  tattooers: Array<{ id: string; name: string }>;
  modes: Array<{ value: string; label: string }>;
  today: string;
}) {
  const [open, setOpen] = useState(false);
  const [state, formAction, pending] = useActionState(action, null);
  const formRef = useRef<HTMLFormElement>(null);
  const submit = (force: boolean) => {
    if (!formRef.current) return;
    const data = new FormData(formRef.current);
    if (force) data.set("force", "1");
    startTransition(() => formAction(data));
  };

  if (state?.ok)
    return (
      <p
        role="status"
        className="mt-3 rounded-lg bg-emerald-50 p-2 text-sm text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200"
      >
        ✅ {state.message}
      </p>
    );
  if (!open)
    return (
      <Button type="button" className="mt-3" onClick={() => setOpen(true)}>
        Erreicht + Termin eintragen
      </Button>
    );
  return (
    <form
      ref={formRef}
      className="mt-3 space-y-2 rounded-lg border border-line p-3"
      onSubmit={(e) => {
        e.preventDefault();
        submit(false);
      }}
    >
      <p className="text-sm font-medium">Beratung eintragen</p>
      <div className="grid gap-2 sm:grid-cols-[1fr_auto_1fr_1fr] [&>*]:min-w-0">
        <Input
          type="date"
          name="date"
          defaultValue={today}
          min={today}
          required
          aria-label="Datum"
        />
        <TimeSelect name="start" defaultValue="12:00" required aria-label="Uhrzeit" />
        <Select name="mode" defaultValue={modes[0]?.value} aria-label="Beratungsform">
          {modes.map((m) => (
            <option key={m.value} value={m.value}>
              {m.label}
            </option>
          ))}
        </Select>
        <Select name="tattooerId" defaultValue="" aria-label="Tätowierer">
          <option value="">Automatisch (fair)</option>
          {tattooers.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </Select>
      </div>
      <Input name="note" placeholder="Notiz zum Anruf (optional)" maxLength={500} />
      {state && !state.ok && state.confirm && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-amber-50 p-2 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200"
        >
          <span>{state.message}</span>
          <Button type="button" variant="secondary" disabled={pending} onClick={() => submit(true)}>
            Trotzdem eintragen
          </Button>
        </div>
      )}
      {state && !state.ok && !state.confirm && (
        <p
          role="alert"
          className="rounded-lg bg-red-50 p-2 text-sm text-red-700 dark:bg-red-950 dark:text-red-300"
        >
          {state.message}
        </p>
      )}
      <p className="text-xs text-ink-soft">
        „Automatisch“ verteilt fair unter allen, die zu der Zeit frei sind. Mit einer Person geht
        jede Zeit, auch außerhalb ihrer Beratungszeiten.
      </p>
      <div className="flex gap-2">
        <Button type="submit" disabled={pending}>
          {pending ? "Bucht …" : "Termin buchen"}
        </Button>
        <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
          Abbrechen
        </Button>
      </div>
    </form>
  );
}
