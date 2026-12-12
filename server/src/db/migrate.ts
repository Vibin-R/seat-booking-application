/**
 * `bun run db:migrate`
 * Creates the database if it does not exist, then applies every pending migration
 * in server/drizzle. Safe to run repeatedly.
 */
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import path from "node:path";
import postgres from "postgres";
import { config } from "../config";

async function ensureDatabaseExists(databaseUrl: string) {
  const url = new URL(databaseUrl);
  const name = decodeURIComponent(url.pathname.slice(1));
  url.pathname = "/postgres";

  const admin = postgres(url.toString(), { max: 1, onnotice: () => {} });
  try {
    const found = await admin`select 1 from pg_database where datname = ${name}`;
    if (found.length === 0) {
      await admin`create database ${admin(name)}`;
      console.log(`Created database "${name}"`);
    }
  } catch (err) {
    // Hosted databases often deny access to the "postgres" database. If the target
    // really is missing, the migration below fails with a clear error.
    console.warn(`Skipped database creation check: ${(err as Error).message}`);
  } finally {
    await admin.end();
  }
}

export async function runMigrations(databaseUrl = config.DATABASE_URL) {
  await ensureDatabaseExists(databaseUrl);
  const client = postgres(databaseUrl, { max: 1, onnotice: () => {} });
  try {
    await migrate(drizzle(client), {
      migrationsFolder: path.join(import.meta.dir, "../../drizzle"),
    });
  } finally {
    await client.end();
  }
}

if (import.meta.main) {
  await runMigrations();
  console.log("Migrations applied");
}
