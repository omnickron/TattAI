"use server";

import { revalidatePath } from "next/cache";
import type { ActionState } from "@/lib/action-state";
import { requireUser } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import {
  addOrderFavorite,
  addOrderItem,
  deleteOrderFavorite,
  deleteOrderItem,
  OrderError,
  setOrderItemDone,
} from "@/lib/orders/orders";

async function run(fn: (actor: { id: string; role: "ADMIN" | "TATTOOER" }) => Promise<string>) {
  const user = await requireUser();
  try {
    const message = await fn({ id: user.id, role: user.role });
    revalidatePath("/orders");
    return { ok: true, message } satisfies ActionState;
  } catch (e) {
    if (e instanceof OrderError) return { ok: false, message: e.message } satisfies ActionState;
    throw e;
  }
}

export async function addItem(_prev: ActionState, fd: FormData): Promise<ActionState> {
  return run(async (actor) => {
    const r = await addOrderItem(prisma, actor, {
      name: String(fd.get("name") ?? ""),
      quantity: String(fd.get("quantity") ?? ""),
    });
    return r.added ? `„${r.name}“ steht auf der Liste.` : `„${r.name}“ steht schon auf der Liste.`;
  });
}

export async function addFavoriteItem(name: string): Promise<ActionState> {
  return run(async (actor) => {
    const r = await addOrderItem(prisma, actor, { name });
    return r.added ? `„${r.name}“ hinzugefügt.` : `„${r.name}“ steht schon drauf.`;
  });
}

export async function deleteItem(id: string): Promise<ActionState> {
  return run(async (actor) => {
    await deleteOrderItem(prisma, actor, id);
    return "Gelöscht.";
  });
}

export async function checkItem(id: string, done: boolean): Promise<ActionState> {
  return run(async (actor) => {
    await setOrderItemDone(prisma, actor, id, done);
    return done ? "Abgehakt." : "Wieder offen.";
  });
}

export async function addFavorite(_prev: ActionState, fd: FormData): Promise<ActionState> {
  return run(async (actor) => {
    await addOrderFavorite(prisma, actor, String(fd.get("name") ?? ""));
    return "Häufiger Artikel angelegt.";
  });
}

export async function deleteFavorite(id: string): Promise<ActionState> {
  return run(async (actor) => {
    await deleteOrderFavorite(prisma, actor, id);
    return "Entfernt.";
  });
}
