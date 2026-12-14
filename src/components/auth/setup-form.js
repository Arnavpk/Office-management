"use client";

import { useActionState } from "react";
import { AlertCircle, Loader2, ShieldCheck } from "lucide-react";
import { setupAdminAction } from "@/actions/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/field";
import { Alert } from "@/components/ui/alert";

export function SetupForm() {
  const [state, formAction, pending] = useActionState(setupAdminAction, null);
  const errors = state?.fieldErrors || {};

  return (
    <form action={formAction} className="grid gap-4" noValidate>
      {state?.error && (
        <Alert variant="danger">
          <AlertCircle />
          <span>{state.error}</span>
        </Alert>
      )}
      <Field label="Name" hint="The Super Admin account is created for Avinash.">
        <Input value="Avinash" disabled readOnly />
      </Field>
      <Field label="Role">
        <Input value="Super Admin" disabled readOnly />
      </Field>
      <Field label="Email" htmlFor="email" error={errors.email} required>
        <Input id="email" name="email" type="email" autoComplete="username" defaultValue={state?.email} aria-invalid={!!errors.email} />
      </Field>
      <Field label="Password" htmlFor="password" error={errors.password} hint="At least 8 characters, with letters and numbers." required>
        <Input id="password" name="password" type="password" autoComplete="new-password" aria-invalid={!!errors.password} />
      </Field>
      <Field label="Confirm password" htmlFor="confirmPassword" error={errors.confirmPassword} required>
        <Input id="confirmPassword" name="confirmPassword" type="password" autoComplete="new-password" aria-invalid={!!errors.confirmPassword} />
      </Field>
      <Field label="Setup token" htmlFor="setupToken" error={errors.setupToken} hint="The SETUP_TOKEN value from the server's .env file." required>
        <Input id="setupToken" name="setupToken" type="password" autoComplete="off" aria-invalid={!!errors.setupToken} />
      </Field>
      <label className="flex items-start gap-2.5 rounded-lg border p-3 text-sm">
        <input type="checkbox" name="loadSampleData" defaultChecked className="mt-0.5 size-4 accent-zinc-900" />
        <span>
          <span className="font-medium">Load sample inventory and assets</span>
          <span className="block text-muted-foreground">Adds example HK, stationery and pantry items plus office assets. You can edit or archive them later.</span>
        </span>
      </label>
      <Button type="submit" className="w-full" disabled={pending}>
        {pending ? <Loader2 className="animate-spin" /> : <ShieldCheck />}
        Create Super Admin account
      </Button>
    </form>
  );
}
