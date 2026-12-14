import { z } from "zod";
import { ASSET_CONDITIONS, ASSET_STATUSES, UNITS } from "./constants";
import { hhmmToMinutes, isValidISODate } from "./dates";

const trimmed = (max, label) =>
  z
    .string({ error: `${label} is required` })
    .trim()
    .min(1, `${label} is required`)
    .max(max, `${label} must be at most ${max} characters`);

const optionalText = (max) =>
  z
    .string()
    .trim()
    .max(max, `Must be at most ${max} characters`)
    .optional()
    .transform((v) => (v ? v : null));

const id = (label) => z.coerce.number({ error: `Select a ${label}` }).int().positive(`Select a ${label}`);

/** Quantity typed into a form: positive (or zero when allowZero), at most 2 decimals. */
const quantity = (label, { allowZero = false } = {}) =>
  z
    .string({ error: `${label} is required` })
    .trim()
    .min(1, `${label} is required`)
    .refine((v) => /^\d+(\.\d{1,2})?$/.test(v), `${label} must be a number with up to 2 decimals`)
    .transform(Number)
    .refine((v) => (allowZero ? v >= 0 : v > 0), allowZero ? `${label} cannot be negative` : `${label} must be greater than 0`)
    .refine((v) => v <= 9_999_999, `${label} is too large`);

const isoDate = (label) =>
  z
    .string({ error: `${label} is required` })
    .refine((v) => isValidISODate(v), `Enter a valid ${label.toLowerCase()}`);

const optionalIsoDate = (label) =>
  z
    .string()
    .optional()
    .transform((v) => (v ? v : null))
    .refine((v) => v === null || isValidISODate(v), `Enter a valid ${label.toLowerCase()}`);

export const passwordSchema = z
  .string({ error: "Password is required" })
  .min(8, "Password must be at least 8 characters")
  .max(128, "Password is too long")
  .refine((v) => /[A-Za-z]/.test(v) && /\d/.test(v), "Password must contain letters and numbers");

const email = z
  .string({ error: "Email is required" })
  .trim()
  .toLowerCase()
  .pipe(z.email("Enter a valid email address"))
  .refine((v) => v.length <= 191, "Email is too long");

// ─────────────── Auth ───────────────

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().min(1, "Email is required"),
  password: z.string().min(1, "Password is required"),
});

export const setupSchema = z
  .object({
    setupToken: z.string().min(1, "Setup token is required"),
    email,
    password: passwordSchema,
    confirmPassword: z.string(),
    loadSampleData: z.string().optional().transform((v) => v === "on" || v === "true"),
  })
  .refine((d) => d.password === d.confirmPassword, { path: ["confirmPassword"], message: "Passwords do not match" });

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, "Current password is required"),
    newPassword: passwordSchema,
    confirmPassword: z.string(),
  })
  .refine((d) => d.newPassword === d.confirmPassword, { path: ["confirmPassword"], message: "Passwords do not match" })
  .refine((d) => d.newPassword !== d.currentPassword, { path: ["newPassword"], message: "Choose a different password" });

// ─────────────── Employees ───────────────

export const employeeSchema = z.object({
  name: trimmed(100, "Name"),
  email,
  department: optionalText(100),
  phone: optionalText(20),
});

export const newEmployeeSchema = employeeSchema.extend({ password: passwordSchema });

export const resetPasswordSchema = z.object({ password: passwordSchema });

// ─────────────── Inventory ───────────────

const unit = z.enum(
  UNITS.map((u) => u.value),
  { error: "Select a unit" }
);

export const inventoryItemSchema = z.object({
  name: trimmed(150, "Item name"),
  categoryId: id("category"),
  description: optionalText(500),
  unit,
  minStockLevel: quantity("Minimum stock level", { allowZero: true }),
  location: optionalText(150),
});

export const newInventoryItemSchema = inventoryItemSchema.extend({
  quantity: quantity("Available quantity", { allowZero: true }),
});

export const stockMovementSchema = z.object({
  itemId: id("item"),
  quantity: quantity("Quantity"),
  note: optionalText(255),
});

export const usageSchema = z.object({
  itemId: id("item"),
  quantity: quantity("Quantity"),
  note: optionalText(255),
});

// ─────────────── Assets ───────────────

export const assetSchema = z.object({
  name: trimmed(150, "Asset name"),
  categoryId: id("category"),
  assetTag: trimmed(50, "Asset ID").transform((v) => v.toUpperCase()),
  brandModel: optionalText(150),
  serialNumber: optionalText(100),
  purchaseDate: optionalIsoDate("Purchase date"),
  location: optionalText(150),
  condition: z.enum(ASSET_CONDITIONS, { error: "Select a condition" }),
  status: z.enum(ASSET_STATUSES, { error: "Select a status" }),
  remarks: optionalText(2000),
});

export const assignAssetSchema = z
  .object({
    assetId: id("asset"),
    userId: id("employee"),
    assignedAt: isoDate("Assignment date"),
    expectedReturnDate: optionalIsoDate("Expected return date"),
    conditionAtAssignment: z.enum(ASSET_CONDITIONS, { error: "Select a condition" }),
    notes: optionalText(500),
  })
  .refine((d) => !d.expectedReturnDate || d.expectedReturnDate >= d.assignedAt, {
    path: ["expectedReturnDate"],
    message: "Expected return date must be after the assignment date",
  });

export const returnAssetSchema = z.object({
  assignmentId: id("assignment"),
  returnedAt: isoDate("Return date"),
  conditionAtReturn: z.enum(ASSET_CONDITIONS, { error: "Select a condition" }),
  returnNotes: optionalText(500),
});

// ─────────────── Boardroom ───────────────

const time = (label) =>
  z
    .string({ error: `${label} is required` })
    .transform((v) => hhmmToMinutes(v))
    .refine((v) => !Number.isNaN(v), `Select a ${label.toLowerCase()}`);

export const bookingRequestSchema = z
  .object({
    date: isoDate("Date"),
    startTime: time("Start time"),
    endTime: time("End time"),
    title: trimmed(150, "Meeting title"),
    attendees: z.coerce
      .number({ error: "Number of attendees is required" })
      .int("Attendees must be a whole number")
      .min(1, "At least 1 attendee")
      .max(500, "Too many attendees"),
    notes: optionalText(500),
  })
  .refine((d) => d.endTime > d.startTime, { path: ["endTime"], message: "End time must be after start time" });

export const blockTimeSchema = z
  .object({
    date: isoDate("Date"),
    startTime: time("Start time"),
    endTime: time("End time"),
    title: trimmed(150, "Reason"),
  })
  .refine((d) => d.endTime > d.startTime, { path: ["endTime"], message: "End time must be after start time" });

export const boardroomSettingsSchema = z
  .object({
    name: trimmed(100, "Boardroom name"),
    location: optionalText(150),
    capacity: z.coerce.number().int().min(1, "Capacity must be at least 1").max(500),
    openTime: time("Opening time"),
    closeTime: time("Closing time"),
    workingDays: z.array(z.coerce.number().int().min(0).max(6)).min(1, "Select at least one working day"),
    isActive: z.boolean(),
    notice: optionalText(255),
  })
  .refine((d) => d.closeTime > d.openTime, { path: ["closeTime"], message: "Closing time must be after opening time" });

export const reasonSchema = z.object({
  bookingId: id("booking"),
  reason: optionalText(255),
});
