import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { StartPageCard } from "./start-page-card";

export const metadata: Metadata = { title: "Einstellungen" };

/** Personal settings of a tattooer (admins have theirs on the studio settings page). */
export default async function MySettingsPage() {
  const user = await requireUser();
  if (user.role === "ADMIN") redirect("/admin/settings");
  return (
    <>
      <PageHeader title="Einstellungen" />
      <div className="grid gap-4 lg:grid-cols-2">
        <StartPageCard user={user} />
      </div>
    </>
  );
}
