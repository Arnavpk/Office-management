import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { prisma } from "./prisma";
import { readSession } from "./session";

const userSelect = {
  id: true,
  name: true,
  email: true,
  role: true,
  department: true,
  isActive: true,
  sessionVersion: true,
};

/**
 * The signed-in user, re-checked against the database on every request so that
 * deactivated accounts, role changes and password resets take effect immediately.
 */
export const getCurrentUser = cache(async () => {
  const session = await readSession();
  if (!session) return null;
  const user = await prisma.user.findUnique({ where: { id: session.userId }, select: userSelect });
  if (!user || !user.isActive || user.sessionVersion !== session.sessionVersion) return null;
  return user;
});

export function isAdmin(user) {
  return user?.role === "SUPER_ADMIN";
}

/** For pages: redirect to login when signed out. */
export async function requireUser() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return user;
}

/** For admin-only pages: employees are sent back to their dashboard. */
export async function requireAdmin() {
  const user = await requireUser();
  if (!isAdmin(user)) redirect("/dashboard?denied=1");
  return user;
}

/** For employee-only pages (e.g. booking form). */
export async function requireEmployee() {
  const user = await requireUser();
  if (isAdmin(user)) redirect("/dashboard");
  return user;
}
