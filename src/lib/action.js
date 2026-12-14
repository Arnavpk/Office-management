import "server-only";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { getCurrentUser, isAdmin } from "./auth";

/** An error whose message is safe to show to the user. */
export class UserError extends Error {}

export function fieldErrorsFromZod(error) {
  const fieldErrors = {};
  for (const issue of error.issues) {
    const key = issue.path[0] ?? "_form";
    if (!fieldErrors[key]) fieldErrors[key] = issue.message;
  }
  return fieldErrors;
}

/** Parse FormData or a plain object with a zod schema; throws a validation error result. */
export function parse(schema, input) {
  const data = input instanceof FormData ? Object.fromEntries(input.entries()) : input;
  const result = schema.safeParse(data);
  if (!result.success) throw result.error;
  return result.data;
}

/**
 * Wraps a server action with authentication, role authorization and consistent error handling.
 * Every action returns { ok: true, ... } or { ok: false, error, fieldErrors? }.
 * Authorization is enforced here on the server — hiding a button in the UI is never relied on.
 */
export function protectedAction(fn, { role } = {}) {
  return async (...args) => {
    const user = await getCurrentUser();
    if (!user) return { ok: false, error: "Your session has expired. Please sign in again." };
    if (role === "SUPER_ADMIN" && !isAdmin(user)) {
      return { ok: false, error: "You do not have permission to do this." };
    }
    if (role === "EMPLOYEE" && isAdmin(user)) {
      return { ok: false, error: "This action is only available to employees." };
    }
    try {
      const result = await fn(user, ...args);
      return { ok: true, ...(result || {}) };
    } catch (error) {
      if (error instanceof z.ZodError) {
        const fieldErrors = fieldErrorsFromZod(error);
        return { ok: false, error: Object.values(fieldErrors)[0] || "Please check the form.", fieldErrors };
      }
      if (error instanceof UserError) return { ok: false, error: error.message };
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        return { ok: false, error: "A record with the same unique value already exists." };
      }
      console.error("[action error]", error);
      return { ok: false, error: "Something went wrong. Please try again." };
    }
  };
}
