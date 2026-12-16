import { NextResponse } from 'next/server';
import { z } from 'zod';
import { emailIsConfigured, sendInvoiceEmail } from '@/lib/email';
import { getOrganizationBySlug } from '@/lib/tenant';
import Invoice from '@/models/Invoice';
import Customer from '@/models/Customer';

export async function POST(
  request: Request,
  { params }: { params: Promise<{ tenant: string }> },
) {
  try {
    const { tenant } = await params;
    const body = await request.json().catch(() => null);
    const invoiceId = body?.invoiceId;
    if (typeof invoiceId !== 'string' || !/^[a-f\d]{24}$/i.test(invoiceId)) {
      return NextResponse.json({ error: 'Invalid invoice ID' }, { status: 400 });
    }

    const organization = await getOrganizationBySlug(tenant);
    if (!organization) {
      return NextResponse.json({ error: 'Organization not found' }, { status: 404 });
    }

    // Derive the recipient and invoice contents from the database, not the request.
    const invoice = await Invoice.findOne({ _id: invoiceId, organizationId: organization._id });
    if (!invoice) {
      return NextResponse.json({ error: 'Invoice not found' }, { status: 404 });
    }

    const customer = await Customer.findOne({ _id: invoice.customerId, organizationId: organization._id });
    const email = z.email().safeParse(customer?.email?.trim());
    if (!customer || !email.success) {
      return NextResponse.json({ error: 'The customer must have a valid email address' }, { status: 400 });
    }

    if (!emailIsConfigured()) {
      return NextResponse.json({ error: 'Email service is not configured. Please contact your administrator.' }, { status: 503 });
    }

    try {
      await sendInvoiceEmail(email.data, {
        invoiceNumber: invoice.invoiceNumber,
        customerName: customer.name,
        customerCompany: customer.company,
        date: invoice.date,
        dueDate: invoice.dueDate,
        subscriptionStartDate: invoice.subscriptionStartDate,
        subscriptionEndDate: invoice.subscriptionEndDate,
        items: invoice.items,
        subtotal: invoice.subtotal,
        tax: invoice.tax ?? 0,
        taxMode: invoice.taxMode,
        taxValue: invoice.taxValue,
        total: invoice.total,
        status: invoice.status,
        notes: invoice.notes,
      });
    } catch (error) {
      console.error('Invoice email failed', error);
      return NextResponse.json({ error: 'Unable to send invoice email. Please try again or check the email configuration.' }, { status: 502 });
    }

    // Only promote a draft after SMTP accepts the message. Never overwrite paid,
    // overdue or cancelled status, including changes made during email delivery.
    let statusWarning = '';
    try {
      await Invoice.updateOne(
        { _id: invoiceId, organizationId: organization._id, status: 'draft' },
        { $set: { status: 'sent' } },
      );
    } catch (error) {
      console.error('Invoice email sent but status update failed', error);
      statusWarning = ' Email was accepted, but the invoice status could not be updated.';
    }

    return NextResponse.json({ message: `Invoice emailed to ${email.data}.${statusWarning}` });
  } catch (error) {
    console.error('Unable to prepare invoice email', error);
    return NextResponse.json({ error: 'Unable to prepare invoice email' }, { status: 500 });
  }
}
