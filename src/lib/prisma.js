import "server-only";
import { PrismaClient } from "@prisma/client";
import { PrismaMariaDb } from "@prisma/adapter-mariadb";

function createClient() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not set");
  const adapter = new PrismaMariaDb(process.env.DATABASE_URL);
  return new PrismaClient({
    adapter,
    log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  });
}

const globalForPrisma = globalThis;
export const prisma = globalForPrisma.__oms_prisma ?? createClient();
if (process.env.NODE_ENV !== "production") globalForPrisma.__oms_prisma = prisma;
