// Seeds reference data only (inventory categories, asset categories, boardroom).
// The Super Admin is created through the secure /setup page, never with a hardcoded password.
import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { buildDbConfig } from "../src/lib/db-config.mjs";

function createAdapter() {
  const { pool, schema } = buildDbConfig();
  return new PrismaPg(pool, schema ? { schema } : undefined);
}
import { ensureReferenceData } from "../src/lib/seed-data.mjs";

const prisma = new PrismaClient({ adapter: createAdapter() });

try {
  await ensureReferenceData(prisma);
  console.log("✔ Reference data ready (inventory categories, asset categories, boardroom).");
  const admin = await prisma.user.findFirst({ where: { role: "SUPER_ADMIN" } });
  if (!admin) console.log("→ Next: start the app and open /setup to create the Super Admin account (Avinash).");
} finally {
  await prisma.$disconnect();
}
