import type { Types } from "mongoose";
import Payment from "@/models/Payment";
import Invoice from "@/models/Invoice";
import Customer from "@/models/Customer";
import { reconcilePaymentActivity, type PaidInvoiceActivity, type PaymentActivity, type PaymentCustomer, type PaymentInvoice } from "@/lib/payment-activity";

type CustomerRecord = { _id: unknown; name: string; company?: string | null };
type InvoiceRecord = { _id: unknown; invoiceNumber: string };
type RecordedPayment = {
  _id: unknown;
  paymentNumber: string;
  customerId: CustomerRecord | null;
  invoiceId?: InvoiceRecord | null;
  date?: Date | null;
  amount: number;
  paymentMode: string;
  reference?: string;
};
type PaidInvoice = {
  _id: unknown;
  invoiceNumber: string;
  customerId: CustomerRecord | null;
  total: number;
  paidAt?: Date | null;
  paidSource?: "manual" | "payment";
};

const customer = (record: CustomerRecord | null): PaymentCustomer | null => record
  ? { _id: String(record._id), name: record.name, company: record.company } : null;
const invoice = (record?: InvoiceRecord | null): PaymentInvoice | null => record
  ? { _id: String(record._id), invoiceNumber: record.invoiceNumber } : null;
const date = (value?: Date | null): string | null => value instanceof Date && Number.isFinite(value.getTime()) ? value.toISOString() : null;

/** Resolve payment activity from the same tenant's actual receipts and paid invoices. */
export async function getPaymentActivity(organizationId: Types.ObjectId): Promise<PaymentActivity[]> {
  const customerPopulation = { path: "customerId", model: Customer, select: "name company", match: { organizationId } };
  const [recorded, paid] = await Promise.all([
    Payment.find({ organizationId }).select("paymentNumber customerId invoiceId date amount paymentMode reference")
      .populate(customerPopulation)
      .populate({ path: "invoiceId", model: Invoice, select: "invoiceNumber", match: { organizationId } })
      .lean<RecordedPayment[]>(),
    Invoice.find({ organizationId, status: "paid" }).select("invoiceNumber customerId total paidAt paidSource")
      .populate(customerPopulation)
      .lean<PaidInvoice[]>(),
  ]);

  const receipts: PaymentActivity[] = recorded.map(record => ({
    _id: String(record._id),
    paymentNumber: record.paymentNumber,
    customerId: customer(record.customerId),
    invoiceId: invoice(record.invoiceId),
    date: date(record.date),
    amount: record.amount,
    paymentMode: record.paymentMode,
    reference: record.reference,
    source: "recorded",
  }));
  const confirmations: PaidInvoiceActivity[] = paid.map(record => ({
    _id: String(record._id),
    invoiceNumber: record.invoiceNumber,
    customerId: customer(record.customerId),
    total: record.total,
    paidAt: date(record.paidAt),
    paidSource: record.paidSource,
  }));
  return reconcilePaymentActivity(receipts, confirmations);
}
