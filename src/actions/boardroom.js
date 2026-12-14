"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { parse, protectedAction, UserError } from "@/lib/action";
import { blockTimeSchema, boardroomSettingsSchema, bookingRequestSchema, reasonSchema } from "@/lib/validation";
import { logActivity, notify, notifyAdmins } from "@/lib/notify";
import { assertRequestRules, BOOKING_TX, bookingLabel, findApprovedOverlap, getBoardroom, isPastSlot, lockBoardroom } from "@/lib/boardroom";
import { dbDateToISO, isoToDbDate, timeRangeLabel } from "@/lib/dates";

const ADMIN = { role: "SUPER_ADMIN" };
const EMPLOYEE = { role: "EMPLOYEE" };

function refresh() {
  revalidatePath("/", "layout"); // sidebar pending badge + dashboards
}

/** Reject pending requests that overlap a slot that has just been taken. */
async function autoRejectOverlapping(tx, { boardroomId, date, startTime, endTime, excludeId, reason, adminId }) {
  const overlapping = await tx.boardroomBooking.findMany({
    where: {
      boardroomId,
      date: isoToDbDate(date),
      status: "PENDING",
      startMinute: { lt: endTime },
      endMinute: { gt: startTime },
      ...(excludeId ? { id: { not: excludeId } } : {}),
    },
  });
  for (const b of overlapping) {
    await tx.boardroomBooking.update({
      where: { id: b.id },
      data: { status: "REJECTED", rejectionReason: reason, reviewedById: adminId, reviewedAt: new Date() },
    });
    await notify(tx, b.userId, {
      type: "ERROR",
      title: "Boardroom request rejected",
      message: `"${b.title}" on ${bookingLabel(b)} was rejected: ${reason}`,
      link: "/my-requests",
    });
  }
  return overlapping.length;
}

// ─────────────────────────── Employee ───────────────────────────

export const requestBookingAction = protectedAction(async (user, formData) => {
  const data = parse(bookingRequestSchema, formData);
  const room = await getBoardroom();
  assertRequestRules(room, data);

  const booking = await prisma.$transaction(async (tx) => {
    await lockBoardroom(tx, room.id);
    const taken = await findApprovedOverlap(tx, { boardroomId: room.id, ...data });
    if (taken) throw new UserError("That time is no longer available. Please choose another slot.");
    const ownOverlap = await tx.boardroomBooking.findFirst({
      where: {
        userId: user.id,
        boardroomId: room.id,
        date: isoToDbDate(data.date),
        status: "PENDING",
        startMinute: { lt: data.endTime },
        endMinute: { gt: data.startTime },
      },
    });
    if (ownOverlap) throw new UserError("You already have a pending request that overlaps this time.");

    const created = await tx.boardroomBooking.create({
      data: {
        boardroomId: room.id,
        userId: user.id,
        title: data.title,
        notes: data.notes,
        attendees: data.attendees,
        date: isoToDbDate(data.date),
        startMinute: data.startTime,
        endMinute: data.endTime,
      },
    });
    await notifyAdmins(tx, {
      type: "INFO",
      title: "New boardroom request",
      message: `${user.name} requested "${created.title}" on ${bookingLabel(created)}.`,
      link: "/boardroom",
    });
    await logActivity(tx, { userId: user.id, action: "BOOKING_REQUESTED", entityType: "BoardroomBooking", entityId: created.id, description: `${user.name} requested the boardroom for ${bookingLabel(created)}` });
    return created;
  }, BOOKING_TX);
  refresh();
  return { message: "Booking request submitted. You'll be notified when it is approved or rejected.", id: booking.id };
}, EMPLOYEE);

export const withdrawRequestAction = protectedAction(async (user, bookingId) => {
  const id = z.coerce.number().int().positive().parse(bookingId);
  // Only the requester, only while still pending.
  const res = await prisma.boardroomBooking.updateMany({
    where: { id, userId: user.id, status: "PENDING" },
    data: { status: "CANCELLED", cancellationReason: "Withdrawn by employee" },
  });
  if (res.count === 0) throw new UserError("Only your own pending requests can be withdrawn.");
  await logActivity(prisma, { userId: user.id, action: "BOOKING_WITHDRAWN", entityType: "BoardroomBooking", entityId: id, description: `${user.name} withdrew booking request #${id}` });
  refresh();
  return { message: "Request withdrawn." };
});

// ─────────────────────────── Super Admin ───────────────────────────

