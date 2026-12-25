"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { Prisma } from "@/generated/prisma/client";
import type { ActionState } from "@/lib/action-state";
import { requireAdmin } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { groupFilterSchema, type GroupFilter } from "@/lib/messages/groups";
import { BroadcastError, cancelBroadcast, queueBroadcast } from "@/lib/messages/sending";

const done = (message: string): ActionState => {
  revalidatePath("/messages", "layout");
  return { ok: true, message };
};
const fail = (message: string): ActionState => ({ ok: false, message });
const text = (fd: FormData, key: string) => String(fd.get(key) ?? "").trim();
const optional = (fd: FormData, key: string) => text(fd, key) || null;

// ---------------------------------------------------------------------------
// Groups
// ---------------------------------------------------------------------------

/** Reads the filter fields of the group form ("filter_*"). */
function filterFromForm(fd: FormData): GroupFilter {
  const days = Number(text(fd, "filter_days"));
  const parsed = groupFilterSchema.safeParse({
    customersOnly: fd.get("filter_customers") === "on" || undefined,
    moreTattoos: fd.getAll("filter_more").map(String),
    style: text(fd, "filter_style") || undefined,
    tattooerId: text(fd, "filter_tattooer") || undefined,
    campaignId: text(fd, "filter_campaign") || undefined,
    lastSessionDaysMin: Number.isInteger(days) && days > 0 ? days : undefined,
  });
  if (!parsed.success) return {};
  const f = parsed.data;
  if (!f.moreTattoos?.length) delete f.moreTattoos;
  return f;
}

export async function createGroup(_prev: ActionState, fd: FormData): Promise<ActionState> {
  await requireAdmin();
  const name = text(fd, "name").slice(0, 80);
  if (!name) return fail("Bitte einen Namen eingeben.");
  const automatic = fd.get("kind") === "filter";
  const group = await prisma.contactGroup.create({
    data: {
      name,
      filter: automatic ? (filterFromForm(fd) as Prisma.InputJsonValue) : undefined,
    },
  });
  revalidatePath("/messages", "layout");
  redirect(`/messages/groups/${group.id}`);
}

export async function updateGroup(
  id: string,
  _prev: ActionState,
  fd: FormData,
): Promise<ActionState> {
  await requireAdmin();
  const group = await prisma.contactGroup.findUnique({ where: { id } });
  if (!group) return fail("Gruppe nicht gefunden.");
  const name = text(fd, "name").slice(0, 80);
  if (!name) return fail("Bitte einen Namen eingeben.");
  await prisma.contactGroup.update({
    where: { id },
    data: {
      name,
      ...(group.filter != null ? { filter: filterFromForm(fd) as Prisma.InputJsonValue } : {}),
    },
  });
  return done("Gespeichert.");
}

export async function deleteGroup(id: string): Promise<ActionState> {
  await requireAdmin();
  const used = await prisma.automation.count({ where: { groupId: id, active: true } });
  if (used) return fail("Die Gruppe wird noch von einer aktiven Automation verwendet.");
  await prisma.contactGroup.delete({ where: { id } });
  revalidatePath("/messages", "layout");
  redirect("/messages?tab=gruppen");
}

export async function addToGroup(
  contactId: string,
  _prev: ActionState,
  fd: FormData,
): Promise<ActionState> {
  await requireAdmin();
  const groupId = text(fd, "groupId");
  const group = await prisma.contactGroup.findUnique({ where: { id: groupId } });
  if (!group || group.filter != null) return fail("Bitte eine Gruppe wählen.");
  await prisma.contactGroupMember.upsert({
    where: { groupId_contactId: { groupId, contactId } },
    create: { groupId, contactId },
    update: {},
  });
  revalidatePath("/leads", "layout");
  return done(`Zu „${group.name}“ hinzugefügt.`);
}

export async function removeFromGroup(groupId: string, contactId: string): Promise<ActionState> {
  await requireAdmin();
  await prisma.contactGroupMember.deleteMany({ where: { groupId, contactId } });
  revalidatePath("/leads", "layout");
  return done("Aus der Gruppe entfernt.");
}

// ---------------------------------------------------------------------------
// Broadcasts
// ---------------------------------------------------------------------------

export async function sendBroadcast(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireAdmin();
  const name = text(fd, "name").slice(0, 80);
  if (!name) return fail("Bitte einen Namen eingeben (nur für euch sichtbar).");
  try {
    const b = await queueBroadcast(prisma, {
      name,
      groupId: optional(fd, "groupId"),
      templateId: text(fd, "templateId"),
      createdById: user.id,
    });
    return done(
      `Broadcast an ${b.recipientCount} Kunden geplant – er geht zu den nächsten Sendezeiten raus.`,
    );
  } catch (err) {
    if (err instanceof BroadcastError) return fail(err.message);
    throw err;
  }
}

export async function stopBroadcast(id: string): Promise<ActionState> {
  await requireAdmin();
  await cancelBroadcast(prisma, id);
  return done("Broadcast gestoppt.");
}

// ---------------------------------------------------------------------------
// Automations
// ---------------------------------------------------------------------------

async function automationData(fd: FormData) {
  const name = text(fd, "name").slice(0, 80);
  const days = Number(text(fd, "daysAfter"));
  const trigger = text(fd, "trigger");
  const templateId = text(fd, "templateId");
  if (!name) return "Bitte einen Namen eingeben.";
  if (!Number.isInteger(days) || days < 1 || days > 3650) return "Bitte 1 bis 3650 Tage eingeben.";
  if (trigger !== "AFTER_SESSION" && trigger !== "SINCE_LAST_SESSION")
    return "Bitte Auslöser wählen.";
  const template = await prisma.whatsAppTemplate.findUnique({ where: { id: templateId } });
  if (!template || template.purpose !== "BROADCAST")
    return "Bitte einen Text der Art „Broadcast & Automation“ wählen.";
  return {
    name,
    daysAfter: days,
    trigger: trigger as "AFTER_SESSION" | "SINCE_LAST_SESSION",
    templateId,
    groupId: optional(fd, "groupId"),
  };
}

export async function createAutomation(_prev: ActionState, fd: FormData): Promise<ActionState> {
  await requireAdmin();
  const data = await automationData(fd);
  if (typeof data === "string") return fail(data);
  await prisma.automation.create({ data });
  return done("Automation angelegt.");
}

export async function updateAutomation(
  id: string,
  _prev: ActionState,
  fd: FormData,
): Promise<ActionState> {
  await requireAdmin();
  const data = await automationData(fd);
  if (typeof data === "string") return fail(data);
  await prisma.automation.update({ where: { id }, data });
  return done("Gespeichert.");
}

export async function toggleAutomation(id: string, active: boolean): Promise<ActionState> {
  await requireAdmin();
  await prisma.automation.update({ where: { id }, data: { active } });
  if (!active)
    await prisma.outboundMessage.updateMany({
      where: { automationId: id, status: "QUEUED" },
      data: { status: "CANCELLED" },
    });
  return done(active ? "Automation eingeschaltet." : "Automation ausgeschaltet.");
}

export async function deleteAutomation(id: string): Promise<ActionState> {
  await requireAdmin();
  await prisma.$transaction([
    prisma.outboundMessage.updateMany({
      where: { automationId: id, status: "QUEUED" },
      data: { status: "CANCELLED" },
    }),
    prisma.automation.delete({ where: { id } }),
  ]);
  return done("Automation gelöscht.");
}
