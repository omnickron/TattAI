import type { Metadata } from "next";
import { PageHeader } from "@/components/ui";
import { requireAdmin } from "@/lib/auth/session";
import { loadConsentForm } from "@/lib/consent/records";
import { DEFAULT_CONSENT_MESSAGE } from "@/lib/consent/send";
import { prisma } from "@/lib/db";
import { ConsentBuilder } from "./consent-builder";

export const metadata: Metadata = { title: "Einverständniserklärung" };

export default async function ConsentSettingsPage() {
  await requireAdmin();
  const form = await loadConsentForm(prisma);
  return (
    <>
      <PageHeader
        title="Einverständniserklärung"
        description="Stell das Formular zusammen, das Kunden vor ihrem Tattoo-Termin online ausfüllen und unterschreiben. Den Link dazu erzeugst du am Tattoo-Termin beim Kunden."
      />
      <ConsentBuilder
        initialTitle={form.title}
        initialFields={form.fields}
        initialMessage={form.messageText ?? DEFAULT_CONSENT_MESSAGE}
        saved={form.saved}
      />
    </>
  );
}
