import Link from "next/link";
import { ActionForm } from "@/components/action-form";
import { Badge, Button, Card, CardTitle, Textarea } from "@/components/ui";
import { ActionButton } from "../../admin/billing/buttons";
import { setCampaignBotAction, updateCampaignBotNotes } from "../actions";

/** Extra knowledge for the bot in chats of this campaign (studio knowledge stays global). */
export function BotTab({
  campaign,
}: {
  campaign: { id: string; botNotes: string | null; botEnabled: boolean };
}) {
  return (
    <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
      <Card
        className={
          campaign.botEnabled
            ? "lg:col-span-2"
            : "border-amber-300 bg-amber-50/60 lg:col-span-2 dark:border-amber-900 dark:bg-amber-950/30"
        }
      >
        <CardTitle
          action={
            <ActionButton
              action={setCampaignBotAction.bind(null, campaign.id, !campaign.botEnabled)}
              variant={campaign.botEnabled ? "secondary" : "primary"}
              confirm={
                campaign.botEnabled
                  ? "Bot für diese Kampagne ausschalten? Alle Kundenantworten gehen dann direkt an euch."
                  : undefined
              }
            >
              {campaign.botEnabled ? "Bot ausschalten" : "Bot einschalten"}
            </ActionButton>
          }
        >
          <span className="inline-flex items-center gap-2">
            Bot in dieser Kampagne
            <Badge tone={campaign.botEnabled ? "green" : "amber"}>
              {campaign.botEnabled ? "an" : "aus"}
            </Badge>
          </span>
        </CardTitle>
        <p className="text-sm text-ink-soft">
          {campaign.botEnabled
            ? "Der Bot antwortet Leads dieser Kampagne, klärt die Tattoo-Idee und bucht die Beratung."
            : "Der Bot antwortet hier nie. Erstnachrichten und Nachfassen laufen weiter; sobald ein Kunde antwortet, wird der Chat sofort an euch übergeben (Meldung in der App und Push)."}
        </p>
      </Card>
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
