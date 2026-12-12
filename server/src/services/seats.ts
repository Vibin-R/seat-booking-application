import { and, asc, eq, gt, or, sql } from "drizzle-orm";
import { db } from "../db/client";
import { holds, seats } from "../db/schema";

export type SeatState = "free" | "held" | "booked";

/**
 * Expiry is evaluated at read time: a hold past its deadline is simply not joined,
 * so the seat shows as free the moment it expires. No cron job is needed.
 */
export async function listSeats(): Promise<{ id: number; status: SeatState }[]> {
  const rows = await db
    .select({ id: seats.id, holdStatus: holds.status })
    .from(seats)
    .leftJoin(
      holds,
      and(
        eq(holds.seatId, seats.id),
        or(eq(holds.status, "paid"), and(eq(holds.status, "active"), gt(holds.expiresAt, sql`now()`))),
      ),
    )
    .orderBy(asc(seats.id));

  return rows.map((r) => ({
    id: r.id,
    status: r.holdStatus === "paid" ? "booked" : r.holdStatus === "active" ? "held" : "free",
  }));
}
