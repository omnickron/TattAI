import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import { Button, Card, CardTitle, Textarea } from "@/components/ui";
import { updateCampaignBotNotes } from "../actions";

/** Extra knowledge for the bot in chats of this campaign (studio knowledge stays global). */
export function BotTab({ campaign }: { campaign: { id: string; botNotes: string | null } }) {
  return (
    <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
      <Card>
        <CardTitle>Zusatzwissen für den Bot</CardTitle>
        <ActionForm action={updateCampaignBotNotes.bind(null, campaign.id)}>
          <Textarea
            name="botNotes"
            defaultValue={campaign.botNotes ?? ""}
            rows={12}
            maxLength={6000}
            aria-label="Zusatzwissen für den Bot"
            placeholder={
              "z. B.\nDie Kunden haben beim Gewinnspiel mitgemacht und einen Gutschein über 15 % gewonnen.\nDer Gutschein gilt bis 31.03. und nur für neue Tattoos.\nFragt jemand nach den Gewinnern: Alle Teilnehmer bekommen den Gutschein."
            }
          />
          <Button type="submit">Speichern</Button>
        </ActionForm>
      </Card>
      <Card>
        <CardTitle>So nutzt der Bot das</CardTitle>
        <div className="space-y-2 text-sm text-ink-soft">
          <p>
            In Chats mit Leads dieser Kampagne liest der Bot dieses Wissen zusätzlich zum{" "}
            <Link href="/admin/bot" className="underline">
              Studio-Wissen
            </Link>
            . Bei Widersprüchen gilt das Kampagnen-Wissen.
          </p>
          <p>
            Hier gehört hin, was nur für diese Werbung gilt: Aktion oder Gutschein, worauf die
            Anzeige Lust gemacht hat, besondere Fragen dieser Zielgruppe.
          </p>
          <p>Die festen Regeln (keine Preise, kein Vorgeben, ein Mensch zu sein) gelten immer.</p>
        </div>
      </Card>
    </div>
  );
}
