import { sql } from "drizzle-orm";
import {
  check,
  index,
  integer,
  pgEnum,
  pgTable,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";

export const holdStatus = pgEnum("hold_status", ["active", "paid", "expired", "released"]);
export const paymentStatus = pgEnum("payment_status", ["succeeded", "failed"]);

export const seats = pgTable("seats", {
  id: integer("id").primaryKey(),
});

export const holds = pgTable(
  "holds",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    seatId: integer("seat_id")
      .notNull()
      .references(() => seats.id),
    customerName: varchar("customer_name", { length: 100 }).notNull(),
    status: holdStatus("status").notNull().default("active"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    // RULE 1: at most one live (held or sold) hold per seat. Postgres enforces this
    // even when many requests, from many API instances, arrive at the same instant.
    uniqueIndex("holds_one_live_per_seat")
      .on(t.seatId)
      .where(sql`${t.status} in ('active', 'paid')`),
    index("holds_seat_id_idx").on(t.seatId),
  ],
);

export const payments = pgTable(
  "payments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    // RULE 3: one payment per hold, ever.
    holdId: uuid("hold_id")
      .notNull()
      .unique("payments_hold_id_unique")
      .references(() => holds.id),
    amount: integer("amount").notNull(),
    status: paymentStatus("status").notNull(),
    failureReason: varchar("failure_reason", { length: 50 }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [check("payments_amount_positive", sql`${t.amount} > 0`)],
);
