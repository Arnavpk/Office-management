"use client";

import { useState } from "react";
import { Loader2, Lock } from "lucide-react";
import { blockTimeAction } from "@/actions/boardroom";
import { useServerAction } from "@/components/common/use-action";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { minutesToHHMM, minutesToLabel } from "@/lib/dates";

export function BlockTimeDialog({ room, today }) {
  const [open, setOpen] = useState(false);
  const { run, pending, fieldErrors, setFieldErrors } = useServerAction(blockTimeAction, { onSuccess: () => setOpen(false) });
  const times = [];
  for (let m = room.openMinute; m <= room.closeMinute; m += 30) times.push(m);

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) setFieldErrors({});
      }}
    >
      <DialogTrigger asChild>
        <Button variant="outline">
          <Lock /> Block time
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Block the boardroom</DialogTitle>
          <DialogDescription>Mark a time as unavailable (maintenance, leadership meeting, event). Overlapping pending requests are rejected automatically.</DialogDescription>
        </DialogHeader>
        <form noValidate
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            run(new FormData(e.currentTarget));
          }}
        >
          <Field label="Reason" htmlFor="block-title" error={fieldErrors.title} required>
            <Input id="block-title" name="title" placeholder="e.g. AC maintenance" maxLength={150} />
          </Field>
          <div className="grid grid-cols-3 gap-3">
            <Field label="Date" htmlFor="block-date" error={fieldErrors.date} required>
              <Input id="block-date" name="date" type="date" min={today} defaultValue={today} />
            </Field>
            <Field label="From" htmlFor="block-start" error={fieldErrors.startTime} required>
              <NativeSelect id="block-start" name="startTime" defaultValue={minutesToHHMM(room.openMinute)}>
                {times.slice(0, -1).map((m) => (
                  <option key={m} value={minutesToHHMM(m)}>
                    {minutesToLabel(m)}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field label="To" htmlFor="block-end" error={fieldErrors.endTime} required>
              <NativeSelect id="block-end" name="endTime" defaultValue={minutesToHHMM(room.closeMinute)}>
                {times.slice(1).map((m) => (
                  <option key={m} value={minutesToHHMM(m)}>
                    {minutesToLabel(m)}
                  </option>
                ))}
              </NativeSelect>
            </Field>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              {pending && <Loader2 className="animate-spin" />}
              Block time
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
