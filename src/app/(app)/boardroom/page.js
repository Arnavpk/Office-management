import { AlertTriangle, CalendarClock, CalendarDays, Clock, Users } from "lucide-react";
import { requireAdmin } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { param } from "@/lib/utils";
import { addDaysISO, dbDateToISO, formatDateOnly, formatDateTime, isValidISODate, isoToDbDate, startOfWeekISO, timeRangeLabel, todayISO, zonedDayEnd, zonedDayStart } from "@/lib/dates";
import { BOOKING_STATUS_LABEL } from "@/lib/constants";
import { getBoardroom, isPastSlot, serializeBoardroom } from "@/lib/boardroom";
import { PageHeader } from "@/components/common/page-header";
import { TabLinks } from "@/components/common/tab-links";
import { EmptyState } from "@/components/common/empty-state";
import { FilterBar } from "@/components/common/filter-bar";
import { BookingStatusBadge } from "@/components/common/status-badges";
import { Pagination, PAGE_SIZE, pageFromParams } from "@/components/common/pagination";
import { ReviewActions } from "@/components/boardroom/review-actions";
import { BookingAdminActions } from "@/components/boardroom/booking-admin-actions";
import { BlockTimeDialog } from "@/components/boardroom/block-time-dialog";
import { AvailabilityForm } from "@/components/boardroom/availability-form";
import { WeekCalendar } from "@/components/boardroom/week-calendar";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export const metadata = { title: "Boardroom" };

function serializeBooking(b) {
  const date = dbDateToISO(b.date);
  return {
    id: b.id,
    date,
    startMinute: b.startMinute,
    endMinute: b.endMinute,
    title: b.title,
    notes: b.notes,
    attendees: b.attendees,
    status: b.status,
    type: b.type,
    userName: b.user?.name,
    when: `${formatDateOnly(date)}, ${timeRangeLabel(b.startMinute, b.endMinute)}`,
  };
}

export default async function BoardroomAdminPage({ searchParams }) {
  await requireAdmin();
  const sp = await searchParams;
  const tab = ["requests", "calendar", "all", "availability"].includes(param(sp, "tab")) ? param(sp, "tab") : "requests";
  const room = serializeBoardroom(await getBoardroom());
  const today = todayISO();
  const pendingCount = await prisma.boardroomBooking.count({ where: { status: "PENDING" } });

  return (
    <>
      <PageHeader
        title={room.name}
        description={`${room.location ? `${room.location} · ` : ""}Seats ${room.capacity} · Open ${timeRangeLabel(room.openMinute, room.closeMinute)}`}
        actions={<BlockTimeDialog room={room} today={today} />}
      />
      {!room.isActive && (
        <Alert variant="warning" className="mb-4">
          <AlertTriangle />
          <span>The boardroom is currently not accepting new requests. Change this under Availability.</span>
        </Alert>
      )}
      <TabLinks
        active={tab}
        tabs={[
          { value: "requests", label: "Pending requests", href: "/boardroom", count: pendingCount, countTone: pendingCount ? "warning" : undefined },
          { value: "calendar", label: "Calendar", href: "/boardroom?tab=calendar" },
          { value: "all", label: "All bookings", href: "/boardroom?tab=all" },
          { value: "availability", label: "Availability", href: "/boardroom?tab=availability" },
        ]}
      />
      {tab === "requests" && <PendingRequests room={room} />}
      {tab === "calendar" && <Calendar room={room} sp={sp} today={today} />}
      {tab === "all" && <AllBookings room={room} sp={sp} today={today} />}
      {tab === "availability" && (
        <Card>
          <CardContent>
            <AvailabilityForm room={room} />
          </CardContent>
        </Card>
      )}
    </>
  );
}

