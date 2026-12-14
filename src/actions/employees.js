"use server";

import bcrypt from "bcryptjs";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { parse, protectedAction, UserError } from "@/lib/action";
import { employeeSchema, newEmployeeSchema, resetPasswordSchema } from "@/lib/validation";
import { logActivity, notify } from "@/lib/notify";

const ADMIN = { role: "SUPER_ADMIN" };
const idSchema = z.coerce.number().int().positive();

function refresh() {
  revalidatePath("/employees");
  revalidatePath("/assets", "layout");
}

async function getEmployee(id) {
  const user = await prisma.user.findUnique({ where: { id } });
  if (!user) throw new UserError("Employee not found.");
  if (user.role === "SUPER_ADMIN") throw new UserError("The Super Admin account is managed from Settings.");
  return user;
}

async function assertEmailFree(email, exceptId) {
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing && existing.id !== exceptId) throw new UserError("Another account already uses this email.");
}

export const createEmployeeAction = protectedAction(async (admin, formData) => {
  const data = parse(newEmployeeSchema, formData);
  await assertEmailFree(data.email);
  const { password, ...rest } = data;
  const user = await prisma.$transaction(async (tx) => {
    const created = await tx.user.create({ data: { ...rest, role: "EMPLOYEE", passwordHash: await bcrypt.hash(password, 12) } });
    await notify(tx, created.id, {
      type: "INFO",
      title: `Welcome, ${created.name.split(" ")[0]}!`,
      message: "Use this app to record inventory usage, see your assets and book the boardroom.",
      link: "/dashboard",
    });
    await logActivity(tx, { userId: admin.id, action: "EMPLOYEE_CREATED", entityType: "User", entityId: created.id, description: `Added employee ${created.name} (${created.email})` });
    return created;
  });
  refresh();
  return { message: `${user.name} added. Share their email and password with them.` };
}, ADMIN);

export const updateEmployeeAction = protectedAction(async (admin, employeeId, formData) => {
  const id = idSchema.parse(employeeId);
  const data = parse(employeeSchema, formData);
  await getEmployee(id);
  await assertEmailFree(data.email, id);
  await prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id }, data });
    await logActivity(tx, { userId: admin.id, action: "EMPLOYEE_UPDATED", entityType: "User", entityId: id, description: `Updated employee ${data.name}` });
  });
  refresh();
  return { message: "Employee updated." };
}, ADMIN);

export const resetEmployeePasswordAction = protectedAction(async (admin, employeeId, formData) => {
  const id = idSchema.parse(employeeId);
  const { password } = parse(resetPasswordSchema, formData);
  const user = await getEmployee(id);
  await prisma.$transaction(async (tx) => {
    // Bumping sessionVersion signs the employee out on every device.
    await tx.user.update({ where: { id }, data: { passwordHash: await bcrypt.hash(password, 12), sessionVersion: { increment: 1 } } });
    await logActivity(tx, { userId: admin.id, action: "PASSWORD_RESET", entityType: "User", entityId: id, description: `Reset password for ${user.name}` });
  });
  return { message: `Password reset for ${user.name}. They have been signed out everywhere.` };
}, ADMIN);

/** Deactivate instead of delete: history (usage, bookings, assignments) must stay intact. */
export const setEmployeeActiveAction = protectedAction(async (admin, employeeId, active) => {
  const id = idSchema.parse(employeeId);
  const isActive = z.boolean().parse(active);
  const user = await getEmployee(id);
  if (!isActive) {
    const openAssets = await prisma.assetAssignment.count({ where: { userId: id, returnedAt: null } });
    if (openAssets > 0) throw new UserError(`${user.name} still has ${openAssets} asset(s) assigned. Mark them as returned first.`);
  }
  await prisma.$transaction(async (tx) => {
    await tx.user.update({ where: { id }, data: { isActive, ...(isActive ? {} : { sessionVersion: { increment: 1 } }) } });
    if (!isActive) {
      // Pending requests from a deactivated employee are withdrawn.
      await tx.boardroomBooking.updateMany({ where: { userId: id, status: "PENDING" }, data: { status: "CANCELLED", cancellationReason: "Employee account deactivated" } });
    }
    await logActivity(tx, { userId: admin.id, action: isActive ? "EMPLOYEE_ACTIVATED" : "EMPLOYEE_DEACTIVATED", entityType: "User", entityId: id, description: `${isActive ? "Re-activated" : "Deactivated"} employee ${user.name}` });
  });
  refresh();
  revalidatePath("/", "layout");
  return { message: isActive ? `${user.name} can sign in again.` : `${user.name} has been deactivated and signed out.` };
}, ADMIN);
