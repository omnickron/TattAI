/**
 * Reminder for tattooers with unfinished consultations (decision of 26.12.2026): a popup on
 * app start when one open consultation is at least 7 days old or 5 or more are open.
 */
export const OVERDUE_DAYS = 7;
export const OVERDUE_COUNT = 5;

export function needsOutcomeReminder(
  open: { count: number; oldestEndsAt: Date | null },
  now: Date,
): boolean {
  if (open.count >= OVERDUE_COUNT) return true;
  if (!open.oldestEndsAt) return false;
  return now.getTime() - open.oldestEndsAt.getTime() >= OVERDUE_DAYS * 24 * 60 * 60 * 1000;
}
