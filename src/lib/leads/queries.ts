import { DIRECT_CAMPAIGN_ID, listCampaigns } from "@/lib/campaigns/campaigns";
import { manuallyHandledWhere } from "@/lib/bot/state";
import "server-only";
import type { LeadStatus, Prisma } from "@/generated/prisma/client";
import { leadScope, type CurrentUser } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { LEAD_STATUS_ORDER } from "@/lib/labels";
import { listedContactWhere } from "./contact-filter";

export const LEADS_PAGE_SIZE = 50;

export interface LeadFilters {
  q?: string;
  status?: LeadStatus;
  campaign?: string;
  /** "customers": only people with a booked tattoo (for tattooers: with them) */
  view?: "customers";
  /** Only contacts handled by hand (bot off for this chat, e.g. after a handover) */
  manual?: boolean;
  /** Leave out contacts that were only contacted (no reply yet) */
  hideContacted?: boolean;
  /** Also list people who only sent an inquiry (otherwise: booked or created by hand) */
  withLeads?: boolean;
  page: number;
}

export function parseLeadFilters(
  params: Record<string, string | string[] | undefined>,
): LeadFilters {
  const str = (key: string) =>
    typeof params[key] === "string" ? (params[key] as string).trim() : "";
  const status = str("status") as LeadStatus;
  const page = Number.parseInt(str("page"), 10);
  return {
    q: str("q") || undefined,
    status: LEAD_STATUS_ORDER.includes(status) ? status : undefined,
    campaign: str("campaign") || undefined,
    view: str("ansicht") === "kunden" ? "customers" : undefined,
    manual: str("manuell") === "1" || undefined,
    hideContacted: str("ohneKontaktiert") === "1" || undefined,
    withLeads: str("leads") === "1" || undefined,
    page: Number.isFinite(page) && page > 0 ? page : 1,
  };
}

function searchWhere(q: string): Prisma.LeadWhereInput {
  const or: Prisma.LeadWhereInput[] = [
    { name: { contains: q, mode: "insensitive" } },
    { email: { contains: q, mode: "insensitive" } },
  ];
  const digits = q.replace(/\D/g, "");
  if (digits.length >= 4) {
    or.push({ phoneE164: { contains: digits.replace(/^0+/, "") } });
    or.push({ phoneRaw: { contains: q } });
  }
  return { OR: or };
}

/** Booked customers: a booked tattoo (incl. walk-ins) – for tattooers with themselves. */
function customersWhere(user: CurrentUser): Prisma.LeadWhereInput {
  const tattooerId = user.role === "ADMIN" ? undefined : user.tattooerProfile?.id;
  return {
    consultations: {
      some: { status: "HELD", tattooBooked: true, ...(tattooerId ? { tattooerId } : {}) },
    },
  };
}

const inquirySelect = {
  id: true,
  name: true,
  phoneE164: true,
  phoneRaw: true,
  phoneValid: true,
  email: true,
  status: true,
  whatsappConsent: true,
  botEnabled: true,
  botDisabledReason: true,
  manualUnreadAt: true,
  campaign: { select: { name: true, kind: true } },
  contactId: true,
  contact: { select: { name: true, email: true, phoneE164: true } },
  metaPlatform: true,
  createdAt: true,
} satisfies Prisma.LeadSelect;

export type ContactInquiry = Prisma.LeadGetPayload<{ select: typeof inquirySelect }>;

/** One row of the contact list: a real person with all their inquiries (newest first). */
export interface ContactRow {
  contactId: string;
  name: string;
  email: string | null;
  /** Newest inquiry (phone, link target) */
  latest: ContactInquiry;
  inquiries: ContactInquiry[];
}

/**
 * Contact list: one row per person (contact). A person is listed when at least one of their
 * inquiries matches the filters; the row then shows all their inquiries the user may see.
 */