async function PendingRequests({ room }) {
  const pending = await prisma.boardroomBooking.findMany({
    where: { status: "PENDING" },
    include: { user: { select: { name: true, department: true } } },
    orderBy: [{ date: "asc" }, { startMinute: "asc" }],
  });
  if (pending.length === 0) {
    return (
      <Card>
        <EmptyState icon={CalendarClock} title="No pending requests" description="New booking requests from employees will appear here." />
      </Card>
    );
  }
  const dates = [...new Set(pending.map((p) => dbDateToISO(p.date)))];
  const approved = await prisma.boardroomBooking.findMany({
    where: { status: "APPROVED", date: { in: dates.map(isoToDbDate) } },
    select: { date: true, startMinute: true, endMinute: true, title: true },
  });

  return (
    <div className="grid gap-3">
      {pending.map((p) => {
        const b = serializeBooking(p);
        const overlaps = (o) => dbDateToISO(o.date) === b.date && o.startMinute < b.endMinute && o.endMinute > b.startMinute;
        const clash = approved.find(overlaps);
        const competing = pending.filter((o) => o.id !== p.id && overlaps(o)).length;
        const past = isPastSlot(b.date, b.startMinute);
        const hint = clash ? `Overlaps approved "${clash.title}"` : past ? "Time has passed" : undefined;
        return (
          <Card key={p.id}>
            <CardContent className="flex flex-col gap-4 py-4 md:flex-row md:items-center">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-semibold">{b.title}</p>
                  {clash && <Badge variant="danger">Conflicts with approved booking</Badge>}
                  {!clash && competing > 0 && <Badge variant="warning">{competing} other request(s) for this time</Badge>}
                  {past && <Badge variant="neutral">Time passed</Badge>}
                </div>
                <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
                  <span className="flex items-center gap-1.5">
                    <CalendarDays className="size-3.5" />
                    {formatDateOnly(b.date)}
                  </span>
                  <span className="flex items-center gap-1.5">
                    <Clock className="size-3.5" />
                    {timeRangeLabel(b.startMinute, b.endMinute)}
                  </span>
                  <span className="flex items-center gap-1.5">
                    <Users className="size-3.5" />
                    {b.attendees} attendee{b.attendees === 1 ? "" : "s"}
                  </span>
                </div>
                <p className="mt-1.5 text-sm">
                  <span className="font-medium">{p.user.name}</span>
                  {p.user.department && <span className="text-muted-foreground"> · {p.user.department}</span>}
                  <span className="text-muted-foreground"> · requested {formatDateTime(p.createdAt)}</span>
                </p>
                {b.notes && <p className="mt-1.5 text-sm text-muted-foreground">“{b.notes}”</p>}
                {clash && <p className="mt-1.5 text-xs text-red-700">Overlaps “{clash.title}” ({timeRangeLabel(clash.startMinute, clash.endMinute)}). Reject this request or reschedule it.</p>}
              </div>
              <div className="flex items-center gap-1">
                <ReviewActions booking={b} canApprove={!clash && !past} approveHint={hint} />
                <BookingAdminActions booking={b} room={room} />
              </div>
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}

async function Calendar({ room, sp, today }) {
  const weekParam = param(sp, "week");
  const weekStart = startOfWeekISO(isValidISODate(weekParam) ? weekParam : today);
  const bookings = await prisma.boardroomBooking.findMany({
    where: {
      status: { in: ["APPROVED", "PENDING"] },
      date: { gte: isoToDbDate(weekStart), lte: isoToDbDate(addDaysISO(weekStart, 6)) },
    },
    include: { user: { select: { name: true } } },
    orderBy: [{ date: "asc" }, { startMinute: "asc" }],
  });
  return (
    <Card>
      <CardContent>
        <WeekCalendar weekStart={weekStart} today={today} room={room} bookings={bookings.map(serializeBooking)} />
      </CardContent>
    </Card>
  );
}

async function AllBookings({ room, sp, today }) {
  const status = param(sp, "status");
  const when = param(sp, "when") || "upcoming";
  const q = param(sp, "q").trim();
  const from = param(sp, "from");
  const to = param(sp, "to");
  const page = pageFromParams(sp);

  const where = {
    ...(BOOKING_STATUS_LABEL[status] ? { status } : {}),
    ...(when === "upcoming" ? { date: { gte: isoToDbDate(today) } } : when === "past" ? { date: { lt: isoToDbDate(today) } } : {}),
    ...(isValidISODate(from) || isValidISODate(to)
      ? { date: { ...(isValidISODate(from) ? { gte: isoToDbDate(from) } : {}), ...(isValidISODate(to) ? { lte: isoToDbDate(to) } : {}) } }
      : {}),
    ...(q ? { OR: [{ title: { contains: q, mode: "insensitive" } }, { user: { name: { contains: q, mode: "insensitive" } } }] } : {}),
  };
  const [rows, total] = await Promise.all([
    prisma.boardroomBooking.findMany({
      where,
      include: { user: { select: { name: true } }, reviewedBy: { select: { name: true } } },
      orderBy: when === "past" ? [{ date: "desc" }, { startMinute: "desc" }] : [{ date: "asc" }, { startMinute: "asc" }],
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    }),
    prisma.boardroomBooking.count({ where }),
  ]);

  return (
    <Card>
      <div className="border-b p-3">
        <FilterBar
          placeholder="Search title or employee…"
          dateRange
          filters={[
            { name: "when", label: "Upcoming", options: [{ value: "past", label: "Past" }, { value: "all", label: "All dates" }] },
            { name: "status", label: "All statuses", options: Object.entries(BOOKING_STATUS_LABEL).map(([value, label]) => ({ value, label })) },
          ]}
        />
      </div>
      {rows.length === 0 ? (
        <EmptyState icon={CalendarDays} title="No bookings found" />
      ) : (
        <>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Date & time</TableHead>
                <TableHead>Meeting</TableHead>
                <TableHead className="hidden md:table-cell">Requested by</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="hidden lg:table-cell">Note</TableHead>
                <TableHead className="text-right">
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => {
                const b = serializeBooking(r);
                const editable = ["APPROVED", "PENDING"].includes(r.status) && !isPastSlot(b.date, b.endMinute);
                return (
                  <TableRow key={r.id}>
                    <TableCell className="whitespace-nowrap">
                      <p className="font-medium">{formatDateOnly(b.date)}</p>
                      <p className="text-xs text-muted-foreground">{timeRangeLabel(b.startMinute, b.endMinute)}</p>
                    </TableCell>
                    <TableCell>
                      <p className="font-medium">{b.title}</p>
                      <p className="text-xs text-muted-foreground">{r.type === "BLOCKED" ? "Blocked by admin" : `${r.attendees} attendees`}</p>
                    </TableCell>
                    <TableCell className="hidden md:table-cell">{r.user.name}</TableCell>
                    <TableCell>
                      {r.type === "BLOCKED" && r.status === "APPROVED" ? <Badge variant="neutral">Blocked</Badge> : <BookingStatusBadge status={r.status} />}
                    </TableCell>
                    <TableCell className="hidden max-w-xs truncate text-xs text-muted-foreground lg:table-cell">
                      {r.rejectionReason || r.cancellationReason || (r.reviewedBy ? `Reviewed by ${r.reviewedBy.name}` : "—")}
                    </TableCell>
                    <TableCell className="text-right">{editable && <BookingAdminActions booking={b} room={room} />}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
          <Pagination page={page} total={total} basePath="/boardroom" params={{ tab: "all", status, when: param(sp, "when"), q, from, to }} />
        </>
      )}
    </Card>
  );
}
