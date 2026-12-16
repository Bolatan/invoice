import { NextResponse } from 'next/server';
import { z } from 'zod';
import Payment from '@/models/Payment';
import Invoice from '@/models/Invoice';
import Customer from '@/models/Customer';
import { getOrganizationBySlug } from '@/lib/tenant';
import { getPaymentActivity } from '@/lib/payment-queries';
import { paymentCents } from '@/lib/payment-activity';

type Context = { params: Promise<{ tenant: string }> };

const id = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid ID');
const paymentSchema = z.object({
  paymentNumber: z.string().trim().min(1, 'Payment number is required'),
  customerId: id,
  invoiceId: id.optional(),
  date: z.union([z.iso.date(), z.iso.datetime({ offset: true })]).optional(),
  amount: z.number().positive().refine(amount => paymentCents(amount) > 0, 'Enter a valid positive amount'),
  paymentMode: z.enum(['cash', 'bank_transfer', 'credit_card', 'check', 'other']),
  reference: z.string().optional(),
  notes: z.string().optional(),
});

export async function GET(request: Request, { params }: Context) {
  try {
    const { tenant } = await params;
    const organization = await getOrganizationBySlug(tenant);
    if (!organization) return NextResponse.json({ error: 'Organization not found' }, { status: 404 });
    return NextResponse.json(await getPaymentActivity(organization._id));
  } catch (error) {
    console.error('Failed to fetch payments', error);
    return NextResponse.json({ error: 'Failed to fetch payments' }, { status: 500 });
  }
}

export async function POST(request: Request, { params }: Context) {
  try {
    const { tenant } = await params;
    const organization = await getOrganizationBySlug(tenant);
    if (!organization) return NextResponse.json({ error: 'Organization not found' }, { status: 404 });

    const parsed = paymentSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Invalid payment' }, { status: 400 });
    const data = parsed.data;
    const organizationId = organization._id;
    const customer = await Customer.findOne({ _id: data.customerId, organizationId });
    if (!customer) return NextResponse.json({ error: 'Invalid customer for this organization' }, { status: 400 });

    let invoice = null;
    if (data.invoiceId) {
      invoice = await Invoice.findOne({ _id: data.invoiceId, organizationId });
      if (!invoice || String(invoice.customerId) !== data.customerId || invoice.status === 'cancelled') {
        return NextResponse.json({ error: 'Invalid invoice for this customer or organization' }, { status: 400 });
      }
    }

    const payment = await Payment.create({
      ...data,
      date: data.date ? new Date(data.date) : new Date(),
      amount: paymentCents(data.amount) / 100,
      organizationId,
    });

    // Use all saved receipts, not merely this receipt. A partial payment must
    // never automatically create a full-paid confirmation.
    if (invoice) {
      try {
        const linked = await Payment.find({ organizationId, invoiceId: invoice._id }).select('amount').lean<{ amount: number }[]>();
        const totalCents = linked.reduce((sum, receipt) => sum + paymentCents(receipt.amount), 0);
        if (totalCents >= paymentCents(invoice.total)) {
          await Invoice.updateOne(
            { _id: invoice._id, organizationId, status: { $nin: ['paid', 'cancelled'] } },
            { $set: { status: 'paid', paidAt: new Date(), paidSource: 'payment' } },
          );
        }
      } catch (error) {
        // The receipt is already saved; never return a false failure that
        // encourages a user to enter it a second time.
        console.error('Payment saved but invoice status update failed', error);
        return NextResponse.json({ ...payment.toObject(), warning: 'Payment saved, but invoice status could not be updated.' }, { status: 201 });
      }
    }

    return NextResponse.json(payment, { status: 201 });
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 11000) {
      return NextResponse.json({ error: 'A payment with this number already exists' }, { status: 409 });
    }
    console.error('Failed to save payment', error);
    return NextResponse.json({ error: 'Unable to save payment' }, { status: 400 });
  }
}

const paidDateSchema = z.object({ invoiceId: id, date: z.iso.date() });

/** Recover a known historical date without changing a previously saved paid timestamp. */
export async function PATCH(request: Request, { params }: Context) {
  try {
    const { tenant } = await params;
    const organization = await getOrganizationBySlug(tenant);
    if (!organization) return NextResponse.json({ error: 'Organization not found' }, { status: 404 });

    const parsed = paidDateSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) return NextResponse.json({ error: 'Select a valid paid date and invoice' }, { status: 400 });

    const { invoiceId, date } = parsed.data;
    // Use Lagos business dates for historical entries. A prior status change cannot be in the future.
    const today = new Intl.DateTimeFormat('en-CA', {
      year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'Africa/Lagos',
    }).format(new Date());
    if (date > today) return NextResponse.json({ error: 'Paid date cannot be in the future' }, { status: 400 });

    const paidAt = new Date(date);
    const result = await Invoice.updateOne(
      { _id: invoiceId, organizationId: organization._id, status: 'paid', paidAt: null },
      { $set: { paidAt } },
    );
    if (!result.matchedCount) {
      return NextResponse.json({ error: 'Invoice is not paid, was not found, or already has a paid date. Refresh and try again.' }, { status: 409 });
    }
    return NextResponse.json({ date: paidAt.toISOString() });
  } catch (error) {
    console.error('Unable to save historical paid date', error);
    return NextResponse.json({ error: 'Unable to save the paid date. Please try again.' }, { status: 500 });
  }
}
