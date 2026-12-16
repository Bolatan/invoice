import { NextResponse } from 'next/server';
import Invoice from '@/models/Invoice';
import Customer from '@/models/Customer';
import { getOrganizationBySlug } from '@/lib/tenant';
import { invoiceSchema, type InvoiceFormValues } from '@/lib/invoice-schema';
import { calculateInvoiceTotals } from '@/lib/invoice';

type Context = { params: Promise<{ tenant: string }> };

export async function GET(request: Request, { params }: Context) {
  try {
    const { tenant } = await params;
    const organization = await getOrganizationBySlug(tenant);
    if (!organization) {
      return NextResponse.json({ error: 'Organization not found' }, { status: 404 });
    }

    const invoices = await Invoice.find({ organizationId: organization._id })
      .populate({ path: 'customerId', select: 'name', match: { organizationId: organization._id } })
      .sort({ createdAt: -1 });
    return NextResponse.json(invoices);
  } catch {
    return NextResponse.json({ error: 'Failed to fetch invoices' }, { status: 500 });
  }
}

function nextOccurrence(interval: InvoiceFormValues['recurringInterval']) {
  const date = new Date();
  if (interval === 'monthly') date.setMonth(date.getMonth() + 1);
  else if (interval === 'weekly') date.setDate(date.getDate() + 7);
  else if (interval === 'yearly') date.setFullYear(date.getFullYear() + 1);
  return date;
}

async function saveInvoice(request: Request, { params }: Context, editing: boolean) {
  try {
    const { tenant } = await params;
    const organization = await getOrganizationBySlug(tenant);
    if (!organization) {
      return NextResponse.json({ error: 'Organization not found' }, { status: 404 });
    }

    const body = await request.json();
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Invalid invoice data' }, { status: 400 });
    }

    let invoice = null;
    if (editing) {
      if (typeof body.id !== 'string' || !/^[a-f\d]{24}$/i.test(body.id)) {
        return NextResponse.json({ error: 'Invalid invoice ID' }, { status: 400 });
      }
      invoice = await Invoice.findOne({ _id: body.id, organizationId: organization._id });
      if (!invoice) {
        return NextResponse.json({ error: 'Invoice not found' }, { status: 404 });
      }
    }

    // Validate editable fields only. Older clients may omit notes and tax.
    const parsed = invoiceSchema.safeParse({
      ...body,
      tax: body.tax ?? invoice?.tax ?? 0,
      notes: body.notes ?? invoice?.notes ?? '',
      status: editing ? body.status : undefined,
    });
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message || 'Invalid invoice data' }, { status: 400 });
    }

    const { status, ...data } = parsed.data;
    const customer = await Customer.findOne({ _id: data.customerId, organizationId: organization._id });
    if (!customer) {
      return NextResponse.json({ error: 'Invalid customer for this organization' }, { status: 400 });
    }

    // Never trust amounts, subtotal or total supplied by the browser.
    const totals = calculateInvoiceTotals(data.items, data.tax);
    if (!Number.isFinite(totals.total)) {
      return NextResponse.json({ error: 'Invoice amount is too large or invalid' }, { status: 400 });
    }

    const fields = {
      ...data,
      ...totals,
      recurringInterval: data.isRecurring ? data.recurringInterval : undefined,
      nextOccurrence: data.isRecurring
        ? (invoice?.isRecurring && invoice.recurringInterval === data.recurringInterval && invoice.nextOccurrence
          ? invoice.nextOccurrence
          : nextOccurrence(data.recurringInterval))
        : undefined,
    };

    if (invoice) {
      // An explicit, validated status edit changes only the invoice status.
      // Omitted status preserves it, and payment records are never rewritten.
      invoice.set({ ...fields, ...(status !== undefined ? { status } : {}) });
      await invoice.save();
      return NextResponse.json(invoice);
    }

    const created = await Invoice.create({ ...fields, organizationId: organization._id });
    return NextResponse.json(created, { status: 201 });
  } catch (error: unknown) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 11000) {
      return NextResponse.json({ error: 'An invoice with this number already exists' }, { status: 409 });
    }
    console.error('Failed to save invoice', error);
    return NextResponse.json({ error: 'Unable to save invoice. Please check the details and try again.' }, { status: 400 });
  }
}

export async function POST(request: Request, context: Context) {
  return saveInvoice(request, context, false);
}

export async function PUT(request: Request, context: Context) {
  return saveInvoice(request, context, true);
}
