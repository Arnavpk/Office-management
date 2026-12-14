import "dotenv/config";
import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "node prisma/seed.mjs",
  },
  datasource: {
    // Read lazily so `npm install` (which runs `prisma generate`) works before .env exists.
    url: process.env.DATABASE_URL ?? "",
  },
});
