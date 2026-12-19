import { afterAll, beforeEach, describe, expect, it } from "vitest";
import {
  addOrderFavorite,
  addOrderItem,
  deleteOrderFavorite,
  deleteOrderItem,
  loadOrderList,
  OrderError,
  setOrderItemDone,
  type OrderActor,
} from "@/lib/orders/orders";
import { createTestPrisma, resetDatabase } from "./db";

const prisma = createTestPrisma();
let admin: OrderActor;
let kim: OrderActor;
let sam: OrderActor;

async function user(name: string, role: "ADMIN" | "TATTOOER"): Promise<OrderActor> {
  const u = await prisma.user.create({ data: { name, email: `${name}@example.com`, role } });
  return { id: u.id, role };
}

beforeEach(async () => {
  await resetDatabase(prisma);
  admin = await user("chefin", "ADMIN");
  kim = await user("kim", "TATTOOER");
  sam = await user("sam", "TATTOOER");
});

afterAll(() => prisma.$disconnect());

describe("order list", () => {
  it("everyone adds; the same open article is not added twice", async () => {
    expect(await addOrderItem(prisma, kim, { name: "  Nadeln  3RL " })).toEqual({
      added: true,
      name: "Nadeln 3RL",
    });
    expect(await addOrderItem(prisma, sam, { name: "nadeln 3rl", quantity: "2 Boxen" })).toEqual({
      added: false,
      name: "Nadeln 3RL",
    });
    const { open } = await loadOrderList(prisma);
    expect(open).toHaveLength(1);
    expect(open[0]).toMatchObject({ quantity: "2 Boxen", createdById: kim.id });
    await expect(addOrderItem(prisma, kim, { name: "   " })).rejects.toThrow(OrderError);
  });

  it("each person deletes only their own open entries", async () => {
    await addOrderItem(prisma, kim, { name: "Folie" });
    const [item] = (await loadOrderList(prisma)).open;
    await expect(deleteOrderItem(prisma, sam, item.id)).rejects.toThrow(/eigenen/);
    await expect(deleteOrderItem(prisma, admin, item.id)).rejects.toThrow(/eigenen/);
    await deleteOrderItem(prisma, kim, item.id);
    expect((await loadOrderList(prisma)).open).toHaveLength(0);
  });

  it("only the admin checks off; checked entries stay visible for a while", async () => {
    const now = new Date("2026-12-19T10:00:00Z");
    await addOrderItem(prisma, kim, { name: "Handschuhe M" });
    const [item] = (await loadOrderList(prisma, now)).open;
    await expect(setOrderItemDone(prisma, kim, item.id, true)).rejects.toThrow(/Admin/);
    await setOrderItemDone(prisma, admin, item.id, true, now);
    let list = await loadOrderList(prisma, now);
    expect(list.open).toHaveLength(0);
    expect(list.done[0]).toMatchObject({ doneById: admin.id });
    // Checked entries can no longer be deleted by their author
    await expect(deleteOrderItem(prisma, kim, item.id)).rejects.toThrow(/Abgehakt/);
    // A new entry with the same name is possible again
    expect((await addOrderItem(prisma, sam, { name: "Handschuhe M" })).added).toBe(true);
    // After two weeks the checked entry drops out
    list = await loadOrderList(prisma, new Date(now.getTime() + 15 * 24 * 3600_000));
    expect(list.done).toHaveLength(0);
    // Taking the check back reopens it
    await setOrderItemDone(prisma, admin, item.id, false);
    expect((await loadOrderList(prisma, now)).open).toHaveLength(2);
  });

  it("frequent articles are maintained by the admin only", async () => {
    await expect(addOrderFavorite(prisma, kim, "Folie")).rejects.toThrow(/Admin/);
    await addOrderFavorite(prisma, admin, "Folie");
    await addOrderFavorite(prisma, admin, "Handschuhe M");
    await expect(addOrderFavorite(prisma, admin, "folie")).rejects.toThrow(/schon/);
    const { favorites } = await loadOrderList(prisma);
    expect(favorites.map((f) => f.name)).toEqual(["Folie", "Handschuhe M"]);
    await expect(deleteOrderFavorite(prisma, kim, favorites[0].id)).rejects.toThrow(/Admin/);
    await deleteOrderFavorite(prisma, admin, favorites[0].id);
    expect((await loadOrderList(prisma)).favorites).toHaveLength(1);
  });
});
