"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { parse, protectedAction, UserError } from "@/lib/action";
import { assetSchema, assignAssetSchema, returnAssetSchema } from "@/lib/validation";
import { logActivity, notify } from "@/lib/notify";
import { ASSET_CONDITION_LABEL, ASSET_STATUS_LABEL } from "@/lib/constants";
import { formatDateOnly, isoToDbDate } from "@/lib/dates";

const ADMIN = { role: "SUPER_ADMIN" };

function refresh() {
  revalidatePath("/assets", "layout");
  revalidatePath("/my-assets");
  revalidatePath("/dashboard");
  revalidatePath("/reports");
}

function toDb(data) {
  return { ...data, purchaseDate: data.purchaseDate ? isoToDbDate(data.purchaseDate) : null };
}

async function assertTagFree(assetTag, exceptId) {
  const existing = await prisma.asset.findUnique({ where: { assetTag } });
  if (existing && existing.id !== exceptId) throw new UserError(`Asset ID ${assetTag} is already used by "${existing.name}".`);
}

async function getCategory(id) {
  const category = await prisma.assetCategory.findUnique({ where: { id } });
  if (!category) throw new UserError("Selected category does not exist.");
  return category;
}

export const createAssetAction = protectedAction(async (user, formData) => {
  const data = parse(assetSchema, formData);
  if (data.status === "ASSIGNED") throw new UserError("Register the asset first, then use Assign to give it to an employee.");
  const category = await getCategory(data.categoryId);
  if (!category.assignable && !data.location) throw new UserError(`${category.name} is tracked by location. Please enter its physical location.`);
  await assertTagFree(data.assetTag);

  const asset = await prisma.$transaction(async (tx) => {
    const created = await tx.asset.create({ data: toDb(data) });
    await tx.assetEvent.create({
      data: { assetId: created.id, userId: user.id, type: "CREATED", toValue: created.status, description: `Registered ${created.name} (${created.assetTag})${created.location ? ` at ${created.location}` : ""}` },
    });
    await logActivity(tx, { userId: user.id, action: "ASSET_CREATED", entityType: "Asset", entityId: created.id, description: `Registered asset ${created.assetTag} — ${created.name}` });
    return created;
  });
  refresh();
  return { message: `${asset.name} (${asset.assetTag}) registered.`, id: asset.id };
}, ADMIN);

export const updateAssetAction = protectedAction(async (user, assetId, formData) => {
  const id = z.coerce.number().int().positive().parse(assetId);
  const data = parse(assetSchema, formData);
  const asset = await prisma.asset.findUnique({
    where: { id },
    include: { assignments: { where: { returnedAt: null }, take: 1 } },
  });
  if (!asset) throw new UserError("Asset not found.");
  const assigned = asset.assignments.length > 0;
  const category = await getCategory(data.categoryId);
  await assertTagFree(data.assetTag, id);

  if (assigned && data.status !== "ASSIGNED") throw new UserError("This asset is assigned. Mark it as returned before changing its status.");
  if (!assigned && data.status === "ASSIGNED") throw new UserError("Use Assign to give this asset to an employee.");
  if (assigned && !category.assignable) throw new UserError(`${category.name} assets cannot be assigned. Return the asset before changing the category.`);
  if (!category.assignable && !data.location) throw new UserError(`${category.name} is tracked by location. Please enter its physical location.`);

  await prisma.$transaction(async (tx) => {
    await tx.asset.update({ where: { id }, data: toDb(data) });
    const events = [];
    if (asset.condition !== data.condition) {
      events.push({
        type: "CONDITION_CHANGED",
        fromValue: asset.condition,
        toValue: data.condition,
        description: `Condition changed from ${ASSET_CONDITION_LABEL[asset.condition]} to ${ASSET_CONDITION_LABEL[data.condition]}`,
      });
    }
    if (asset.status !== data.status) {
      events.push({
        type: "STATUS_CHANGED",
        fromValue: asset.status,
        toValue: data.status,
        description: `Status changed from ${ASSET_STATUS_LABEL[asset.status]} to ${ASSET_STATUS_LABEL[data.status]}`,
      });
    }
    const detailFields = ["name", "categoryId", "assetTag", "brandModel", "serialNumber", "location", "remarks"];
    const changed = detailFields.filter((f) => String(asset[f] ?? "") !== String(data[f] ?? ""));
    const oldDate = asset.purchaseDate ? asset.purchaseDate.toISOString().slice(0, 10) : null;
    if (oldDate !== data.purchaseDate) changed.push("purchaseDate");
    if (changed.length) {
      events.push({ type: "UPDATED", description: `Updated ${changed.join(", ")}${changed.includes("location") ? ` (location: ${data.location || "—"})` : ""}` });
    }
    for (const e of events) await tx.assetEvent.create({ data: { assetId: id, userId: user.id, ...e } });
    await logActivity(tx, { userId: user.id, action: "ASSET_UPDATED", entityType: "Asset", entityId: id, description: `Updated asset ${data.assetTag}${events.length ? `: ${events.map((e) => e.description).join("; ")}` : ""}` });
  });
  refresh();
  return { message: "Asset updated." };
}, ADMIN);

