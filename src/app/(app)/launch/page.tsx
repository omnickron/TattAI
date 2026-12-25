import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { startPath } from "@/lib/users/start-page";

/** App start: opens the overview or the calendar, as each user chose in the settings. */
export default async function LaunchPage() {
  const user = await requireUser();
  const me = await prisma.user.findUnique({
    where: { id: user.id },
    select: { startPage: true },
  });
  redirect(startPath(me?.startPage));
}
