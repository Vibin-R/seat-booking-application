import { z } from "zod";

// Bun loads .env from the project root automatically.
const schema = z.object({
  DATABASE_URL: z.url().default("postgres://postgres:postgres@localhost:5432/seat_booking"),
  PORT: z.coerce.number().int().min(0).default(3001),
  DB_POOL_SIZE: z.coerce.number().int().positive().default(10),
  HOLD_TTL_SECONDS: z.coerce.number().int().positive().default(300),
  TICKET_PRICE: z.coerce.number().int().positive().default(499),
});

export const config = schema.parse(process.env);
