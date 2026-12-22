import type { Prisma } from "@/generated/prisma/client";

/**
 * The main contact list shows people who booked something (any of their inquiries has a
 * consultation, incl. walk-in tattoo appointments) and everyone created by hand. Plain
 * inquiries live in their campaign, or show with "Auch Leads" (decision of 22.12.2026).
 */
export const listedContactWhere: Prisma.LeadWhereInput = {
  contact: {
    leads: { some: { OR: [{ consultations: { some: {} } }, { source: "MANUAL" }] } },
  },
};
