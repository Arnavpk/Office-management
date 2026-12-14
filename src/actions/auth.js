"use server";

import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { createSession, deleteSession } from "@/lib/session";
import { fieldErrorsFromZod, protectedAction, parse, UserError } from "@/lib/action";
import { changePasswordSchema, loginSchema, setupSchema } from "@/lib/validation";
import { logActivity } from "@/lib/notify";
import { ensureReferenceData, loadSampleData } from "@/lib/seed-data.mjs";

const SUPER_ADMIN_NAME = "Avinash";
// Compared against when the email does not exist, so response time doesn't reveal valid emails.
const DUMMY_HASH = bcrypt.hashSync(crypto.randomBytes(16).toString("hex"), 12);

// Simple in-memory throttle against password guessing (per email + IP).
const attempts = new Map();
const WINDOW_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 8;

function throttleKey(email, ip) {
  return `${email}|${ip}`;
}
function isLocked(key) {
  const entry = attempts.get(key);
  if (!entry) return false;
  if (Date.now() - entry.first > WINDOW_MS) {
    attempts.delete(key);
    return false;
  }
  return entry.count >= MAX_ATTEMPTS;
}
function recordFailure(key) {
  const entry = attempts.get(key);
  if (!entry || Date.now() - entry.first > WINDOW_MS) attempts.set(key, { count: 1, first: Date.now() });
  else entry.count += 1;
}

async function clientIp() {
  const { headers } = await import("next/headers");
  const h = await headers();
  return (h.get("x-forwarded-for") || "").split(",")[0].trim() || h.get("x-real-ip") || "local";
}

export async function loginAction(_prev, formData) {
  const parsed = loginSchema.safeParse(Object.fromEntries(formData.entries()));
  if (!parsed.success) return { ok: false, fieldErrors: fieldErrorsFromZod(parsed.error) };
  const { email, password } = parsed.data;

  const key = throttleKey(email, await clientIp());
  if (isLocked(key)) {
    return { ok: false, error: "Too many failed attempts. Please wait 15 minutes and try again." };
  }

  const user = await prisma.user.findUnique({ where: { email } });
  const valid = await bcrypt.compare(password, user?.passwordHash || DUMMY_HASH);
  if (!user || !valid) {
    recordFailure(key);
    return { ok: false, error: "Incorrect email or password.", email };
  }
  if (!user.isActive) {
    return { ok: false, error: "Your account has been deactivated. Please contact the administrator.", email };
  }

  attempts.delete(key);
  await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
  await logActivity(prisma, { userId: user.id, action: "LOGIN", entityType: "User", entityId: user.id, description: `${user.name} signed in` });
  await createSession(user);
  const next = String(formData.get("next") || "");
  redirect(next.startsWith("/") && !next.startsWith("//") && !next.startsWith("/login") ? next : "/dashboard");
}

export async function logoutAction() {
  await deleteSession();
  redirect("/login");
}

function tokensMatch(given, expected) {
  const a = crypto.createHash("sha256").update(String(given)).digest();
  const b = crypto.createHash("sha256").update(String(expected)).digest();
  return crypto.timingSafeEqual(a, b);
}

/**
 * First-run setup: creates the Super Admin (Avinash).
 * Requires the SETUP_TOKEN from the server's environment, and only works while no Super Admin exists.
 */
export async function setupAdminAction(_prev, formData) {
  const expected = process.env.SETUP_TOKEN;
  if (!expected || expected.length < 12) {
    return { ok: false, error: "SETUP_TOKEN is not configured on the server (min 12 characters). Add it to your .env file and restart." };
  }

  const raw = Object.fromEntries(formData.entries());
  const parsed = setupSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, fieldErrors: fieldErrorsFromZod(parsed.error), email: raw.email };
  const { setupToken, email, password, loadSampleData: withSample } = parsed.data;

  if (!tokensMatch(setupToken, expected)) {
    return { ok: false, fieldErrors: { setupToken: "Setup token is incorrect" }, email };
  }

  const passwordHash = await bcrypt.hash(password, 12);
  let admin;
  try {
    admin = await prisma.$transaction(async (tx) => {
      const existing = await tx.user.count({ where: { role: "SUPER_ADMIN" } });
      if (existing > 0) throw new UserError("Setup has already been completed.");
      await ensureReferenceData(tx);
      const created = await tx.user.create({
        data: { name: SUPER_ADMIN_NAME, email, passwordHash, role: "SUPER_ADMIN", department: "Administration" },
      });
      if (withSample) await loadSampleData(tx, created.id);
      await logActivity(tx, {
        userId: created.id,
        action: "SETUP",
        entityType: "User",
        entityId: created.id,
        description: `Super Admin account created for ${SUPER_ADMIN_NAME}${withSample ? " with sample data" : ""}`,
      });
      return created;
    }, { timeout: 30000 });
  } catch (e) {
    if (e instanceof UserError) return { ok: false, error: e.message };
    if (e?.code === "P2002") return { ok: false, fieldErrors: { email: "This email is already in use" }, email };
    console.error(e);
    return { ok: false, error: "Setup failed. Check the server logs and database connection." };
  }

  await createSession(admin);
  redirect("/dashboard?welcome=1");
}

export const changePasswordAction = protectedAction(async (user, formData) => {
  const data = parse(changePasswordSchema, formData);
  const record = await prisma.user.findUnique({ where: { id: user.id } });
  if (!(await bcrypt.compare(data.currentPassword, record.passwordHash))) {
    throw new UserError("Current password is incorrect.");
  }
  const updated = await prisma.user.update({
    where: { id: user.id },
    data: { passwordHash: await bcrypt.hash(data.newPassword, 12), sessionVersion: { increment: 1 } },
  });
  await logActivity(prisma, { userId: user.id, action: "PASSWORD_CHANGED", entityType: "User", entityId: user.id, description: `${user.name} changed their password` });
  // Other devices are signed out; keep this one signed in with a fresh session.
  await createSession(updated);
  return { message: "Password updated." };
});

/** Super Admin can correct their own email / phone from Settings. */
export const updateMyProfileAction = protectedAction(
  async (user, formData) => {
    const schema = z.object({
      email: z.string().trim().toLowerCase().pipe(z.email("Enter a valid email address")),
      phone: z.string().trim().max(20).optional().transform((v) => v || null),
    });
    const data = parse(schema, formData);
    const existing = await prisma.user.findUnique({ where: { email: data.email } });
    if (existing && existing.id !== user.id) throw new UserError("Another account already uses this email.");
    await prisma.user.update({ where: { id: user.id }, data });
    await logActivity(prisma, { userId: user.id, action: "PROFILE_UPDATED", entityType: "User", entityId: user.id, description: `${user.name} updated their profile` });
    return { message: "Profile updated." };
  },
  { role: "SUPER_ADMIN" }
);
