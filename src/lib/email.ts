import nodemailer from 'nodemailer';

const transporter = nodemailer.createTransport({
  host: process.env.EMAIL_HOST,
  port: parseInt(process.env.EMAIL_PORT || '587'),
  auth: {
    user: process.env.EMAIL_USER,
    pass: process.env.EMAIL_PASS,
  },
});

export async function sendInvoiceEmail(to: string, invoiceNumber: string, amount: number) {
  // Set NEXT_PUBLIC_APP_URL (e.g. https://invoices.example.com) so the logo loads in email clients.
  const appUrl = (process.env.NEXT_PUBLIC_APP_URL || '').replace(/\/$/, '');
  const logo = appUrl
    ? `<img src="${appUrl}/brand/logo-full.png" alt="Tech Trends" width="180" style="display:block;margin-bottom:24px" />`
    : `<p style="font-size:20px;font-weight:700;margin:0 0 24px;color:#222021">Tech Trends</p>`;

  const mailOptions = {
    from: '"Tech Trends" <noreply@example.com>',
    to,
    subject: `Invoice ${invoiceNumber} from Tech Trends`,
    text: `Hello, your invoice ${invoiceNumber} for ₦${amount.toLocaleString()} is ready.\n\nTech Trends`,
    html: `<div style="font-family:Arial,Helvetica,sans-serif;color:#222021;max-width:560px">${logo}<p>Hello, your invoice <b>${invoiceNumber}</b> for <b>₦${amount.toLocaleString()}</b> is ready.</p><p style="color:#6b7280;font-size:13px;margin-top:32px">Tech Trends</p></div>`,
  };

  return transporter.sendMail(mailOptions);
}