export const assignAssetAction = protectedAction(async (user, formData) => {
  const data = parse(assignAssetSchema, formData);

  const result = await prisma.$transaction(async (tx) => {
    const asset = await tx.asset.findUnique({ where: { id: data.assetId }, include: { category: true } });
    if (!asset || !asset.isActive) throw new UserError("Asset not found or archived.");
    if (!asset.category.assignable) throw new UserError(`${asset.category.name} is tracked by location and cannot be assigned to a person.`);
    const employee = await tx.user.findUnique({ where: { id: data.userId } });
    if (!employee || !employee.isActive) throw new UserError("Selected employee is not active.");

    // Conditional update: only one assignment can win, even if two admins click at once.
    const res = await tx.asset.updateMany({
      where: { id: asset.id, status: "AVAILABLE", isActive: true },
      data: { status: "ASSIGNED", condition: data.conditionAtAssignment },
    });
    if (res.count === 0) throw new UserError(`${asset.assetTag} is not available (current status: ${ASSET_STATUS_LABEL[asset.status]}).`);

    const assignment = await tx.assetAssignment.create({
      data: {
        assetId: asset.id,
        userId: employee.id,
        assignedById: user.id,
        assignedAt: isoToDbDate(data.assignedAt),
        expectedReturnDate: data.expectedReturnDate ? isoToDbDate(data.expectedReturnDate) : null,
        conditionAtAssignment: data.conditionAtAssignment,
        notes: data.notes,
      },
    });
    await tx.assetEvent.create({
      data: { assetId: asset.id, userId: user.id, type: "ASSIGNED", fromValue: "AVAILABLE", toValue: "ASSIGNED", description: `Assigned to ${employee.name} on ${formatDateOnly(data.assignedAt)}` },
    });
    if (asset.condition !== data.conditionAtAssignment) {
      await tx.assetEvent.create({
        data: {
          assetId: asset.id,
          userId: user.id,
          type: "CONDITION_CHANGED",
          fromValue: asset.condition,
          toValue: data.conditionAtAssignment,
          description: `Condition recorded as ${ASSET_CONDITION_LABEL[data.conditionAtAssignment]} at assignment`,
        },
      });
    }
    await notify(tx, employee.id, {
      type: "INFO",
      title: "Asset assigned to you",
      message: `${asset.name} (${asset.assetTag}) has been assigned to you.`,
      link: "/my-assets",
    });
    await logActivity(tx, { userId: user.id, action: "ASSET_ASSIGNED", entityType: "Asset", entityId: asset.id, description: `Assigned ${asset.assetTag} to ${employee.name}` });
    return { asset, employee, assignment };
  });
  refresh();
  return { message: `${result.asset.name} assigned to ${result.employee.name}.` };
}, ADMIN);

