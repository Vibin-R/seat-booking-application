import { createApp } from "./app";
import { config } from "./config";
import { sqlClient } from "./db/client";

const app = createApp({ logRequests: true });
const server = Bun.serve({ port: config.PORT, fetch: app.fetch });
console.log(`API listening on http://localhost:${server.port}`);

async function shutdown() {
  await server.stop(); // finish in-flight requests first
  await sqlClient.end({ timeout: 5 });
  process.exit(0);
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);