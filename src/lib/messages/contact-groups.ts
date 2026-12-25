import { prisma } from "@/lib/db";
import { groupWhere, parseGroupFilter } from "./groups";

/** Groups a contact belongs to (manual and automatic) and manual groups it can be added to. */
export async function contactGroups(contactId: string) {
  const groups = await prisma.contactGroup.findMany({
    orderBy: { name: "asc" },
    include: { members: { where: { contactId }, select: { contactId: true } } },
  });
  const member: { id: string; name: string; automatic: boolean }[] = [];
  const addable: { id: string; name: string }[] = [];
  for (const g of groups) {
    if (parseGroupFilter(g.filter)) {
      const n = await prisma.contact.count({ where: { AND: [{ id: contactId }, groupWhere(g)] } });
      if (n > 0) member.push({ id: g.id, name: g.name, automatic: true });
    } else if (g.members.length > 0) member.push({ id: g.id, name: g.name, automatic: false });
    else addable.push({ id: g.id, name: g.name });
  }
  return { member, addable };
}
