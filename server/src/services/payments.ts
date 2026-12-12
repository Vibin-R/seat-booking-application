import { eq, sql } from "drizzle-orm";
import { config } from "../config";
import { db } from "../db/client";
import { holds, payments } from "../db/schema";
import { AppError } from "../errors";

/**
 * Idempotent payment: the holdId is the idempotency key.
 *
 * Everything runs in one transaction that first locks the hold row, so concurrent
 * calls for the same hold run one at a time. The first call decides the outcome and
 * stores it; every later call reads that stored row and returns it unchanged.
 * The unique constraint on payments.hold_id backs this up at the database level.
 */
export async function processPayment(holdId: string, amount: number) {
  return db.transaction(async (tx) => {
    const [hold] = await tx
      .select({
        id: holds.id,
        seatId: holds.seatId,
        status: holds.status,
        expired: sql<boolean>`${holds.expiresAt} <= now()`,
      })
      .from(holds)
      .where(eq(holds.id, holdId))
      .for("update");

    if (!hold) throw new AppError(404, "hold_not_found", "Hold not found");

    const [existing] = await tx.select().from(payments).where(eq(payments.holdId, holdId));
    if (existing) {
      if (existing.amount !== amount) {
        throw new AppError(409, "idempotency_conflict", "This hold already has a payment with a different amount");
      }
      return { payment: toResponse(existing, hold.seatId), replayed: true };
    }

    // Rejected before anything is recorded, so the caller can retry correctly.
    if (amount !== config.TICKET_PRICE) {
      throw new AppError(422, "invalid_amount", `The ticket price is ${config.TICKET_PRICE}`);
    }

    const failureReason =
      hold.status === "released" ? "hold_released" : hold.status !== "active" || hold.expired ? "hold_expired" : null;

    // A real payment gateway would be called here, passing holdId as its
    // idempotency key (see "Scaling further" in the README).
    const [payment] = await tx
      .insert(payments)
      .values({ holdId, amount, status: failureReason ? "failed" : "succeeded", failureReason })
      .returning();

    if (!failureReason) {
      await tx.update(holds).set({ status: "paid" }).where(eq(holds.id, holdId));
    } else if (hold.status === "active") {
      await tx.update(holds).set({ status: "expired" }).where(eq(holds.id, holdId));
    }

    return { payment: toResponse(payment!, hold.seatId), replayed: false };
  });
}

function toResponse(p: typeof payments.$inferSelect, seatId: number) {
  return {
    transactionId: p.id,
    holdId: p.holdId,
    seatId,
    amount: p.amount,
    status: p.status,
    failureReason: p.failureReason,
    createdAt: p.createdAt.toISOString(),
  };
}
