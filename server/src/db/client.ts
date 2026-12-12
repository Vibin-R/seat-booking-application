import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { config } from "../config";
import * as schema from "./schema";

export const sqlClient = postgres(config.DATABASE_URL, {
  max: config.DB_POOL_SIZE,
  connect_timeout: 10,
  onnotice: () => {},
});

export const db = drizzle(sqlClient, { schema });
