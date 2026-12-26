import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Card, PageHeader } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { answerText, type ConsentAnswers } from "@/lib/consent/form";
import { consentRecordForUser } from "@/lib/consent/records";
import { prisma } from "@/lib/db";
import { formatDate, formatDateTime } from "@/lib/format";
import { PrintButton } from "./print-button";

export const metadata: Metadata = { title: "Einverständniserklärung" };

export default async function ConsentRecordPage({ params }: PageProps<"/consents/[id]">) {
  const user = await requireUser();
  const { id } = await params;
  const rec = await consentRecordForUser(prisma, user, id);
  if (!rec) notFound();
  const b = rec.tattooBooking;
  const answers = (rec.answers ?? {}) as ConsentAnswers;
  return (
    <>
      <PageHeader
        title={rec.formTitle ?? "Einverständniserklärung"}
        description={
          <>
            <Link href={`/leads/${b.consultation.lead.id}`} className="underline">
              {b.consultation.lead.name}
            </Link>{" "}
            · Tattoo-Termin bei {b.consultation.tattooer.user.name} am{" "}
            {formatDate(b.startsAt ?? b.date)}
          </>
        }
        actions={<PrintButton />}
      />
      <Card className="max-w-2xl space-y-4 print:border-0 print:shadow-none">
        {rec.fields.map((f) =>
          f.type === "text" ? (
            <p key={f.id} className="whitespace-pre-line text-sm leading-relaxed">
              {f.label}
            </p>
          ) : f.type === "signature" ? (
            <div key={f.id}>
              <p className="text-sm font-medium">{f.label}</p>
              {rec.signature ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={rec.signature}
                  alt="Unterschrift"
                  className="mt-1 h-32 rounded border border-line bg-white"
                />
              ) : (
                <p className="text-sm text-ink-soft">–</p>
              )}
            </div>
          ) : (
            <div key={f.id}>
              <p className="text-sm font-medium">{f.label}</p>
              <p className="whitespace-pre-line text-sm">{answerText(f, answers)}</p>
            </div>
          ),
        )}
        <p className="border-t border-line pt-3 text-xs text-ink-soft">
          Online ausgefüllt am {formatDateTime(rec.submittedAt!)}
        </p>
      </Card>
    </>
  );
}
