import { Hono } from "hono";
import { z } from "zod";
import { processPayment } from "../services/payments";
import { validate } from "./validate";

const paymentCall = z.object({
  holdId: z.uuid(),
  amount: z.number().int().positive(),
});

export const paymentRoutes = new Hono().post("/", validate("json", paymentCall), async (c) => {
  const { holdId, amount } = c.req.valid("json");
  const { payment, replayed } = await processPayment(holdId, amount);

  // A repeat gets the same status code and body as the original; only this header differs.
  c.header("Idempotent-Replayed", String(replayed));
  return c.json(payment, payment.status === "succeeded" ? 200 : 409);
});
