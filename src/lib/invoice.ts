import type { TaxConfig, TaxMode } from "./tax";

export interface InvoiceItemInput {
  description: string;
  quantity: number;
  rate: number;
}

export interface InvoiceItem extends InvoiceItemInput {
  amount: number;
}

export interface InvoiceDetails {
  _id: string;
  invoiceNumber: string;
  customerId: { _id: string; name: string; company?: string | null } | null;
  date: string;
  dueDate: string;
  subscriptionStartDate?: string | null;
  subscriptionEndDate?: string | null;
  items: InvoiceItem[];
  subtotal: number;
  tax: number;
  taxMode?: TaxMode;
  taxValue?: number;
  total: number;
  notes?: string;
  status: string;
  isRecurring: boolean;
  recurringInterval?: "weekly" | "monthly" | "yearly";
}

function toCents(value: number): number {
  if (!Number.isFinite(value) || value < 0) return NaN;
  const cents = Math.round((value + value * Number.EPSILON) * 100);
  return Number.isSafeInteger(cents) ? cents : NaN;
}

export function calculateLineAmount(quantity: number, rate: number): number {
  if (!Number.isFinite(quantity) || quantity < 1 || !Number.isFinite(rate) || rate < 0) {
    return NaN;
  }
  return toCents(quantity * rate) / 100;
}

// Round each line to kobo before adding it to the invoice subtotal.
export function calculateInvoiceTotals(items: InvoiceItemInput[], tax: number | TaxConfig = 0) {
  const calculatedItems = items.map(({ description, quantity, rate }) => ({
    description,
    quantity,
    rate,
    amount: calculateLineAmount(quantity, rate),
  }));
  const subtotalCents = calculatedItems.reduce((sum, item) => sum + toCents(item.amount), 0);
  const taxAmount = typeof tax === "number" ? tax
    : !Number.isFinite(tax.taxValue) || tax.taxValue < 0 ? NaN
    : tax.taxMode === "fixed" ? tax.taxValue
    : tax.taxMode === "percentage" && tax.taxValue <= 100
      ? (subtotalCents / 100) * (tax.taxValue / 100)
      : NaN;
  const taxCents = toCents(taxAmount);
  const totalCents = subtotalCents + taxCents;
  return {
    items: calculatedItems,
    subtotal: Number.isSafeInteger(subtotalCents) ? subtotalCents / 100 : NaN,
    tax: taxCents / 100,
    total: Number.isSafeInteger(totalCents) ? totalCents / 100 : NaN,
  };
}
