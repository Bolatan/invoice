import { z } from "zod";
import { taxModeSchema, taxValueSchema, taxConfigSchema } from "./tax";

export const invoiceStatuses = ["draft", "sent", "paid", "overdue", "cancelled"] as const;
export const invoiceStatusSchema = z.enum(invoiceStatuses);

const optionalSubscriptionDate = z.union([z.iso.date(), z.literal(""), z.null()]).optional();

export const invoiceSchema = z.object({
  invoiceNumber: z.string().trim().min(1, "Invoice number is required"),
  customerId: z.string().regex(/^[a-f\d]{24}$/i, "Select a customer"),
  date: z.iso.date(),
  dueDate: z.iso.date(),
  subscriptionStartDate: optionalSubscriptionDate,
  subscriptionEndDate: optionalSubscriptionDate,
  isRecurring: z.boolean(),
  recurringInterval: z.enum(["weekly", "monthly", "yearly"]).optional(),
  items: z.array(z.object({
    description: z.string().trim().min(1, "Description is required"),
    quantity: z.number().min(1, "Quantity must be at least 1"),
    rate: z.number().min(0, "Rate cannot be negative"),
  })).min(1, "At least one item is required"),
  tax: z.number().min(0, "Tax cannot be negative"),
  taxMode: taxModeSchema.optional(),
  taxValue: taxValueSchema.optional(),
  notes: z.string(),
  status: invoiceStatusSchema.optional(),
}).refine(invoice => !invoice.subscriptionStartDate || !invoice.subscriptionEndDate ||
  invoice.subscriptionEndDate >= invoice.subscriptionStartDate, {
  message: "Subscription end date cannot be before the start date",
  path: ["subscriptionEndDate"],
}).refine((invoice) => !invoice.isRecurring || !!invoice.recurringInterval, {
  message: "Select a recurring interval",
  path: ["recurringInterval"],
}).refine(invoice =>
  (invoice.taxMode === undefined && invoice.taxValue === undefined) ||
  taxConfigSchema.safeParse({ taxMode: invoice.taxMode, taxValue: invoice.taxValue }).success, {
  message: "Enter a valid tax amount or percentage between 0 and 100",
  path: ["taxValue"],
});

export type InvoiceFormValues = z.infer<typeof invoiceSchema>;
