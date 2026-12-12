/**
 * Integration tests for the three rules, against a real Postgres.
 * Uses a separate database (<name>_test) so development data is never touched.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";

const url = new URL(process.env.DATABASE_URL ?? "postgres://postgres:postgres@localhost:5432/seat_booking");
url.pathname = `${url.pathname}_test`;
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? url.toString();

// Imported after DATABASE_URL is set.
const { runMigrations } = await import("../src/db/migrate");
const { createApp } = await import("../src/app");
const { sqlClient } = await import("../src/db/client");
const app = createApp();

beforeAll(() => runMigrations(process.env.DATABASE_URL));
beforeEach(async () => {
  await sqlClient`truncate payments, holds`;
});
afterAll(() => sqlClient.end());

const post = (path: string, body: unknown) =>
  app.request(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

async function hold(seatId: number, name = "Asha") {
  const res = await post("/holds", { seatId, name });
  return { res, body: (await res.json()) as any };
}

async function seatStatus(id: number) {
  const { seats } = (await (await app.request("/seats")).json()) as any;
  return seats.find((s: any) => s.id === id).status;
}

const expire = (holdId: string) =>
  sqlClient`update holds set expires_at = now() - interval '1 second' where id = ${holdId}`;

describe("seats", () => {
  test("there are 100 seats, all free", async () => {
    const { seats } = (await (await app.request("/seats")).json()) as any;
    expect(seats).toHaveLength(100);
    expect(seats.every((s: any) => s.status === "free")).toBe(true);
  });
});

describe("rule 1: a seat is never held or sold twice", () => {
  test("50 simultaneous holds, exactly one wins", async () => {
    const results = await Promise.all(Array.from({ length: 50 }, (_, i) => hold(7, `user-${i}`)));
    expect(results.filter((r) => r.res.status === 201)).toHaveLength(1);
    expect(results.filter((r) => r.res.status === 409)).toHaveLength(49);
  });

  test("a booked seat cannot be held, even after the original deadline", async () => {
    const { body } = await hold(8);
    await post("/payments", { holdId: body.holdId, amount: 499 });
    await expire(body.holdId);

    expect(await seatStatus(8)).toBe("booked");
    expect((await hold(8, "Ravi")).res.status).toBe(409);
  });
});

describe("rule 2: unpaid holds expire", () => {
  test("a new hold lasts 5 minutes", async () => {
    const { body } = await hold(1);
    expect(body.expiresInSeconds).toBeGreaterThan(295);
    expect(body.expiresInSeconds).toBeLessThanOrEqual(300);
    expect(await seatStatus(1)).toBe("held");
  });

  test("an expired seat is free again and only one new user can take it", async () => {
    const { body } = await hold(2);
    await expire(body.holdId);
    expect(await seatStatus(2)).toBe("free");

    const results = await Promise.all(Array.from({ length: 20 }, (_, i) => hold(2, `user-${i}`)));
    expect(results.filter((r) => r.res.status === 201)).toHaveLength(1);
  });

  test("paying an expired hold fails, and keeps failing the same way", async () => {
    const { body } = await hold(3);
    await expire(body.holdId);

    const first = await post("/payments", { holdId: body.holdId, amount: 499 });
    const second = await post("/payments", { holdId: body.holdId, amount: 499 });
    const firstBody = (await first.json()) as any;

    expect(first.status).toBe(409);
    expect(firstBody.status).toBe("failed");
    expect(firstBody.failureReason).toBe("hold_expired");
    expect(second.status).toBe(409);
    expect(await second.json()).toEqual(firstBody);
  });
});

describe("rule 3: a payment is never processed twice", () => {
  test("a duplicate call returns the same transaction", async () => {
    const { body } = await hold(4);
    const call = { holdId: body.holdId, amount: 499 };

    const first = await post("/payments", call);
    const second = await post("/payments", call);

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(first.headers.get("Idempotent-Replayed")).toBe("false");
    expect(second.headers.get("Idempotent-Replayed")).toBe("true");
    expect(await second.json()).toEqual(await first.json());
  });

  test("20 simultaneous payments create one transaction", async () => {
    const { body } = await hold(5);
    const responses = await Promise.all(
      Array.from({ length: 20 }, () => post("/payments", { holdId: body.holdId, amount: 499 })),
    );
    const payments = (await Promise.all(responses.map((r) => r.json()))) as any[];

    expect(responses.every((r) => r.status === 200)).toBe(true);
    expect(new Set(payments.map((p) => p.transactionId)).size).toBe(1);
    const [row] = await sqlClient`select count(*)::int as count from payments`;
    expect(row!.count).toBe(1);
  });

  test("reusing a hold with a different amount is rejected", async () => {
    const { body } = await hold(6);
    await post("/payments", { holdId: body.holdId, amount: 499 });
    const res = await post("/payments", { holdId: body.holdId, amount: 1 });
    expect(res.status).toBe(409);
    expect(((await res.json()) as any).error).toBe("idempotency_conflict");
  });
});

describe("input handling", () => {
  test("wrong amount is rejected and the hold can still be paid", async () => {
    const { body } = await hold(9);
    expect((await post("/payments", { holdId: body.holdId, amount: 1 })).status).toBe(422);
    expect((await post("/payments", { holdId: body.holdId, amount: 499 })).status).toBe(200);
  });

  test("bad requests get 400 / 404", async () => {
    expect((await hold(101)).res.status).toBe(400);
    expect((await hold(1, "   ")).res.status).toBe(400);
    expect((await post("/payments", { holdId: "nope", amount: 499 })).status).toBe(400);
    expect((await post("/payments", { holdId: crypto.randomUUID(), amount: 499 })).status).toBe(404);
  });

  test("releasing a hold frees the seat", async () => {
    const { body } = await hold(10);
    expect((await app.request(`/holds/${body.holdId}`, { method: "DELETE" })).status).toBe(204);
    expect(await seatStatus(10)).toBe("free");
  });
});
