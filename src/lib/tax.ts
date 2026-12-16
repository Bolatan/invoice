import { z } from "zod";

export const taxModeSchema = z.enum(["percentage", "fixed"]);
export const taxValueSchema = z.number().min(0, "Tax cannot be negative")
  .max(Number.MAX_SAFE_INTEGER / 100, "Tax value is too large");

export const taxConfigSchema = z.object({
  taxMode: taxModeSchema,
  taxValue: taxValueSchema,
}).refine(config => config.taxMode !== "percentage" || config.taxValue <= 100, {
  message: "Tax percentage must be between 0 and 100",
  path: ["taxValue"],
});

export type TaxMode = z.infer<typeof taxModeSchema>;
export type TaxConfig = z.infer<typeof taxConfigSchema>;
export const DEFAULT_TAX_CONFIG: TaxConfig = { taxMode: "percentage", taxValue: 0 };
