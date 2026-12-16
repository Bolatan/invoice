import { jsPDF } from "jspdf";
import { autoTable } from "jspdf-autotable";
import { BRAND } from "./brand";
import type { InvoiceItem } from "./invoice";

export interface PrintableInvoice {
  invoiceNumber: string;
  customerName: string;
  date: string | Date;
  dueDate: string | Date;
  items: InvoiceItem[];
  subtotal: number;
  tax: number;
  total: number;
  notes?: string;
}

const dateLabel = (date: string | Date) => new Date(date).toISOString().slice(0, 10);
// Standard PDF fonts do not contain the naira symbol; use the ISO currency code.
const money = (amount: number) => `NGN ${amount.toFixed(2)}`;

export function createInvoicePdf(invoice: PrintableInvoice, logo?: string | null) {
  const doc = new jsPDF();
  if (logo) {
    const width = 52;
    doc.addImage(logo, "PNG", 210 - 14 - width, 12, width, width / BRAND.logoRatio);
  } else {
    doc.setFontSize(14);
    doc.text(BRAND.name, 196, 20, { align: "right" });
  }
  doc.setFontSize(20);
  doc.text("INVOICE", 14, 22);
  doc.setFontSize(10);
  doc.text([
    `Invoice Number: ${invoice.invoiceNumber}`,
    `Date: ${dateLabel(invoice.date)}`,
    `Due Date: ${dateLabel(invoice.dueDate)}`,
    `Bill To: ${invoice.customerName}`,
  ], 14, 31);

  autoTable(doc, {
    startY: 55,
    head: [["Description", "Quantity", "Rate", "Amount"]],
    body: invoice.items.map(item => [
      item.description,
      item.quantity.toString(),
      money(item.rate),
      money(item.amount),
    ]),
    foot: [
      ["", "", "Subtotal", money(invoice.subtotal)],
      ["", "", "Tax", money(invoice.tax ?? 0)],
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

export function invoiceFilename(invoiceNumber: string) {
  return `Invoice_${invoiceNumber.replace(/[^a-zA-Z0-9_-]/g, "_")}.pdf`;
}
