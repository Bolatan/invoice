import { NextResponse } from 'next/server';
import Invoice from '@/models/Invoice';
import Customer from '@/models/Customer';
import { getOrganizationBySlug } from '@/lib/tenant';
import { invoiceSchema, type InvoiceFormValues } from '@/lib/invoice-schema';
import { calculateInvoiceTotals } from '@/lib/invoice';
import { getTaxConfig } from '@/lib/tax-settings';
import { taxConfigSchema } from '@/lib/tax';

type Context = { params: Promise<{ tenant: string }> };

export async function GET(request: Request, { params }: Context) {
  try {
    const { tenant } = await params;
    const organization = await getOrganizationBySlug(tenant);
    if (!organization) {
      return NextResponse.json({ error: 'Organization not found' }, { status: 404 });
    }

    const invoices = await Invoice.find({ organizationId: organization._id })
      .populate({ path: 'customerId', select: 'name company', match: { organizationId: organization._id } })
      .sort({ createdAt: -1 });
    return NextResponse.json(invoices);
  } catch {
    return NextResponse.json({ error: 'Failed to fetch invoices' }, { status: 500 });
  }
}

// Normalize saved UTC date values to the calendar date accepted by the form.
const savedDate = (value?: Date | string | null) => value ? new Date(value).toISOString().slice(0, 10) : undefined;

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

    // Explicit invoice tax overrides are allowed; otherwise retain the
    // invoice's saved calculation or use the organization default for new ones.
    const taxCandidate = body.taxMode !== undefined || body.taxValue !== undefined
      ? { taxMode: body.taxMode, taxValue: body.taxValue }
      : invoice?.taxMode !== undefined && invoice?.taxValue !== undefined
        ? { taxMode: invoice.taxMode, taxValue: invoice.taxValue }
        : body.tax !== undefined || invoice
          ? { taxMode: "fixed", taxValue: body.tax ?? invoice?.tax ?? 0 }
          : await getTaxConfig(organization._id);
    const taxConfig = taxConfigSchema.safeParse(taxCandidate);
    if (!taxConfig.success) {
      return NextResponse.json({ error: taxConfig.error.issues[0]?.message || 'Invalid invoice tax' }, { status: 400 });
    }

    // Never trust a submitted tax amount when the calculation mode is supplied.
    const parsed = invoiceSchema.safeParse({
      ...body,
      ...taxConfig.data,
      tax: 0,
      notes: body.notes ?? invoice?.notes ?? '',
      // Older clients omit these fields; explicit blank/null values clear them.
      subscriptionStartDate: body.subscriptionStartDate === undefined ? savedDate(invoice?.subscriptionStartDate) : body.subscriptionStartDate,
      subscriptionEndDate: body.subscriptionEndDate === undefined ? savedDate(invoice?.subscriptionEndDate) : body.subscriptionEndDate,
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
    const totals = calculateInvoiceTotals(data.items, taxConfig.data);
    if (!Number.isFinite(totals.total)) {
      return NextResponse.json({ error: 'Invoice amount is too large or invalid' }, { status: 400 });
    }

    const fields = {
      ...data,
      ...totals,
      ...taxConfig.data,
      subscriptionStartDate: data.subscriptionStartDate ? new Date(data.subscriptionStartDate) : undefined,
      subscriptionEndDate: data.subscriptionEndDate ? new Date(data.subscriptionEndDate) : undefined,
      recurringInterval: data.isRecurring ? data.recurringInterval : undefined,
      nextOccurrence: data.isRecurring
        ? (invoice?.isRecurring && invoice.recurringInterval === data.recurringInterval && invoice.nextOccurrence
          ? invoice.nextOccurrence
          : nextOccurrence(data.recurringInterval))
        : undefined,
    };

    if (invoice) {
      // An explicit status change confirms or removes the unpaid balance in
      // payment activity without rewriting actual receipt documents.
      const paidConfirmation = status !== undefined && status !== invoice.status
        ? { paidAt: status === 'paid' ? new Date() : undefined, paidSource: status === 'paid' ? 'manual' : undefined }
        : {};
      invoice.set({ ...fields, ...(status !== undefined ? { status } : {}), ...paidConfirmation });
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
