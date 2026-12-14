import { AlertTriangle, Info } from "lucide-react";
import { requireEmployee } from "@/lib/auth";
import { param } from "@/lib/utils";
import { addDaysISO, isValidISODate, timeRangeLabel, todayISO } from "@/lib/dates";
import { getBoardroom, getDaySlots, MAX_DAYS_AHEAD, serializeBoardroom } from "@/lib/boardroom";
import { WEEKDAYS } from "@/lib/constants";
import { PageHeader } from "@/components/common/page-header";
import { BookingForm } from "@/components/boardroom/booking-form";
import { Alert } from "@/components/ui/alert";

export const metadata = { title: "Boardroom Booking" };

export default async function BookBoardroomPage({ searchParams }) {
  const user = await requireEmployee();
  const sp = await searchParams;
  const roomRecord = await getBoardroom();
  const room = serializeBoardroom(roomRecord);
  const today = todayISO();
  const maxDate = addDaysISO(today, MAX_DAYS_AHEAD);
  let date = param(sp, "date");
  if (!isValidISODate(date) || date < today || date > maxDate) date = today;
  const { slots, closedDay } = await getDaySlots(roomRecord, date, user.id);
  const days = WEEKDAYS.filter((d) => room.workingDays.includes(d.value)).map((d) => d.short).join(", ");

  return (
    <>
      <PageHeader
        title="Book the boardroom"
        description={`${room.name}${room.location ? ` · ${room.location}` : ""} · Seats ${room.capacity} · ${days}, ${timeRangeLabel(room.openMinute, room.closeMinute)}`}
      />
      {room.notice && (
        <Alert variant="info" className="mb-4">
          <Info />
          <span>{room.notice}</span>
        </Alert>
      )}
      {!room.isActive ? (
        <Alert variant="warning">
          <AlertTriangle />
          <span>The boardroom is not accepting booking requests right now. Please check back later or contact the admin.</span>
        </Alert>
      ) : (
        <BookingForm room={room} date={date} minDate={today} maxDate={maxDate} slots={slots} closedDay={closedDay} />
      )}
    </>
  );
}
