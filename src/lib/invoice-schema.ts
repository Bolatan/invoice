import { z } from "zod";

export const invoiceStatuses = ["draft", "sent", "paid", "overdue", "cancelled"] as const;
export const invoiceStatusSchema = z.enum(invoiceStatuses);

export const invoiceSchema = z.object({
  invoiceNumber: z.string().trim().min(1, "Invoice number is required"),
  customerId: z.string().regex(/^[a-f\d]{24}$/i, "Select a customer"),
  date: z.iso.date(),
  dueDate: z.iso.date(),
  isRecurring: z.boolean(),
  recurringInterval: z.enum(["weekly", "monthly", "yearly"]).optional(),
  items: z.array(z.object({
    description: z.string().trim().min(1, "Description is required"),
    quantity: z.number().min(1, "Quantity must be at least 1"),
    rate: z.number().min(0, "Rate cannot be negative"),
  })).min(1, "At least one item is required"),
  tax: z.number().min(0, "Tax cannot be negative"),
  notes: z.string(),
  status: invoiceStatusSchema.optional(),
}).refine((invoice) => !invoice.isRecurring || !!invoice.recurringInterval, {
  message: "Select a recurring interval",
  path: ["recurringInterval"],
});

export type InvoiceFormValues = z.infer<typeof invoiceSchema>;
