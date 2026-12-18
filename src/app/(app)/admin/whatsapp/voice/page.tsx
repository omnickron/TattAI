import type { Metadata } from "next";
import { ActionForm } from "@/components/action-form";
import Link from "next/link";
import { Badge, Button, Card, CardTitle, PageHeader, Textarea } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { formatDateTime } from "@/lib/format";
import { ActionButton } from "../../billing/buttons";
import { WhatsAppTabs } from "../tabs";
import { deleteVoiceMemo, updateVoiceMemoTranscript } from "./actions";
import { VoiceMemoUploader } from "./uploader";

export const metadata: Metadata = { title: "Sprachnachrichten" };

const duration = (s: number | null) =>
  s === null ? null : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")} Min.`;

/** Voice memos: upload and play. Which one goes out after the first reply is set per campaign. */
export default async function VoiceMemosPage() {
  await requireAdmin();
  const [memos, sent] = await Promise.all([
    prisma.voiceMemo.findMany({
      orderBy: { createdAt: "desc" },
      include: { firstReplyFor: { select: { id: true, name: true } } },
    }),
    prisma.message.groupBy({
      by: ["voiceMemoId"],
      // Only sends that reached WhatsApp (failed deliveries do not count)
      where: { voiceMemoId: { not: null }, status: { in: ["sent", "delivered", "read"] } },
      _count: { _all: true },
    }),
  ]);
  const sentCount = new Map(sent.map((s) => [s.voiceMemoId, s._count._all]));

  return (
    <>
      <PageHeader
        title="WhatsApp"
        description="Sprachnachrichten wirken persönlicher als Text. WhatsApp erlaubt sie nur innerhalb von 24 Stunden, nachdem der Kunde geschrieben hat – als allererste Nachricht geht nur eine Vorlage."
      />
      <WhatsAppTabs active="voice" />
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardTitle>Automatisch nach der ersten Antwort</CardTitle>
          <p className="text-sm text-ink-soft">
            Antwortet ein Kunde zum ersten Mal, kann eine Sprachnachricht automatisch rausgehen –
            vor der Antwort des Bots. Welche, stellt ihr pro Kampagne ein (Kampagne → Nachrichten).
          </p>
        </Card>

        <Card>
          <CardTitle>Neue Sprachnachricht</CardTitle>
          <p className="mb-3 text-sm text-ink-soft">
            Einfach mit dem Handy aufnehmen und hochladen. NEEDL wandelt sie in das Format um, das
            WhatsApp als Sprachnachricht anzeigt. Kurz halten: 15–40 Sekunden wirken am besten.
          </p>
          <VoiceMemoUploader />
        </Card>

        <Card className="lg:col-span-2">
          <CardTitle>Eure Sprachnachrichten</CardTitle>
          {memos.length === 0 ? (
            <p className="text-sm text-ink-soft">Noch keine Sprachnachricht hochgeladen.</p>
          ) : (
            <ul className="divide-y divide-line">
              {memos.map((m) => (
                <li key={m.id} className="flex flex-wrap items-center gap-3 py-3">
                  <span className="min-w-40 flex-1">
                    <span className="block font-medium">
                      {m.name}{" "}
                      {m.firstReplyFor.map((c) => (
                        <Link key={c.id} href={`/campaigns/${c.id}?tab=nachrichten`}>
                          <Badge tone="green">nach erster Antwort · {c.name}</Badge>
                        </Link>
                      ))}
                    </span>
                    <span className="block text-xs text-ink-soft">
                      {[
                        duration(m.durationSeconds),
                        `hochgeladen ${formatDateTime(m.createdAt)}`,
                        `${sentCount.get(m.id) ?? 0}× verschickt`,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </span>
                  <audio
                    controls
                    preload="none"
                    src={`/api/voice-memos/${m.id}`}
                    className="h-9 max-w-full"
                  />
                  <ActionForm
                    action={updateVoiceMemoTranscript.bind(null, m.id)}
                    className="w-full space-y-2"
                  >
                    <label
                      className="block text-xs font-medium text-ink-soft"
                      htmlFor={`t-${m.id}`}
                    >
                      Inhalt für den Bot
                      {!m.transcript && (
                        <span className="ml-2 text-amber-700 dark:text-amber-400">
                          fehlt – der Bot weiß nicht, was gesagt wurde
                        </span>
                      )}
                    </label>
                    <Textarea
                      id={`t-${m.id}`}
                      name="transcript"
                      defaultValue={m.transcript ?? ""}
                      rows={2}
                      maxLength={2000}
                      placeholder="Was wird in der Aufnahme gesagt?"
                    />
                    <label
                      className="block text-xs font-medium text-ink-soft"
                      htmlFor={`f-${m.id}`}
                    >
                      Ersatztext, falls die Sprachnachricht nicht ankommt
                      <span className="ml-1 font-normal">
                        (geht dann als Text raus; leer = der Chat wird an euch übergeben)
                      </span>
                    </label>
                    <Textarea
                      id={`f-${m.id}`}
                      name="fallbackText"
                      defaultValue={m.fallbackText ?? ""}
                      rows={2}
                      maxLength={1000}
                      placeholder="z. B. Du hast beim Giveaway den 2. Platz gemacht – 15 % auf dein Tattoo! Hast du schon eine Idee?"
                    />
                    <Button type="submit" variant="secondary">
                      Speichern
                    </Button>
                  </ActionForm>
                  <ActionButton
                    action={deleteVoiceMemo.bind(null, m.id)}
                    variant="danger"
                    confirm={`„${m.name}“ löschen? Bereits verschickte bleiben beim Kunden.`}
                  >
                    Löschen
                  </ActionButton>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}