export async function listLeads(user: CurrentUser, filters: LeadFilters) {
  // Tattooers see only their own people anyway, incl. requests from their profile page
  const scope: Prisma.LeadWhereInput =
    filters.withLeads || user.role !== "ADMIN"
      ? leadScope(user)
      : { AND: [leadScope(user), listedContactWhere] };
  const where: Prisma.LeadWhereInput = {
    AND: [
      scope,
      // Every real inquiry belongs to a contact (created on arrival)
      { contactId: { not: null } },
      filters.status ? { status: filters.status } : {},
      filters.campaign ? { campaignId: filters.campaign } : {},
      filters.q ? searchWhere(filters.q) : {},
      filters.view === "customers" ? customersWhere(user) : {},
      filters.manual ? manuallyHandledWhere : {},
      filters.hideContacted ? { status: { not: "CONTACTED" as const } } : {},
    ],
  };

  const [page, people, statusCounts, campaigns, manualCount] = await Promise.all([
    // Persons ordered by their newest matching inquiry
    prisma.lead.groupBy({
      by: ["contactId"],
      where,
      _max: { createdAt: true },
      orderBy: { _max: { createdAt: "desc" } },
      skip: (filters.page - 1) * LEADS_PAGE_SIZE,
      take: LEADS_PAGE_SIZE,
    }),
    prisma.lead.findMany({ where, distinct: ["contactId"], select: { contactId: true } }),
    prisma.lead.groupBy({ by: ["status"], where: scope, _count: { _all: true } }),
    prisma.lead.groupBy({ by: ["campaignId"], where: scope, _count: { _all: true } }),
    prisma.lead.count({ where: { AND: [scope, manuallyHandledWhere] } }),
  ]);
  const ids = page.map((p) => p.contactId!).filter(Boolean);
  // All inquiries of the listed people (also the ones without a booking)
  const inquiries = await prisma.lead.findMany({
    where: { AND: [leadScope(user), { contactId: { in: ids } }] },
    orderBy: { createdAt: "desc" },
    select: inquirySelect,
  });
  const contacts: ContactRow[] = ids.flatMap((contactId) => {
    const own = inquiries.filter((l) => l.contactId === contactId);
    if (own.length === 0) return [];
    const latest = own[0];
    return [
      {
        contactId,
        name: latest.contact?.name ?? latest.name,
        email: latest.contact?.email ?? latest.email,
        latest,
        inquiries: own,
      },
    ];
  });
  const total = people.length;

  return {
    contacts,
    total,
    manualCount,
    pages: Math.max(1, Math.ceil(total / LEADS_PAGE_SIZE)),
    statusCounts: Object.fromEntries(statusCounts.map((s) => [s.status, s._count._all])) as Partial<
      Record<LeadStatus, number>
    >,
    campaigns: (await listCampaigns(prisma, { includeArchived: true }))
      .map((c) => ({
        id: c.id,
        name: c.name,
        count: campaigns.find((x) => x.campaignId === c.id)?._count._all ?? 0,
      }))
      .filter((c) => c.count > 0 || c.id === DIRECT_CAMPAIGN_ID),
  };
}

export interface CampaignLeadFilters {
  q?: string;
  status?: LeadStatus;
  manual?: boolean;
  page: number;
}

/** Leads tab of a campaign: every inquiry of the campaign, one row each, newest first. */
export async function listCampaignInquiries(
  user: CurrentUser,
  campaignId: string,
  filters: CampaignLeadFilters,
) {
  const base: Prisma.LeadWhereInput = { AND: [leadScope(user), { campaignId }] };
  const where: Prisma.LeadWhereInput = {
    AND: [
      base,
      filters.status ? { status: filters.status } : {},
      filters.q ? searchWhere(filters.q) : {},
      filters.manual ? manuallyHandledWhere : {},
    ],
  };
  const [inquiries, total, statusCounts, manualCount] = await Promise.all([
    prisma.lead.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (filters.page - 1) * LEADS_PAGE_SIZE,
      take: LEADS_PAGE_SIZE,
      select: { ...inquirySelect, _count: { select: { consultations: true } } },
    }),
    prisma.lead.count({ where }),
    prisma.lead.groupBy({ by: ["status"], where: base, _count: { _all: true } }),
    prisma.lead.count({ where: { AND: [base, manuallyHandledWhere] } }),
  ]);
  return {
    inquiries,
    total,
    manualCount,
    pages: Math.max(1, Math.ceil(total / LEADS_PAGE_SIZE)),
    statusCounts: Object.fromEntries(statusCounts.map((s) => [s.status, s._count._all])) as Partial<
      Record<LeadStatus, number>
    >,
  };
}

export async function getLeadForUser(user: CurrentUser, id: string) {
  return prisma.lead.findFirst({
    where: { AND: [leadScope(user), { id }] },
    include: {
      campaign: { select: { id: true, name: true, kind: true } },
      contact: { select: { instagram: true } },
      notes: { orderBy: { createdAt: "desc" }, include: { author: { select: { name: true } } } },
      consultations: {
        orderBy: { startsAt: "desc" },
        include: {
          tattooer: { include: { user: { select: { name: true } } } },
          tattooBookings: {
            orderBy: { sessionNumber: "asc" },
            include: {
              consentRecords: {
                orderBy: { createdAt: "desc" },
                select: { id: true, token: true, submittedAt: true },
              },
            },
          },
          followUpContacts: { orderBy: { recordedAt: "asc" } },
          attachments: {
            where: { status: { in: ["STORED", "PENDING"] } },
            orderBy: { createdAt: "asc" },
            select: { id: true, status: true, mimeType: true, caption: true },
          },
        },
      },
      // Latest 200 messages (re-sorted ascending on the page)
      messages: {
        orderBy: { sentAt: "desc" },
        take: 200,
        include: {
          sentBy: { select: { name: true } },
          voiceMemo: { select: { transcript: true } },
        },
      },
      botDisabledBy: { select: { name: true } },
      attachments: {
        where: { status: { in: ["STORED", "PENDING"] } },
        orderBy: { createdAt: "asc" },
        select: { id: true, status: true, mimeType: true, caption: true, createdAt: true },
      },
      outboundMessages: {
        where: { status: { in: ["QUEUED", "FAILED"] } },
        orderBy: { notBefore: "asc" },
        include: { template: { select: { name: true } } },
      },
    },
  });
}
