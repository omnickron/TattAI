"use client";

import type { ConsentField } from "@/lib/consent/form";
import { SignaturePad } from "./signature-pad";

const box =
  "w-full rounded-xl border border-current/20 bg-transparent px-4 py-3 outline-none focus:border-current/60";

/** The customer's form; in the builder preview all inputs are disabled. */
export function ConsentFields({ fields, preview }: { fields: ConsentField[]; preview?: boolean }) {
  return (
    <div className="space-y-5">
      {fields.map((f) => {
        const label = (
          <span className="mb-1.5 block text-sm font-medium">
            {f.label}
            {f.required && <span className="text-red-500"> *</span>}
          </span>
        );
        switch (f.type) {
          case "text":
            return (
              <p key={f.id} className="whitespace-pre-line text-sm leading-relaxed">
                {f.label}
              </p>
            );
          case "input":
            return (
              <label key={f.id} className="block">
                {label}
                {f.multiline ? (
                  <textarea
                    name={f.id}
                    rows={3}
                    required={f.required}
                    maxLength={2000}
                    disabled={preview}
                    className={box}
                  />
                ) : (
                  <input
                    name={f.id}
                    required={f.required}
                    maxLength={300}
                    disabled={preview}
                    className={box}
                  />
                )}
              </label>
            );
          case "date":
            return (
              <label key={f.id} className="block">
                {label}
                <input
                  name={f.id}
                  type="date"
                  required={f.required}
                  disabled={preview}
                  className={box}
                />
              </label>
            );
          case "yesno":
            return (
              <fieldset key={f.id}>
                <legend className="mb-1.5 text-sm font-medium">
                  {f.label}
                  {f.required && <span className="text-red-500"> *</span>}
                </legend>
                <div className="flex gap-3">
                  {[
                    ["yes", "Ja"],
                    ["no", "Nein"],
                  ].map(([v, l]) => (
                    <label
                      key={v}
                      className="flex flex-1 cursor-pointer items-center justify-center gap-2 rounded-xl border border-current/20 px-4 py-3 has-[:checked]:border-current has-[:checked]:font-semibold"
                    >
                      <input
                        type="radio"
                        name={f.id}
                        value={v}
                        required={f.required}
                        disabled={preview}
                        className="size-4"
                      />
                      {l}
                    </label>
                  ))}
                </div>
              </fieldset>
            );
          case "signature":
            return (
              <div key={f.id}>
                {label}
                <SignaturePad name={f.id} disabled={preview} />
              </div>
            );
        }
      })}
    </div>
  );
}
