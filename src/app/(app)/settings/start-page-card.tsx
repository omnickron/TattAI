import { ActionForm } from "@/components/action-form";
import { Card, CardTitle, cn } from "@/components/ui";
import type { CurrentUser } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { START_PAGES } from "@/lib/users/start-page";
import { setStartPageAction } from "./actions";

/** Personal setting: which page the app opens on (decision of 25.12.2026). */
export async function StartPageCard({ user }: { user: CurrentUser }) {
  const me = await prisma.user.findUniqueOrThrow({
    where: { id: user.id },
    select: { startPage: true },
  });
  return (
    <Card>
      <CardTitle>Beim Start der App</CardTitle>
      <p className="mb-3 text-sm text-ink-soft">
        Welche Seite sich öffnet, wenn du NEEDL startest oder dich anmeldest. Gilt nur für dich.
      </p>
      <ActionForm action={setStartPageAction}>
        <div
          role="group"
          aria-label="Startseite"
          className="inline-grid grid-cols-2 gap-1 rounded-lg bg-muted p-1 text-sm"
        >
          {START_PAGES.map((p) => {
            const active = me.startPage === p.value;
            return (
              <button
                key={p.value}
                type="submit"
                name="startPage"
                value={p.value}
                aria-pressed={active}
                className={cn(
                  "rounded-md px-4 py-1.5 font-medium",
                  active ? "bg-surface shadow-sm" : "text-ink-soft hover:text-ink",
                )}
              >
                {p.label}
              </button>
            );
          })}
        </div>
      </ActionForm>
    </Card>
  );
}
