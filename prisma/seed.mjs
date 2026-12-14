// Seeds reference data only (inventory categories, asset categories, boardroom).
// The Super Admin is created through the secure /setup page, never with a hardcoded password.
import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import { PrismaMariaDb } from "@prisma/adapter-mariadb";
import { ensureReferenceData } from "../src/lib/seed-data.mjs";

const prisma = new PrismaClient({ adapter: new PrismaMariaDb(process.env.DATABASE_URL) });

try {
  await ensureReferenceData(prisma);
  console.log("✔ Reference data ready (inventory categories, asset categories, boardroom).");
  const admin = await prisma.user.findFirst({ where: { role: "SUPER_ADMIN" } });
  if (!admin) console.log("→ Next: start the app and open /setup to create the Super Admin account (Avinash).");
} finally {
  await prisma.$disconnect();
}
