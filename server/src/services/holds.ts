import { and, eq, getTableColumns, gt, lte, sql } from "drizzle-orm";
import { config } from "../config";
import { db } from "../db/client";
import { holds, payments } from "../db/schema";
import { AppError } from "../errors";

const secondsLeft = sql<number>`greatest(0, ceil(extract(epoch from (${holds.expiresAt} - now()))))`.mapWith(Number);

/**
 * Holds a seat for HOLD_TTL_SECONDS.
 *
 * 1. Retire an expired hold on this seat, if any, so it no longer occupies the
 *    unique index.
 * 2. Insert the new hold. The partial unique index allows only one live hold per
 *    seat: concurrent inserts queue on the index, one wins, the rest insert nothing.
 *
 * There is deliberately no "check if free, then insert", which would be a race.
 */
export async function createHold(seatId: number, customerName: string) {
  const created = await db.transaction(async (tx) => {
    await tx
      .update(holds)
      .set({ status: "expired" })
      .where(and(eq(holds.seatId, seatId), eq(holds.status, "active"), lte(holds.expiresAt, sql`now()`)));

    const [hold] = await tx
      .insert(holds)
      .values({
        seatId,
        customerName,
        expiresAt: sql`now() + make_interval(secs => ${config.HOLD_TTL_SECONDS})`,
      })
      .onConflictDoNothing()
      .returning({ id: holds.id });

    return hold;
  });

  if (!created) {
    throw new AppError(409, "seat_unavailable", `Seat ${seatId} is already held or booked`);
  }
  return getHold(created.id);
}

export async function getHold(holdId: string) {
  const [row] = await db
    .select({ ...getTableColumns(holds), secondsLeft })
    .from(holds)
    .where(eq(holds.id, holdId));
  if (!row) throw new AppError(404, "hold_not_found", "Hold not found");

  const [payment] = await db.select().from(payments).where(eq(payments.holdId, holdId));
  const status = row.status === "active" && row.secondsLeft === 0 ? "expired" : row.status;

  return {
    holdId: row.id,
    seatId: row.seatId,
    name: row.customerName,
    status,
    expiresAt: row.expiresAt.toISOString(),
    // Sent as a duration so the UI countdown does not depend on the browser's clock.
    expiresInSeconds: status === "active" ? row.secondsLeft : 0,
    amount: payment?.amount ?? config.TICKET_PRICE,
  };
}

/** Lets a user give up a seat early. */
export async function releaseHold(holdId: string) {
  const released = await db
    .update(holds)
    .set({ status: "released" })
    .where(and(eq(holds.id, holdId), eq(holds.status, "active"), gt(holds.expiresAt, sql`now()`)))
    .returning({ id: holds.id });

  if (released.length === 0) {
    throw new AppError(409, "hold_not_active", "Only an active hold can be released");
  }
}
