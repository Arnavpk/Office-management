
import "server-only";

import { PrismaClient } from "@prisma/client";
import { PrismaMariaDb } from "@prisma/adapter-mariadb";

function createPrismaClient() {
  const databaseUrl = process.env.DATABASE_URL;

  if (!databaseUrl) {
    throw new Error("DATABASE_URL is not configured");
  }

  const url = new URL(databaseUrl);

  const adapter = new PrismaMariaDb({
    host: url.hostname,
    port: Number(url.port || 3306),
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database: decodeURIComponent(url.pathname.slice(1)),

    // Conservative connection pool for Vercel
    connectionLimit: 1,
    acquireTimeout: 30000,
    connectTimeout: 10000,
    idleTimeout: 60,
  });

  return new PrismaClient({
    adapter,
    log:
      process.env.NODE_ENV === "development"
        ? ["warn", "error"]
        : ["error"],
  });
}

const globalForPrisma = globalThis;

export const prisma =
  globalForPrisma.__oms_prisma || createPrismaClient();

// Reuse Prisma Client within the same serverless instance
globalForPrisma.__oms_prisma = prisma;
