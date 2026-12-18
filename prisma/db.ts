import { PrismaBetterSqlite3 } from "@prisma/adapter-better-sqlite3";
import { PrismaClient } from "../generated/prisma/client.ts";
import { databaseUrl } from "./path.ts";

export function openDatabase(readonly = true, url = databaseUrl) {
  const adapter = new PrismaBetterSqlite3({
    url,
    readonly,
    fileMustExist: true,
  });
  return new PrismaClient({ adapter });
}

// Keep one read-only client per server process, including during hot reloads.
const server = globalThis as typeof globalThis & { pathoshield?: PrismaClient };
export function database() {
  return (server.pathoshield ??= openDatabase());
}
