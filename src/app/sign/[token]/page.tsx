import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { consentForToken } from "@/lib/consent/records";
import { prisma } from "@/lib/db";
import { APP_TIMEZONE } from "@/lib/format";
import { SignForm } from "./sign-form";

export const metadata: Metadata = {
  title: "Einverständniserklärung",
  robots: { index: false, follow: false },
};

const dateFmt = new Intl.DateTimeFormat("de-DE", {
  timeZone: APP_TIMEZONE,
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
});

export default async function SignPage({ params }: PageProps<"/sign/[token]">) {
  const { token } = await params;
  const data = await consentForToken(prisma, token);
  if (!data) notFound();
  return (
    <main className="min-h-dvh bg-neutral-50 px-4 py-8 text-neutral-900">
      <div className="mx-auto max-w-xl rounded-2xl bg-white p-6 shadow-sm sm:p-8">
        <h1 className="text-xl font-semibold">{data.title}</h1>
        <p className="mt-1 mb-6 text-sm text-neutral-600">
          {data.customerName} · Tattoo-Termin bei {data.tattooerName} am {dateFmt.format(data.date)}
        </p>
        {data.submitted ? (
          <p role="status" className="rounded-xl border border-neutral-300 p-5 text-center">
            Dieses Formular wurde bereits ausgefüllt. Danke!
          </p>
        ) : (
          <SignForm token={token} fields={data.fields} />
        )}
      </div>
    </main>
  );
}
