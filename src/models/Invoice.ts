import mongoose, { Schema, Document } from 'mongoose';
import type { TaxMode } from '@/lib/tax';

export interface IInvoiceItem {
  description: string;
  quantity: number;
  rate: number;
  amount: number;
}

export interface IInvoice extends Document {
  organizationId: mongoose.Types.ObjectId;
  invoiceNumber: string;
  customerId: mongoose.Types.ObjectId;
  date: Date;
  dueDate: Date;
  subscriptionStartDate?: Date;
  subscriptionEndDate?: Date;
  items: IInvoiceItem[];
  subtotal: number;
  tax: number;
  taxMode?: TaxMode;
  taxValue?: number;
  total: number;
  status: 'draft' | 'sent' | 'paid' | 'overdue' | 'cancelled';
  paidAt?: Date;
  paidSource?: 'manual' | 'payment';
  notes?: string;
  isRecurring: boolean;
  recurringInterval?: 'monthly' | 'weekly' | 'yearly';
  nextOccurrence?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const InvoiceSchema = new Schema<IInvoice>(
  {
    organizationId: { type: Schema.Types.ObjectId, ref: 'Organization', required: true, index: true },
    invoiceNumber: { type: String, required: true },
    customerId: { type: Schema.Types.ObjectId, ref: 'Customer', required: true },
    date: { type: Date, default: Date.now },
    dueDate: { type: Date, required: true },
    subscriptionStartDate: { type: Date },
    subscriptionEndDate: { type: Date },
    items: [
      {
        description: { type: String, required: true },
        quantity: { type: Number, required: true },
        rate: { type: Number, required: true },
        amount: { type: Number, required: true },
      },
    ],
    subtotal: { type: Number, required: true },
    tax: { type: Number, default: 0 },
    taxMode: { type: String, enum: ["percentage", "fixed"] },
    taxValue: { type: Number, min: 0 },
    total: { type: Number, required: true },
    status: {
      type: String,
      enum: ['draft', 'sent', 'paid', 'overdue', 'cancelled'],
      default: 'draft',
    },
    paidAt: { type: Date },
    paidSource: { type: String, enum: ['manual', 'payment'] },
    notes: { type: String },
    isRecurring: { type: Boolean, default: false },
    recurringInterval: { type: String, enum: ['weekly', 'monthly', 'yearly'] },
    nextOccurrence: { type: Date },
  },
  { timestamps: true }
);

InvoiceSchema.index({ organizationId: 1, invoiceNumber: 1 }, { unique: true });

export default mongoose.models.Invoice || mongoose.model<IInvoice>('Invoice', InvoiceSchema);
