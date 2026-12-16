import { jsPDF } from "jspdf";
import { autoTable } from "jspdf-autotable";
import { BRAND } from "./brand";
import { INVOICE_LOGO_DATA_URL } from "./invoice-logo-data";
import type { InvoiceDetails, InvoiceItem } from "./invoice";
import type { TaxMode } from "./tax";

export interface PrintableInvoice {
  invoiceNumber: string;
  customerName: string;
  customerCompany?: string | null;
  date: string | Date;
  dueDate: string | Date;
  subscriptionStartDate?: string | Date | null;
  subscriptionEndDate?: string | Date | null;
  items: InvoiceItem[];
  subtotal: number;
  tax: number;
  taxMode?: TaxMode;
  taxValue?: number;
  total: number;
  status: string;
  notes?: string;
}

const dateLabel = (date: string | Date) => new Date(date).toISOString().slice(0, 10);
// Standard PDF fonts do not contain the naira symbol; use the ISO currency code.
const money = (amount: number) => `NGN ${amount.toFixed(2)}`;

export function createInvoicePdf(invoice: PrintableInvoice) {
  const doc = new jsPDF();
  // Bundle the actual logo so downloaded and emailed invoices are identical,
  // even if the browser cannot fetch public assets or a server uses a CDN.
  const logoWidth = 66;
  const rightEdge = doc.internal.pageSize.getWidth() - 14;
  doc.addImage(INVOICE_LOGO_DATA_URL, "PNG", rightEdge - logoWidth, 10,
    logoWidth, logoWidth / BRAND.logoRatio, "techtrends-logo", "FAST");
  doc.setFontSize(20);
  doc.text("INVOICE", 14, 22);

  // Only the saved Paid status warrants a paid stamp. Keep it beside the
  // invoice heading, clear of both the TechTrends logo and invoice details.
  if (invoice.status === "paid") {
    doc.saveGraphicsState();
    doc.setDrawColor(22, 101, 52);
    doc.setFillColor(240, 253, 244);
    doc.setLineWidth(0.6);
    doc.roundedRect(55, 14, 32, 11, 1.5, 1.5, "FD");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(17);
    doc.setTextColor(22, 101, 52);
    doc.text("PAID", 71, 21.7, { align: "center" });
    doc.restoreGraphicsState();
    doc.setFont("helvetica", "normal");
    doc.setTextColor(0, 0, 0);
  }

  // Use the company's name only in Bill To; the individual contact name
  // remains available for email greetings, not the invoice's billing entity.
  const company = invoice.customerCompany?.trim() || "Company name not provided";
  const detailsY = 35;
  doc.setFontSize(10);
  const billingLines: string[] = [
    `Invoice Number: ${invoice.invoiceNumber}`,
    `Date: ${dateLabel(invoice.date)}`,
    `Due Date: ${dateLabel(invoice.dueDate)}`,
    `Bill To: ${company}`,
    ...(invoice.subscriptionStartDate ? [`Subscription Start Date: ${dateLabel(invoice.subscriptionStartDate)}`] : []),
    ...(invoice.subscriptionEndDate ? [`Subscription End Date: ${dateLabel(invoice.subscriptionEndDate)}`] : []),
  ].flatMap(line => doc.splitTextToSize(line, 92));
  const billingLineHeight = doc.getLineHeight() / doc.internal.scaleFactor;
  doc.text(billingLines, 14, detailsY);

  // Show Tech Trends' business address and telephone beneath the logo.
  doc.setFontSize(9);
  const contactLines = [...BRAND.address, `Phone: ${BRAND.phone}`];
  const contactLineHeight = doc.getLineHeight() / doc.internal.scaleFactor;
  doc.text(contactLines, rightEdge, detailsY, { align: "right" });

  // Keep itemized charges clear of wrapped billing details and optional dates.
  const headerBottom = detailsY + Math.max(
    (billingLines.length - 1) * billingLineHeight,
    (contactLines.length - 1) * contactLineHeight,
  );
  autoTable(doc, {
    startY: Math.max(58, headerBottom + 9),
    head: [["Description", "Quantity", "Rate", "Amount"]],
    body: invoice.items.map(item => [
      item.description,
      item.quantity.toString(),
      money(item.rate),
      money(item.amount),
    ]),
    foot: [
      ["", "", "Subtotal", money(invoice.subtotal)],
      ["", "", invoice.taxMode === "percentage" && invoice.taxValue !== undefined ? `Tax (${invoice.taxValue}%)` : "Tax", money(invoice.tax ?? 0)],
      ["", "", "Total", money(invoice.total)],
    ],
    showFoot: "lastPage",
  });

  if (invoice.notes) {
    // AutoTable handles wrapping and pagination for long notes as well.
    autoTable(doc, {
      head: [["Notes"]],
      body: [[invoice.notes]],
      theme: "plain",
    });
  }

  return doc;
}

// Keep the invoice-list preview and download on exactly the same PDF layout.
export function createSavedInvoicePdf(invoice: InvoiceDetails) {
  return createInvoicePdf({
    ...invoice,
    customerName: invoice.customerId?.name ?? "Unknown customer",
    customerCompany: invoice.customerId?.company,
  });
}

export function invoiceFilename(invoiceNumber: string) {
  return `Invoice_${invoiceNumber.replace(/[^a-zA-Z0-9_-]/g, "_")}.pdf`;
}
