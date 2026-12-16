export type PaymentCustomer = { _id: string; name: string; company?: string | null };
export type PaymentInvoice = { _id: string; invoiceNumber: string };
export type PaymentSource = "recorded" | "invoice_status";

export interface PaymentActivity {
  _id: string;
  paymentNumber: string | null;
  customerId: PaymentCustomer | null;
  invoiceId: PaymentInvoice | null;
  date: string | null;
  amount: number;
  paymentMode: string;
  reference?: string;
  source: PaymentSource;
}

export interface PaidInvoiceActivity {
  _id: string;
  invoiceNumber: string;
  customerId: PaymentCustomer | null;
  total: number;
  paidAt?: string | null;
  paidSource?: "manual" | "payment";
}

export function paymentCents(amount: number): number {
  if (!Number.isFinite(amount)) return 0;
  const cents = Math.round((amount + Math.sign(amount) * Math.abs(amount) * Number.EPSILON) * 100);
  return Number.isSafeInteger(cents) ? cents : 0;
}

/**
 * Reconcile recorded receipts with status-confirmed invoice balances. Never
 * make a second receipt document or invent the date/method of a legacy payment.
 */
export function reconcilePaymentActivity(recorded: PaymentActivity[], paidInvoices: PaidInvoiceActivity[]): PaymentActivity[] {
  const covered = new Map<string, number>();
  for (const payment of recorded) {
    if (payment.invoiceId) {
      const id = payment.invoiceId._id;
      covered.set(id, (covered.get(id) ?? 0) + paymentCents(payment.amount));
    }
  }

  const confirmations: PaymentActivity[] = [];
  for (const invoice of paidInvoices) {
    // Older versions could incorrectly mark a partially paid invoice as paid.
    // Do not infer additional money in those ambiguous legacy cases.
    if (invoice.paidSource === "payment" || (!invoice.paidSource && covered.has(invoice._id))) continue;
    const remaining = paymentCents(invoice.total) - Math.max(0, covered.get(invoice._id) ?? 0);
    if (remaining <= 0) continue;
    confirmations.push({
      _id: `invoice-status-${invoice._id}`,
      paymentNumber: null,
      customerId: invoice.customerId,
      invoiceId: { _id: invoice._id, invoiceNumber: invoice.invoiceNumber },
      date: invoice.paidAt ?? null,
      amount: remaining / 100,
      paymentMode: "marked_paid",
      source: "invoice_status",
    });
  }

  return [...recorded, ...confirmations].sort((a, b) =>
    (b.date ? Date.parse(b.date) : 0) - (a.date ? Date.parse(a.date) : 0)
  );
}

/** All amounts shown in Payments Received, regardless of their date. */
export function sumAllPaymentActivity(payments: PaymentActivity[]): number {
  return payments.reduce((total, payment) => total + paymentCents(payment.amount), 0) / 100;
}

/** Undated legacy confirmations are visible in Payments Received but not put in an invented reporting month. */
export function sumPaymentActivity(payments: PaymentActivity[], start: Date, end: Date): number {
  return payments.reduce((total, payment) => {
    const date = payment.date ? Date.parse(payment.date) : NaN;
    return date >= start.getTime() && date < end.getTime() ? total + paymentCents(payment.amount) : total;
  }, 0) / 100;
}
