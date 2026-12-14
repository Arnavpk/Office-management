"use client";

import { Loader2, Save } from "lucide-react";
import { updateBoardroomSettingsAction } from "@/actions/boardroom";
import { useServerAction } from "@/components/common/use-action";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { WEEKDAYS } from "@/lib/constants";
import { minutesToHHMM, minutesToLabel } from "@/lib/dates";

export function AvailabilityForm({ room }) {
  const { run, pending, fieldErrors } = useServerAction(updateBoardroomSettingsAction);
  const times = [];
  for (let m = 6 * 60; m <= 23 * 60; m += 30) times.push(m);

  return (
    <form noValidate
      className="grid max-w-2xl gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        run(new FormData(e.currentTarget));
      }}
    >
      <label className="flex items-start gap-3 rounded-lg border p-4">
        <input type="checkbox" name="isActive" defaultChecked={room.isActive} className="mt-0.5 size-4 accent-emerald-600" />
        <span className="text-sm">
          <span className="font-medium">Accepting booking requests</span>
          <span className="block text-muted-foreground">Turn off to stop new requests (e.g. during renovation). Existing bookings are not affected.</span>
        </span>
      </label>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Boardroom name" htmlFor="name" error={fieldErrors.name} required>
          <Input id="name" name="name" defaultValue={room.name} />
        </Field>
        <Field label="Location" htmlFor="location" error={fieldErrors.location}>
          <Input id="location" name="location" defaultValue={room.location || ""} />
        </Field>
        <Field label="Seating capacity" htmlFor="capacity" error={fieldErrors.capacity} required>
          <Input id="capacity" name="capacity" type="number" min="1" defaultValue={room.capacity} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Opens at" htmlFor="openTime" error={fieldErrors.openTime} required>
            <NativeSelect id="openTime" name="openTime" defaultValue={room.openTime}>
              {times.map((m) => (
                <option key={m} value={minutesToHHMM(m)}>
                  {minutesToLabel(m)}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field label="Closes at" htmlFor="closeTime" error={fieldErrors.closeTime} required>
            <NativeSelect id="closeTime" name="closeTime" defaultValue={room.closeTime}>
              {times.map((m) => (
                <option key={m} value={minutesToHHMM(m)}>
                  {minutesToLabel(m)}
                </option>
              ))}
            </NativeSelect>
          </Field>
        </div>
      </div>
      <Field label="Working days" error={fieldErrors.workingDays} required>
        <div className="flex flex-wrap gap-2">
          {WEEKDAYS.map((d) => (
            <label key={d.value} className="flex cursor-pointer items-center gap-2 rounded-md border px-3 py-1.5 text-sm has-[:checked]:border-zinc-900 has-[:checked]:bg-zinc-900 has-[:checked]:text-white">
              <input type="checkbox" name="workingDays" value={d.value} defaultChecked={room.workingDays.includes(d.value)} className="sr-only" />
              {d.short}
            </label>
          ))}
        </div>
      </Field>
      <Field label="Notice for employees" htmlFor="notice" error={fieldErrors.notice} hint="Optional — shown on the booking page.">
        <Input id="notice" name="notice" defaultValue={room.notice || ""} maxLength={255} placeholder="e.g. Projector under repair this week" />
      </Field>
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? <Loader2 className="animate-spin" /> : <Save />}
          Save availability
        </Button>
      </div>
    </form>
  );
}
