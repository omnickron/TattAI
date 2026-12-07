/**
 * Compact days: among the free times, the bot prefers those right before or after an
 * appointment the tattooer already has – for the person the fair distribution would pick at
 * that time. The fair choice itself does not change; it only decides which times are
 * offered first, so days with much free time do not get gaps in the middle.
 */
import { chooseTattooer, type FairnessMember } from "./fairness";
import type { Interval, PooledSlot } from "./slots";

const MIN = 60_000;
/** Slot grid of the free times: a gap below buffer + one step still counts as "right after". */
const STEP_MIN = 15;

export interface CompactInput {
  slots: PooledSlot[];
  members: FairnessMember[];
  /** Existing appointments (consultations and timed tattoo sessions) per tattooer */
  booked: Map<string, Interval[]>;
  /** Buffer in minutes per tattooer */
  bufferMinutes: Map<string, number>;
}

/** Start times (ms) at which the fairly chosen tattooer gets a back-to-back appointment. */
export function backToBackStarts(input: CompactInput): Set<number> {
  const out = new Set<number>();
  for (const slot of input.slots) {
    // Same choice as the booking (random tie-break fixed: it only changes the ranking)
    const winner = chooseTattooer(
      input.members,
      slot.tattooers.map((t) => t.tattooerId),
      () => 0,
    );
    if (!winner) continue;
    const end = slot.tattooers.find((t) => t.tattooerId === winner.tattooerId)?.end;
    if (!end) continue;
    const reach = ((input.bufferMinutes.get(winner.tattooerId) ?? 0) + STEP_MIN) * MIN;
    const adjacent = (input.booked.get(winner.tattooerId) ?? []).some((b) => {
      const after = slot.start.getTime() - b.end.getTime();
      const before = b.start.getTime() - end.getTime();
      return (after >= 0 && after < reach) || (before >= 0 && before < reach);
    });
    if (adjacent) out.add(slot.start.getTime());
  }
  return out;
}
