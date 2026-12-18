import { defineConfig } from "prisma/config";
import { databaseUrl } from "./prisma/path.ts";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "node prisma/seed.ts",
  },
  datasource: { url: databaseUrl },
});
