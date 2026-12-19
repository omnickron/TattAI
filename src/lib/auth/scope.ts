import type { Prisma } from "@/generated/prisma/client";

/** What the scope rules need to know about the signed-in user. */
export interface ScopeUser {
  role: string;
  tattooerProfile?: { id: string } | null;
}

/**
 * Leads a user may see: the admin all, a tattooer those with an own consultation and new
 * inquiries of known customers assigned to them.
 */
export function leadScope(user: ScopeUser): Prisma.LeadWhereInput {
  // Test customers of the bot test are never shown
  if (user.role === "ADMIN") return { isTest: false };
  const tattooerId = user.tattooerProfile?.id;
  if (!tattooerId) return { id: "__none__" };
  return {
    isTest: false,
    OR: [{ consultations: { some: { tattooerId } } }, { assignedTattooerId: tattooerId }],
  };
}
