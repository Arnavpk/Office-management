import "server-only";
import { prisma } from "./prisma";
import { UserError } from "./action";
import { SLOT_MINUTES } from "./constants";
import { addDaysISO, dbDateToISO, formatDateOnly, isoToDbDate, minutesToHHMM, nowMinutes, timeRangeLabel, todayISO, weekdayOfISO } from "./dates";

export const MAX_DAYS_AHEAD = 90;

/**
 * Transaction options for anything that checks-then-writes bookings.
 * READ COMMITTED + taking the boardroom lock as the FIRST statement guarantees every
 * read after the lock sees the latest committed bookings (MySQL's default REPEATABLE READ
 * would otherwise keep a stale snapshot taken before the lock was granted).
 */
export const BOOKING_TX = { isolationLevel: "ReadCommitted", timeout: 15000, maxWait: 10000 };

export async function getBoardroom(db = prisma) {
  const room = await db.boardroom.findFirst({ orderBy: { id: "asc" } });
  if (!room) throw new UserError("No boardroom is configured. Run the database seed.");
  return room;
}

export function serializeBoardroom(room) {
  return {
    id: room.id,
    name: room.name,
    location: room.location,
    capacity: room.capacity,
    openMinute: room.openMinute,
    closeMinute: room.closeMinute,
    openTime: minutesToHHMM(room.openMinute),
    closeTime: minutesToHHMM(room.closeMinute),
    workingDays: room.workingDays.split(",").filter(Boolean).map(Number),
    isActive: room.isActive,
    notice: room.notice,
  };
}

export function bookingLabel(b) {
  const iso = typeof b.date === "string" ? b.date : dbDateToISO(b.date);
  return `${formatDateOnly(iso)}, ${timeRangeLabel(b.startMinute, b.endMinute)}`;
}

/** True when the slot has already started (or ended) in the office time zone. */
export function isPastSlot(dateISO, startMinute) {
  const today = todayISO();
  if (dateISO < today) return true;
  return dateISO === today && startMinute <= nowMinutes();
}

/** Rules an employee request must satisfy (working day, opening hours, not past, capacity, slot grid). */
export function assertRequestRules(room, { date, startTime, endTime, attendees }) {
  const r = serializeBoardroom(room);
  if (!r.isActive) throw new UserError(r.notice ? `The boardroom is not accepting requests: ${r.notice}` : "The boardroom is not accepting booking requests right now.");
  if (date > addDaysISO(todayISO(), MAX_DAYS_AHEAD)) throw new UserError(`Bookings can be requested up to ${MAX_DAYS_AHEAD} days ahead.`);
  if (!r.workingDays.includes(weekdayOfISO(date))) throw new UserError("The boardroom is closed on this day.");
  if (startTime % SLOT_MINUTES || endTime % SLOT_MINUTES) throw new UserError(`Times must be in ${SLOT_MINUTES}-minute steps.`);
  if (startTime < r.openMinute || endTime > r.closeMinute) {
    throw new UserError(`The boardroom is available between ${timeRangeLabel(r.openMinute, r.closeMinute)}.`);
  }
  if (isPastSlot(date, startTime)) throw new UserError("You cannot book a time that has already passed.");
  if (attendees != null && attendees > r.capacity) throw new UserError(`The boardroom seats at most ${r.capacity} people.`);
}

/** Approved bookings (including admin blocks) that overlap [start, end) on the date. */
export async function findApprovedOverlap(db, { boardroomId, date, startTime, endTime, excludeId }) {
  return db.boardroomBooking.findFirst({
    where: {
      boardroomId,
      date: isoToDbDate(date),
      status: "APPROVED",
      startMinute: { lt: endTime },
      endMinute: { gt: startTime },
      ...(excludeId ? { id: { not: excludeId } } : {}),
    },
  });
}

/**
 * Serialise all approvals/blocks for a boardroom: row lock on the boardroom record
 * so two admins (or two clicks) can never approve overlapping requests at the same time.
 * Must be the first statement of the transaction.
 */
export async function lockBoardroom(tx, boardroomId) {
  await tx.$queryRaw`SELECT id FROM Boardroom WHERE id = ${boardroomId} FOR UPDATE`;
}

/** Day view data for the booking page: every slot between opening and closing with its state. */
export async function getDaySlots(room, dateISO, userId) {
  const bookings = await prisma.boardroomBooking.findMany({
    where: { boardroomId: room.id, date: isoToDbDate(dateISO), status: { in: ["APPROVED", "PENDING"] } },
    select: { id: true, status: true, type: true, startMinute: true, endMinute: true, userId: true, title: true },
    orderBy: { startMinute: "asc" },
  });
  const r = serializeBoardroom(room);
  const closedDay = !r.workingDays.includes(weekdayOfISO(dateISO));
  const slots = [];
  for (let m = r.openMinute; m < r.closeMinute; m += SLOT_MINUTES) {
    const end = m + SLOT_MINUTES;
    const covering = bookings.filter((b) => b.startMinute < end && b.endMinute > m);
    const approved = covering.find((b) => b.status === "APPROVED");
    const mine = covering.find((b) => b.userId === userId && b.status === "PENDING");
    let state = "free";
    if (closedDay) state = "closed";
    else if (approved) state = approved.type === "BLOCKED" ? "blocked" : "booked";
    else if (isPastSlot(dateISO, m)) state = "past";
    else if (mine) state = "mine";
    else if (covering.some((b) => b.status === "PENDING")) state = "requested";
    slots.push({ minute: m, state });
  }
  return { slots, closedDay };
}
