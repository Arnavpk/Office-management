"use client";

import { useState } from "react";
import { KeyRound, Loader2, MoreHorizontal, Pencil, UserCheck, UserX } from "lucide-react";
import { createEmployeeAction, resetEmployeePasswordAction, setEmployeeActiveAction, updateEmployeeAction } from "@/actions/employees";
import { useServerAction } from "@/components/common/use-action";
import { ConfirmDialog } from "@/components/common/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";

function generatePassword() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
  const arr = new Uint32Array(10);
  crypto.getRandomValues(arr);
  let p = Array.from(arr, (n) => chars[n % chars.length]).join("");
  if (!/\d/.test(p)) p = p.slice(0, -1) + "7";
  if (!/[A-Za-z]/.test(p)) p = "a" + p.slice(1);
  return p;
}

function PasswordField({ error, label = "Password" }) {
  const [value, setValue] = useState("");
  return (
    <Field label={label} htmlFor="password" error={error} hint="At least 8 characters with letters and numbers. Share it with the employee securely." required>
      <div className="flex gap-2">
        <Input id="password" name="password" type="text" value={value} onChange={(e) => setValue(e.target.value)} autoComplete="new-password" className="font-mono" />
        <Button type="button" variant="outline" onClick={() => setValue(generatePassword())}>
          Generate
        </Button>
      </div>
    </Field>
  );
}

export function EmployeeFormDialog({ employee, trigger, open: controlledOpen, onOpenChange }) {
  const [innerOpen, setInnerOpen] = useState(false);
  const open = controlledOpen ?? innerOpen;
  const setOpen = onOpenChange ?? setInnerOpen;
  const editing = !!employee;
  const { run, pending, fieldErrors, setFieldErrors } = useServerAction(editing ? updateEmployeeAction.bind(null, employee.id) : createEmployeeAction, {
    onSuccess: () => setOpen(false),
  });

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) setFieldErrors({});
      }}
    >
      {trigger && <DialogTrigger asChild>{trigger}</DialogTrigger>}
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{editing ? `Edit ${employee.name}` : "Add employee"}</DialogTitle>
          <DialogDescription>{editing ? "Update the employee's details." : "Create a login for a new employee."}</DialogDescription>
        </DialogHeader>
        <form noValidate
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            run(new FormData(e.currentTarget));
          }}
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Full name" htmlFor="name" error={fieldErrors.name} required>
              <Input id="name" name="name" defaultValue={employee?.name} autoFocus />
            </Field>
            <Field label="Email (login)" htmlFor="email" error={fieldErrors.email} required>
              <Input id="email" name="email" type="email" defaultValue={employee?.email} />
            </Field>
            <Field label="Department" htmlFor="department" error={fieldErrors.department}>
              <Input id="department" name="department" defaultValue={employee?.department || ""} placeholder="Optional" />
            </Field>
            <Field label="Phone" htmlFor="phone" error={fieldErrors.phone}>
              <Input id="phone" name="phone" type="tel" defaultValue={employee?.phone || ""} placeholder="Optional" />
            </Field>
          </div>
          {!editing && <PasswordField error={fieldErrors.password} />}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              {pending && <Loader2 className="animate-spin" />}
              {editing ? "Save changes" : "Add employee"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function EmployeeRowActions({ employee }) {
  const [dialog, setDialog] = useState(null);
  const reset = useServerAction(resetEmployeePasswordAction.bind(null, employee.id), { onSuccess: () => setDialog(null) });
  const toggle = useServerAction(setEmployeeActiveAction, { onSuccess: () => setDialog(null) });
  const set = (name) => (o) => setDialog(o ? name : null);

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${employee.name}`}>
            <MoreHorizontal />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={() => setDialog("edit")}>
            <Pencil /> Edit details
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setDialog("reset")}>
            <KeyRound /> Reset password
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          {employee.isActive ? (
            <DropdownMenuItem variant="destructive" onSelect={() => setDialog("toggle")}>
              <UserX /> Deactivate
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem onSelect={() => toggle.run(employee.id, true)}>
              <UserCheck /> Re-activate
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>

      {dialog === "edit" && <EmployeeFormDialog employee={employee} open onOpenChange={set("edit")} />}

      <Dialog open={dialog === "reset"} onOpenChange={set("reset")}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Reset password</DialogTitle>
            <DialogDescription>Set a new password for {employee.name}. They will be signed out of all devices.</DialogDescription>
          </DialogHeader>
          <form noValidate
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              reset.run(new FormData(e.currentTarget));
            }}
          >
            <PasswordField error={reset.fieldErrors.password} label="New password" />
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setDialog(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={reset.pending}>
                {reset.pending && <Loader2 className="animate-spin" />}
                Reset password
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={dialog === "toggle"}
        onOpenChange={set("toggle")}
        title={`Deactivate ${employee.name}?`}
        description="They will be signed out and can no longer log in. Their usage, asset and booking history is kept. Pending boardroom requests are withdrawn."
        confirmLabel="Deactivate"
        destructive
        pending={toggle.pending}
        onConfirm={() => toggle.run(employee.id, false)}
      />
    </>
  );
}
