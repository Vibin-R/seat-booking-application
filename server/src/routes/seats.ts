import { Hono } from "hono";
import { config } from "../config";
import { listSeats } from "../services/seats";

export const seatRoutes = new Hono().get("/", async (c) =>
  c.json({
    seats: await listSeats(),
    price: config.TICKET_PRICE,
    holdTtlSeconds: config.HOLD_TTL_SECONDS,
  }),
);
