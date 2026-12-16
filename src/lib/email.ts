import nodemailer from 'nodemailer';
import { BRAND } from './brand';
import { createInvoicePdf, invoiceFilename, type PrintableInvoice } from './invoice-pdf';

export function emailIsConfigured() {
  const port = Number(process.env.EMAIL_PORT || '587');
  return !!(process.env.EMAIL_HOST && process.env.EMAIL_USER && process.env.EMAIL_PASS &&
    Number.isInteger(port) && port > 0 && port <= 65535);
}

export async function sendInvoiceEmail(to: string, invoice: PrintableInvoice) {
  if (!emailIsConfigured()) throw new Error('Email service is not configured');

  const port = Number(process.env.EMAIL_PORT || '587');
  const transporter = nodemailer.createTransport({
    host: process.env.EMAIL_HOST,
    port,
    secure: port === 465,
    requireTLS: port !== 465,
    auth: {
      user: process.env.EMAIL_USER!,
      pass: process.env.EMAIL_PASS!,
    },
  });

  const doc = createInvoicePdf(invoice);
  const amount = new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN' }).format(invoice.total);

  const info = await transporter.sendMail({
    from: process.env.EMAIL_FROM || { name: BRAND.name, address: process.env.EMAIL_USER! },
    to,
    subject: `Invoice ${invoice.invoiceNumber} from ${BRAND.name}`,
    text: [
      `Hello ${invoice.customerName},`,
      '',
      `Please find attached invoice ${invoice.invoiceNumber} for ${amount}.`,
      `Due date: ${new Date(invoice.dueDate).toISOString().slice(0, 10)}`,
      '',
      BRAND.name,
    ].join('\n'),
    attachments: [{
      filename: invoiceFilename(invoice.invoiceNumber),
      content: Buffer.from(doc.output('arraybuffer')),
      contentType: 'application/pdf',
    }],
  });

  if (!info.accepted?.length) throw new Error('SMTP did not accept the recipient');
  return info;
}
