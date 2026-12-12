import { sql } from "drizzle-orm";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { HTTPException } from "hono/http-exception";
import { logger } from "hono/logger";
import { secureHeaders } from "hono/secure-headers";
import { db } from "./db/client";
import { AppError } from "./errors";
import { holdRoutes } from "./routes/holds";
import { paymentRoutes } from "./routes/payments";
import { seatRoutes } from "./routes/seats";

export function createApp({ logRequests = false } = {}) {
  const app = new Hono();

  if (logRequests) app.use(logger());
  app.use(secureHeaders());
  app.use(
    bodyLimit({
      maxSize: 10 * 1024,
      onError: (c) => c.json({ error: "payload_too_large", message: "Request body is too large" }, 413),
    }),
  );

  app.get("/health", async (c) => {
    await db.execute(sql`select 1`);
    return c.json({ ok: true });
  });
  app.route("/seats", seatRoutes);
  app.route("/holds", holdRoutes);
  app.route("/payments", paymentRoutes);

  app.notFound((c) => c.json({ error: "not_found", message: "Not found" }, 404));
  app.onError((err, c) => {
    if (err instanceof AppError) return c.json({ error: err.code, message: err.message }, err.status);
    if (err instanceof HTTPException) return c.json({ error: "bad_request", message: err.message }, err.status);
    console.error(err);
    return c.json({ error: "internal_error", message: "Something went wrong" }, 500);
  });

  return app;
}