export const approveBookingAction = protectedAction(async (admin, bookingId) => {
  const id = z.coerce.number().int().positive().parse(bookingId);
  const target = await prisma.boardroomBooking.findUnique({ where: { id }, select: { boardroomId: true } });
  if (!target) throw new UserError("Request not found.");

  const result = await prisma.$transaction(async (tx) => {
    await lockBoardroom(tx, target.boardroomId); // first statement — see BOOKING_TX
    const booking = await tx.boardroomBooking.findUnique({ where: { id }, include: { user: true } });
    if (booking.status !== "PENDING") throw new UserError(`This request is already ${booking.status.toLowerCase()}.`);
    const date = dbDateToISO(booking.date);
    if (isPastSlot(date, booking.startMinute)) throw new UserError("This request is for a time that has already started or passed. Reject it instead.");

    const clash = await findApprovedOverlap(tx, { boardroomId: booking.boardroomId, date, startTime: booking.startMinute, endTime: booking.endMinute, excludeId: id });
    if (clash) throw new UserError(`Cannot approve: it overlaps "${clash.title}" (${timeRangeLabel(clash.startMinute, clash.endMinute)}), which is already approved.`);

    const res = await tx.boardroomBooking.updateMany({
      where: { id, status: "PENDING" },
      data: { status: "APPROVED", reviewedById: admin.id, reviewedAt: new Date(), rejectionReason: null },
    });
    if (res.count === 0) throw new UserError("This request was already reviewed.");
    const rejected = await autoRejectOverlapping(tx, {
      boardroomId: booking.boardroomId,
      date,
      startTime: booking.startMinute,
      endTime: booking.endMinute,
      excludeId: id,
      reason: "The boardroom was booked for another meeting at this time.",
      adminId: admin.id,
    });
    await notify(tx, booking.userId, {
      type: "SUCCESS",
      title: "Boardroom request approved",
      message: `"${booking.title}" on ${bookingLabel(booking)} is confirmed.`,
      link: "/my-requests",
    });
    await logActivity(tx, { userId: admin.id, action: "BOOKING_APPROVED", entityType: "BoardroomBooking", entityId: id, description: `Approved ${booking.user.name}'s booking "${booking.title}" for ${bookingLabel(booking)}` });
    return { booking, rejected };
  }, BOOKING_TX);
  refresh();
  return {
    message: `Approved "${result.booking.title}".${result.rejected ? ` ${result.rejected} overlapping request(s) were automatically rejected.` : ""}`,
  };
}, ADMIN);

export const rejectBookingAction = protectedAction(async (admin, formData) => {
  const { bookingId, reason } = parse(reasonSchema, formData);
  const booking = await prisma.boardroomBooking.findUnique({ where: { id: bookingId }, include: { user: true } });
  if (!booking) throw new UserError("Request not found.");
  await prisma.$transaction(async (tx) => {
    const res = await tx.boardroomBooking.updateMany({
      where: { id: bookingId, status: "PENDING" },
      data: { status: "REJECTED", rejectionReason: reason, reviewedById: admin.id, reviewedAt: new Date() },
    });
    if (res.count === 0) throw new UserError("Only pending requests can be rejected.");
    await notify(tx, booking.userId, {
      type: "ERROR",
      title: "Boardroom request rejected",
      message: `"${booking.title}" on ${bookingLabel(booking)} was rejected${reason ? `: ${reason}` : "."}`,
      link: "/my-requests",
    });
    await logActivity(tx, { userId: admin.id, action: "BOOKING_REJECTED", entityType: "BoardroomBooking", entityId: bookingId, description: `Rejected ${booking.user.name}'s booking "${booking.title}"${reason ? ` — ${reason}` : ""}` });
  });
  refresh();
  return { message: "Request rejected. The employee has been notified." };
}, ADMIN);

export const cancelBookingAction = protectedAction(async (admin, formData) => {
  const { bookingId, reason } = parse(reasonSchema, formData);
  const booking = await prisma.boardroomBooking.findUnique({ where: { id: bookingId }, include: { user: true } });
  if (!booking) throw new UserError("Booking not found.");
  await prisma.$transaction(async (tx) => {
    const res = await tx.boardroomBooking.updateMany({
      where: { id: bookingId, status: "APPROVED" },
      data: { status: "CANCELLED", cancellationReason: reason, reviewedById: admin.id, reviewedAt: new Date() },
    });
    if (res.count === 0) throw new UserError("Only approved bookings can be cancelled.");
    if (booking.type === "MEETING" && booking.userId !== admin.id) {
      await notify(tx, booking.userId, {
        type: "WARNING",
        title: "Boardroom booking cancelled",
        message: `"${booking.title}" on ${bookingLabel(booking)} was cancelled by the admin${reason ? `: ${reason}` : "."}`,
        link: "/my-requests",
      });
    }
    await logActivity(tx, {
      userId: admin.id,
      action: "BOOKING_CANCELLED",
      entityType: "BoardroomBooking",
      entityId: bookingId,
      description: `Cancelled ${booking.type === "BLOCKED" ? "block" : "booking"} "${booking.title}" for ${bookingLabel(booking)}${reason ? ` — ${reason}` : ""}`,
    });
  });
  refresh();
  return { message: booking.type === "BLOCKED" ? "Blocked time removed." : "Booking cancelled. The employee has been notified." };
}, ADMIN);

