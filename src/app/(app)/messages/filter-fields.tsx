import { Field, Input, Select } from "@/components/ui";
import type { GroupFilter } from "@/lib/messages/groups";

/** Filter fields of an automatic group (names "filter_*", read by the group actions). */
export function FilterFields({
  filter = {},
  tattooers,
  campaigns,
}: {
  filter?: GroupFilter;
  tattooers: { id: string; name: string }[];
  campaigns: { id: string; name: string }[];
}) {
  const more = new Set(filter.moreTattoos ?? []);
  return (
    <div className="space-y-4">
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="filter_customers" defaultChecked={filter.customersOnly} />
        Nur Kunden (waren bei mindestens einem Tattoo-Termin)
      </label>
      <fieldset className="space-y-1.5">
        <legend className="text-sm font-medium">Interesse an weiteren Tattoos</legend>
        <div className="flex flex-wrap gap-4 text-sm">
          {(
            [
              ["YES", "Ja, will mehr"],
              ["MAYBE", "Vielleicht"],
              ["NO", "Eher nicht"],
            ] as const
          ).map(([value, label]) => (
            <label key={value} className="flex items-center gap-2">
              <input
                type="checkbox"
                name="filter_more"
                value={value}
                defaultChecked={more.has(value)}
              />
              {label}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Stil enthält" htmlFor="filter_style">
          <Input
            id="filter_style"
            name="filter_style"
            defaultValue={filter.style ?? ""}
            placeholder="z. B. Fineline"
            maxLength={100}
          />
        </Field>
        <Field label="Tattoo bei" htmlFor="filter_tattooer">
          <Select
            id="filter_tattooer"
            name="filter_tattooer"
            defaultValue={filter.tattooerId ?? ""}
          >
            <option value="">egal</option>
            {tattooers.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Kampagne" htmlFor="filter_campaign">
          <Select
            id="filter_campaign"
            name="filter_campaign"
            defaultValue={filter.campaignId ?? ""}
          >
            <option value="">egal</option>
            {campaigns.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field
          label="Letztes Tattoo vor mindestens … Tagen"
          htmlFor="filter_days"
          hint="Und kein weiteres geplant."
        >
          <Input
            id="filter_days"
            name="filter_days"
            type="number"
            min={1}
            max={3650}
            defaultValue={filter.lastSessionDaysMin ?? ""}
          />
        </Field>
      </div>
    </div>
  );
}
