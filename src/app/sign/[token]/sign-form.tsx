"use client";

import { useActionState } from "react";
import { ConsentFields } from "@/components/consent/consent-fields";
import type { ConsentField } from "@/lib/consent/form";
import { submitConsentAction } from "./actions";

export function SignForm({ token, fields }: { token: string; fields: ConsentField[] }) {
  const [state, action, pending] = useActionState(submitConsentAction.bind(null, token), null);
  if (state?.ok)
    return (
      <div role="status" className="rounded-xl border border-neutral-300 p-5 text-center">
        <p className="font-semibold">Danke, dein Formular ist angekommen!</p>
        <p className="mt-1 text-sm text-neutral-600">Wir freuen uns auf deinen Termin.</p>
      </div>
    );
  return (
    <form action={action} className="space-y-6">
      <ConsentFields fields={fields} />
      {state && !state.ok && (
        <p role="alert" className="text-sm text-red-600">
          {state.message}
        </p>
      )}
      <button
        type="submit"
        disabled={pending}
        className="block w-full rounded-xl bg-neutral-900 px-4 py-3 font-medium text-white disabled:opacity-60"
      >
        {pending ? "Wird gesendet …" : "Verbindlich absenden"}
      </button>
    </form>
  );
}