/** Admin reschedules / edits a pending or approved booking (conflict-checked). */
export const updateBookingAction = protectedAction(async (admin, bookingId, formData) => {
  const id = z.coerce.number().int().positive().parse(bookingId);
  const data = parse(bookingRequestSchema, formData);
  const room = await getBoardroom();
  if (data.attendees > room.capacity) throw new UserError(`The boardroom seats at most ${room.capacity} people.`);
  if (isPastSlot(data.date, data.startTime)) throw new UserError("You cannot move a booking to a time that has already passed.");

  const target = await prisma.boardroomBooking.findUnique({ where: { id }, select: { boardroomId: true } });
  if (!target) throw new UserError("Booking not found.");
  const booking = await prisma.$transaction(async (tx) => {
    await lockBoardroom(tx, target.boardroomId); // first statement — see BOOKING_TX
    const existing = await tx.boardroomBooking.findUnique({ where: { id } });
    if (!["PENDING", "APPROVED"].includes(existing.status)) throw new UserError("Only pending or approved bookings can be changed.");
    const clash = await findApprovedOverlap(tx, { boardroomId: existing.boardroomId, ...data, excludeId: id });
    if (clash) throw new UserError(`That time overlaps "${clash.title}" (${timeRangeLabel(clash.startMinute, clash.endMinute)}).`);
    const updated = await tx.boardroomBooking.update({
      where: { id },
      data: { title: data.title, notes: data.notes, attendees: data.attendees, date: isoToDbDate(data.date), startMinute: data.startTime, endMinute: data.endTime },
    });
    if (existing.status === "APPROVED") {
      await autoRejectOverlapping(tx, {
        boardroomId: existing.boardroomId,
        date: data.date,
        startTime: data.startTime,
        endTime: data.endTime,
        excludeId: id,
        reason: "The boardroom was booked for another meeting at this time.",
        adminId: admin.id,
      });
    }
    if (existing.type === "MEETING" && existing.userId !== admin.id) {
      await notify(tx, existing.userId, {
        type: "INFO",
        title: "Boardroom booking updated",
        message: `The admin changed "${updated.title}" to ${bookingLabel(updated)}.`,
        link: "/my-requests",
      });
    }
    await logActivity(tx, { userId: admin.id, action: "BOOKING_UPDATED", entityType: "BoardroomBooking", entityId: id, description: `Changed booking "${updated.title}" to ${bookingLabel(updated)}` });
    return updated;
  }, BOOKING_TX);
  refresh();
  return { message: `Booking updated to ${bookingLabel(booking)}.` };
}, ADMIN);

/** Admin blocks the room (maintenance, leadership meeting …). Acts as an approved booking. */
export const blockTimeAction = protectedAction(async (admin, formData) => {
  const data = parse(blockTimeSchema, formData);
  if (isPastSlot(data.date, data.startTime)) throw new UserError("You cannot block a time that has already passed.");
  const room = await getBoardroom();
  const rejected = await prisma.$transaction(async (tx) => {
    await lockBoardroom(tx, room.id);
    const clash = await findApprovedOverlap(tx, { boardroomId: room.id, ...data });
    if (clash) throw new UserError(`That time overlaps the approved booking "${clash.title}" (${timeRangeLabel(clash.startMinute, clash.endMinute)}). Cancel it first.`);
    const block = await tx.boardroomBooking.create({
      data: {
        boardroomId: room.id,
        userId: admin.id,
        type: "BLOCKED",
        title: data.title,
        attendees: 0,
        date: isoToDbDate(data.date),
        startMinute: data.startTime,
        endMinute: data.endTime,
        status: "APPROVED",
        reviewedById: admin.id,
        reviewedAt: new Date(),
      },
    });
    const count = await autoRejectOverlapping(tx, {
      boardroomId: room.id,
      date: data.date,
      startTime: data.startTime,
      endTime: data.endTime,
      excludeId: block.id,
      reason: `The boardroom is unavailable at this time (${data.title}).`,
      adminId: admin.id,
    });
    await logActivity(tx, { userId: admin.id, action: "BOARDROOM_BLOCKED", entityType: "BoardroomBooking", entityId: block.id, description: `Blocked the boardroom for ${bookingLabel(block)} — ${data.title}` });
    return count;
  }, BOOKING_TX);
  refresh();
  return { message: `Time blocked.${rejected ? ` ${rejected} overlapping request(s) were rejected.` : ""}` };
}, ADMIN);

export const updateBoardroomSettingsAction = protectedAction(async (admin, formData) => {
  const raw = Object.fromEntries(formData.entries());
  const data = parse(boardroomSettingsSchema, {
    ...raw,
    workingDays: formData.getAll("workingDays"),
    isActive: formData.get("isActive") === "on",
  });
  const room = await getBoardroom();
  await prisma.$transaction(async (tx) => {
    await tx.boardroom.update({
      where: { id: room.id },
      data: {
        name: data.name,
        location: data.location,
        capacity: data.capacity,
        openMinute: data.openTime,
        closeMinute: data.closeTime,
        workingDays: [...new Set(data.workingDays)].sort().join(","),
        isActive: data.isActive,
        notice: data.notice,
      },
    });
    await logActivity(tx, {
      userId: admin.id,
      action: "BOARDROOM_SETTINGS",
      entityType: "Boardroom",
      entityId: room.id,
      description: `Updated boardroom availability (${timeRangeLabel(data.openTime, data.closeTime)}, ${data.isActive ? "accepting requests" : "not accepting requests"})`,
    });
  });
  refresh();
  return { message: "Boardroom availability saved." };
}, ADMIN);