export const returnAssetAction = protectedAction(async (user, formData) => {
  const data = parse(returnAssetSchema, formData);

  const result = await prisma.$transaction(async (tx) => {
    const assignment = await tx.assetAssignment.findUnique({ where: { id: data.assignmentId }, include: { asset: true, user: true } });
    if (!assignment) throw new UserError("Assignment not found.");
    if (assignment.returnedAt) throw new UserError("This asset has already been returned.");
    const assignedISO = assignment.assignedAt.toISOString().slice(0, 10);
    if (data.returnedAt < assignedISO) throw new UserError("Return date cannot be before the assignment date.");

    const closed = await tx.assetAssignment.updateMany({
      where: { id: assignment.id, returnedAt: null },
      data: { returnedAt: isoToDbDate(data.returnedAt), conditionAtReturn: data.conditionAtReturn, returnNotes: data.returnNotes },
    });
    if (closed.count === 0) throw new UserError("This asset has already been returned.");

    const nextStatus = data.conditionAtReturn === "GOOD" ? "AVAILABLE" : "UNDER_MAINTENANCE";
    await tx.asset.update({ where: { id: assignment.assetId }, data: { status: nextStatus, condition: data.conditionAtReturn } });
    await tx.assetEvent.create({
      data: {
        assetId: assignment.assetId,
        userId: user.id,
        type: "RETURNED",
        fromValue: "ASSIGNED",
        toValue: nextStatus,
        description: `Returned by ${assignment.user.name} in ${ASSET_CONDITION_LABEL[data.conditionAtReturn]} condition${data.returnNotes ? ` — ${data.returnNotes}` : ""}`,
      },
    });
    if (assignment.asset.condition !== data.conditionAtReturn) {
      await tx.assetEvent.create({
        data: {
          assetId: assignment.assetId,
          userId: user.id,
          type: "CONDITION_CHANGED",
          fromValue: assignment.asset.condition,
          toValue: data.conditionAtReturn,
          description: `Condition changed to ${ASSET_CONDITION_LABEL[data.conditionAtReturn]} on return`,
        },
      });
    }
    await notify(tx, assignment.userId, {
      type: "INFO",
      title: "Asset return recorded",
      message: `${assignment.asset.name} (${assignment.asset.assetTag}) has been marked as returned.`,
      link: "/my-assets",
    });
    await logActivity(tx, {
      userId: user.id,
      action: "ASSET_RETURNED",
      entityType: "Asset",
      entityId: assignment.assetId,
      description: `${assignment.asset.assetTag} returned by ${assignment.user.name} (${ASSET_CONDITION_LABEL[data.conditionAtReturn]})`,
    });
    return { assignment, nextStatus };
  });
  refresh();
  return {
    message:
      result.nextStatus === "AVAILABLE"
        ? `${result.assignment.asset.name} returned and available again.`
        : `${result.assignment.asset.name} returned and moved to Under Maintenance.`,
  };
}, ADMIN);

export const archiveAssetAction = protectedAction(async (user, assetId) => {
  const id = z.coerce.number().int().positive().parse(assetId);
  const asset = await prisma.asset.findUnique({ where: { id } });
  if (!asset) throw new UserError("Asset not found.");
  if (asset.status === "ASSIGNED") throw new UserError("Mark this asset as returned before archiving it.");
  await prisma.$transaction(async (tx) => {
    await tx.asset.update({ where: { id }, data: { isActive: false } });
    await tx.assetEvent.create({ data: { assetId: id, userId: user.id, type: "ARCHIVED", description: "Asset archived" } });
    await logActivity(tx, { userId: user.id, action: "ASSET_ARCHIVED", entityType: "Asset", entityId: id, description: `Archived asset ${asset.assetTag}` });
  });
  refresh();
  return { message: `${asset.assetTag} archived. Its history is kept.` };
}, ADMIN);

export const restoreAssetAction = protectedAction(async (user, assetId) => {
  const id = z.coerce.number().int().positive().parse(assetId);
  const asset = await prisma.asset.findUnique({ where: { id } });
  if (!asset) throw new UserError("Asset not found.");
  await prisma.$transaction(async (tx) => {
    await tx.asset.update({ where: { id }, data: { isActive: true } });
    await tx.assetEvent.create({ data: { assetId: id, userId: user.id, type: "RESTORED", description: "Asset restored from archive" } });
    await logActivity(tx, { userId: user.id, action: "ASSET_RESTORED", entityType: "Asset", entityId: id, description: `Restored asset ${asset.assetTag}` });
  });
  refresh();
  return { message: `${asset.assetTag} restored.` };
}, ADMIN);
