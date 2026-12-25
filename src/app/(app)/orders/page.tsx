import type { Metadata } from "next";
import { ActionForm } from "@/components/action-form";
import { Button, Card, CardTitle, Input, PageHeader } from "@/components/ui";
import { requireUser } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { DONE_VISIBLE_DAYS, loadOrderList } from "@/lib/orders/orders";
import { addFavorite, addItem } from "./actions";
import { FavoriteChips, OrderRows } from "./order-list";

export const metadata: Metadata = { title: "Bestellliste" };

export default async function OrdersPage() {
  const user = await requireUser();
  const isAdmin = user.role === "ADMIN";
  const { open, done, favorites } = await loadOrderList(prisma);
  const toRow = (i: (typeof open)[number]) => ({
    id: i.id,
    name: i.name,
    quantity: i.quantity,
    by: i.createdBy.name ?? "–",
    own: i.createdBy.id === user.id,
    createdAt: i.createdAt.toISOString(),
    doneAt: i.doneAt?.toISOString() ?? null,
    doneBy: i.doneBy?.name ?? null,
  });

  return (
    <>
      <PageHeader
        title="Bestellliste"
        description={
          isAdmin
            ? "Was im Studio fehlt. Alle können eintragen, du hakst ab, wenn es bestellt ist."
            : "Was im Studio fehlt. Antippen oder frei eintragen – abgehakt wird beim Bestellen."
        }
      />
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start">
        <div className="space-y-5">
          <Card>
            <CardTitle>Eintragen</CardTitle>
            {favorites.length > 0 && (
              <FavoriteChips
                favorites={favorites.map((f) => ({ id: f.id, name: f.name }))}
                onList={open.map((i) => i.name.toLowerCase())}
                editable={false}
              />
            )}
            <ActionForm action={addItem} className="mt-3">
              <div className="flex flex-wrap items-center gap-2">
                <Input
                  name="name"
                  placeholder="Artikel, z. B. Nadeln 3RL"
                  required
                  maxLength={80}
                  className="min-w-0 flex-[3_1_12rem]"
                  aria-label="Artikel"
                />
                <Input
                  name="quantity"
                  placeholder="Menge (optional)"
                  maxLength={30}
                  className="min-w-0 flex-[1_1_8rem]"
                  aria-label="Menge"
                />
                <Button type="submit">Hinzufügen</Button>
              </div>
            </ActionForm>
          </Card>

          <Card>
            <CardTitle>Offen ({open.length})</CardTitle>
            <OrderRows rows={open.map(toRow)} isAdmin={isAdmin} empty="Gerade fehlt nichts." />
          </Card>

          {done.length > 0 && (
            <Card>
              <CardTitle>Erledigt</CardTitle>
              <p className="-mt-1 mb-2 text-xs text-ink-soft">
                Abgehakt in den letzten {DONE_VISIBLE_DAYS} Tagen.
              </p>
              <OrderRows rows={done.map(toRow)} isAdmin={isAdmin} empty="" />
            </Card>
          )}
        </div>

        {isAdmin && (
          <Card>
            <CardTitle>Häufige Artikel</CardTitle>
            <p className="-mt-1 mb-3 text-sm text-ink-soft">
              Erscheinen oben zum Antippen. Nur du kannst sie ändern.
            </p>
            <FavoriteChips
              favorites={favorites.map((f) => ({ id: f.id, name: f.name }))}
              onList={[]}
              editable
            />
            <ActionForm action={addFavorite} className="mt-3">
              <div className="flex gap-2">
                <Input
                  name="name"
                  placeholder="z. B. Handschuhe M"
                  required
                  maxLength={80}
                  className="min-w-0 flex-1"
                  aria-label="Häufiger Artikel"
                />
                <Button type="submit" variant="secondary">
                  Anlegen
                </Button>
              </div>
            </ActionForm>
          </Card>
        )}
      </div>
    </>
  );
}
