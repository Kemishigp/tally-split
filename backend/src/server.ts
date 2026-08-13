import { createServer } from "node:http";
import { createApp } from "./api/app.js";
import { connectMemory, connectReal } from "./db/connection.js";
import { PostgresRepository } from "./db/postgresRepository.js";
import { GroupService } from "./service/groupService.js";
import { createHub } from "./ws/hub.js";

const PORT = Number(process.env.PORT ?? 4300);
const DB_SOURCE = process.env.DB_SOURCE ?? "memory";
const JWT_SECRET = process.env.JWT_SECRET ?? "dev-secret-do-not-use-in-production";

async function main() {
  if (DB_SOURCE === "memory") {
    console.log("[tally-split] Using pg-mem (zero-setup, real SQL engine, in-process) -- set DB_SOURCE=real for an actual Postgres database");
  } else {
    console.log("[tally-split] Connecting to Postgres via DATABASE_URL");
  }
  const pool = DB_SOURCE === "real" ? await connectReal() : await connectMemory();
  const repo = new PostgresRepository(pool);

  const httpServer = createServer();
  const hub = createHub(httpServer, JWT_SECRET);
  const service = new GroupService(repo, JWT_SECRET, (groupId) => hub.notifyGroupChanged(groupId));

  const app = createApp(service, JWT_SECRET);
  httpServer.on("request", app);

  httpServer.listen(PORT, () => {
    console.log(`[tally-split] API + WebSocket listening on http://localhost:${PORT}`);
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
