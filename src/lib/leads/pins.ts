/**
 * Admin pin board: customers pinned with a note (e.g. "Anrufen wegen Termin") and an
 * optional day. They stay on the overview until someone marks them as done; pinning and
 * done are recorded as notes on the customer.
 */
import type { PrismaClient } from "@/generated/prisma/client";

export const PIN_NOTE_MAX = 300;

type Db = Pick<PrismaClient, "lead" | "leadNote" | "$transaction">;

/** Pins (or updates the pin of) a customer. `dueOn` is a local day "YYYY-MM-DD" or null. */
export async function pinLead(
  prisma: Db,
  input: { leadId: string; note: string; dueOn: string | null; userId: string; now?: Date },
) {
  const note = input.note.trim().slice(0, PIN_NOTE_MAX);
  if (!note) throw new Error("Bitte eine Notiz eingeben.");
  const now = input.now ?? new Date();
  const dueOn = input.dueOn ? new Date(`${input.dueOn}T00:00:00Z`) : null;
  const before = await prisma.lead.findUniqueOrThrow({
    where: { id: input.leadId },
    select: { pinnedAt: true },
  });
  await prisma.$transaction([
    prisma.lead.update({
      where: { id: input.leadId },
      data: {
        pinnedAt: before.pinnedAt ?? now,
        pinNote: note,
        pinDueOn: dueOn,
        pinnedById: input.userId,
      },
    }),
    prisma.leadNote.create({
      data: {
        leadId: input.leadId,
        authorId: input.userId,
        body: `${before.pinnedAt ? "Pin geändert" : "Angepinnt"}: ${note}${
          input.dueOn ? ` (am ${formatDay(input.dueOn)})` : ""
        }`,
      },
    }),
  ]);
}

/** Done: removes the pin and keeps a note of what it was. */
export async function unpinLead(prisma: Db, input: { leadId: string; userId: string }) {
  const lead = await prisma.lead.findUniqueOrThrow({
    where: { id: input.leadId },
    select: { pinnedAt: true, pinNote: true },
  });
  if (!lead.pinnedAt) return false;
  await prisma.$transaction([
    prisma.lead.update({
      where: { id: input.leadId },
      data: { pinnedAt: null, pinNote: null, pinDueOn: null, pinnedById: null },
    }),
    prisma.leadNote.create({
      data: {
        leadId: input.leadId,
        authorId: input.userId,
        body: `Pin erledigt${lead.pinNote ? `: ${lead.pinNote}` : ""}.`,
      },
    }),
  ]);
  return true;
}

/** Pinned customers: with a day first (earliest first), then the rest (newest first). */
export async function loadPinnedLeads(prisma: Pick<PrismaClient, "lead">) {
  const leads = await prisma.lead.findMany({
    where: { pinnedAt: { not: null } },
    select: {
      id: true,
      name: true,
      status: true,
      phoneE164: true,
      pinNote: true,
      pinDueOn: true,
      pinnedAt: true,
    },
  });
  return leads.sort((a, b) => {
    if (a.pinDueOn && b.pinDueOn) return a.pinDueOn.getTime() - b.pinDueOn.getTime();
    if (a.pinDueOn) return -1;
    if (b.pinDueOn) return 1;
    return (b.pinnedAt?.getTime() ?? 0) - (a.pinnedAt?.getTime() ?? 0);
  });
}

/** "YYYY-MM-DD" → "TT.MM.JJJJ" */
export function formatDay(day: string) {
  const [y, m, d] = day.split("-");
  return `${d}.${m}.${y}`;
}
