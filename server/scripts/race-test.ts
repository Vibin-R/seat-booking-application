/**
 * `bun run race-test`
 * Sends 50 hold requests for the same seat at the same time. Exactly 1 must succeed.
 *
 * By default it starts its own API on a random port (only Postgres needs to be up).
 * Set API_URL=http://localhost:3001 to aim it at a running server instead.
 */
import { createApp } from "../src/app";
import { sqlClient } from "../src/db/client";

const REQUESTS = 50;

const server = process.env.API_URL ? null : Bun.serve({ port: 0, fetch: createApp().fetch });
const api = process.env.API_URL ?? `http://localhost:${server!.port}`;

async function main(): Promise<boolean> {
  const res = await fetch(`${api}/seats`);
  if (!res.ok) throw new Error(`GET /seats returned ${res.status}. Did you run "bun run db:migrate"?`);
  const { seats } = (await res.json()) as { seats: { id: number; status: string }[] };

  // A free seat each time, so the test gives the same result on every run.
  const free = seats.filter((s) => s.status === "free");
  const seat = free[Math.floor(Math.random() * free.length)];
  if (!seat) throw new Error("No free seat left to test with. Wait for holds to expire.");

  console.log(`Sending ${REQUESTS} simultaneous hold requests for seat ${seat.id} to ${api}`);

  const results = await Promise.all(
    Array.from({ length: REQUESTS }, async (_, i) => {
      const r = await fetch(`${api}/holds`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ seatId: seat.id, name: `racer-${i + 1}` }),
      });
      return { status: r.status, body: (await r.json()) as { holdId?: string } };
    }),
  );

  const won = results.filter((r) => r.status === 201);
  const rejected = results.filter((r) => r.status === 409);
  const errored = REQUESTS - won.length - rejected.length;

  console.log(`  succeeded: ${won.length}`);
  console.log(`  rejected (seat taken): ${rejected.length}`);
  console.log(`  errors: ${errored}`);

  // Give the seat back so repeated runs do not fill the venue.
  for (const w of won) await fetch(`${api}/holds/${w.body.holdId}`, { method: "DELETE" });

  return won.length === 1 && errored === 0;
}

let passed = false;
try {
  passed = await main();
  console.log(passed ? "PASS: exactly 1 request succeeded" : "FAIL: expected exactly 1 success and no errors");
} catch (err) {
  console.error(`FAIL: ${(err as Error).message}`);
} finally {
  await server?.stop(true);
  await sqlClient.end({ timeout: 5 });
}
process.exit(passed ? 0 : 1);
