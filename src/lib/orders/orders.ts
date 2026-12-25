import type { PrismaClient } from "@/generated/prisma/client";

/** Who acts on the order list: only the id and whether they may check entries off. */
export type OrderActor = { id: string; role: "ADMIN" | "TATTOOER" };

export class OrderError extends Error {}

/** Checked entries stay visible this long (as "Erledigt"), then drop out of the list. */
export const DONE_VISIBLE_DAYS = 14;

const clean = (s: string, max: number) => s.replace(/\s+/g, " ").trim().slice(0, max);

/**
 * Adds an entry. If the same article is already open, nothing is added twice;
 * a new quantity replaces the old one.
 */
export async function addOrderItem(
  prisma: PrismaClient,
  actor: OrderActor,
  input: { name: string; quantity?: string | null },
): Promise<{ added: boolean; name: string }> {
  const name = clean(input.name, 80);
  if (!name) throw new OrderError("Bitte einen Artikel eingeben.");
  const quantity = input.quantity ? clean(input.quantity, 30) || null : null;
  const open = await prisma.orderItem.findFirst({
    where: { doneAt: null, name: { equals: name, mode: "insensitive" } },
  });
  if (open) {
    if (quantity && quantity !== open.quantity)
      await prisma.orderItem.update({ where: { id: open.id }, data: { quantity } });
    return { added: false, name: open.name };
  }
  await prisma.orderItem.create({ data: { name, quantity, createdById: actor.id } });
  return { added: true, name };
}

/** Everyone deletes only their own entries, and only while they are still open. */
export async function deleteOrderItem(prisma: PrismaClient, actor: OrderActor, id: string) {
  const item = await prisma.orderItem.findUnique({ where: { id } });
  if (!item) return;
  if (item.createdById !== actor.id)
    throw new OrderError("Du kannst nur deine eigenen Einträge löschen.");
  if (item.doneAt) throw new OrderError("Abgehakte Einträge können nicht mehr gelöscht werden.");
  await prisma.orderItem.delete({ where: { id } });
}

/** Only the admin checks entries off (or takes the check back). */
export async function setOrderItemDone(
  prisma: PrismaClient,
  actor: OrderActor,
  id: string,
  done: boolean,
  now = new Date(),
) {
  if (actor.role !== "ADMIN") throw new OrderError("Nur der Admin kann abhaken.");
  await prisma.orderItem.update({
    where: { id },
    data: done ? { doneAt: now, doneById: actor.id } : { doneAt: null, doneById: null },
  });
}

export async function loadOrderList(prisma: PrismaClient, now = new Date()) {
  const since = new Date(now.getTime() - DONE_VISIBLE_DAYS * 24 * 3600_000);
  const include = {
    createdBy: { select: { id: true, name: true } },
    doneBy: { select: { name: true } },
  } as const;
  const [open, done, favorites] = await Promise.all([
    prisma.orderItem.findMany({
      where: { doneAt: null },
      include,
      orderBy: { createdAt: "asc" },
    }),
    prisma.orderItem.findMany({
      where: { doneAt: { gte: since } },
      include,
      orderBy: { doneAt: "desc" },
    }),
    prisma.orderFavorite.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }] }),
  ]);
  return { open, done, favorites };
}

export async function addOrderFavorite(prisma: PrismaClient, actor: OrderActor, name: string) {
  if (actor.role !== "ADMIN") throw new OrderError("Nur der Admin pflegt häufige Artikel.");
  const n = clean(name, 80);
  if (!n) throw new OrderError("Bitte einen Artikel eingeben.");
  const exists = await prisma.orderFavorite.findFirst({
    where: { name: { equals: n, mode: "insensitive" } },
  });
  if (exists) throw new OrderError(`„${exists.name}“ ist schon ein häufiger Artikel.`);
  const last = await prisma.orderFavorite.aggregate({ _max: { sortOrder: true } });
  await prisma.orderFavorite.create({
    data: { name: n, sortOrder: (last._max.sortOrder ?? 0) + 1 },
  });
}

export async function deleteOrderFavorite(prisma: PrismaClient, actor: OrderActor, id: string) {
  if (actor.role !== "ADMIN") throw new OrderError("Nur der Admin pflegt häufige Artikel.");
  await prisma.orderFavorite.deleteMany({ where: { id } });
}
