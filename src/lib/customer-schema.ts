import { z } from "zod";

const optionalText = z.string().trim().optional();

// Share the same input rules between the customer form and API.
export const customerSchema = z.object({
  name: z.string().trim().min(1, "Customer name is required"),
  email: z.string().trim().toLowerCase().pipe(z.email("Enter a valid email address")),
  phone: optionalText,
  company: optionalText,
  address: z.object({
    street: optionalText,
    city: optionalText,
    state: optionalText,
    zip: optionalText,
    country: optionalText,
  }).optional(),
});

export type CustomerFormValues = z.infer<typeof customerSchema>;

export interface CustomerDetails {
  _id: string;
  name: string;
  email: string;
  phone?: string;
  company?: string;
}
