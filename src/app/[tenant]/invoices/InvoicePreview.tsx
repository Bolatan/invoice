"use client";

import { useEffect, useState } from "react";
import { Download, Eye } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/Dialog";
import { createSavedInvoicePdf, invoiceFilename } from "@/lib/invoice-pdf";
import type { InvoiceDetails } from "@/lib/invoice";

export function InvoicePreview({ invoice }: { invoice: InvoiceDetails }) {
  const [open, setOpen] = useState(false);
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [error, setError] = useState("");

  // The generated PDF is local to the browser. Release it when the preview
  // closes, is replaced, or its invoice row unmounts.
  useEffect(() => {
    if (!pdfUrl) return;
    return () => URL.revokeObjectURL(pdfUrl);
  }, [pdfUrl]);

  function generatePreview() {
    setError("");
    try {
      const pdf = createSavedInvoicePdf(invoice).output("blob");
      setPdfUrl(URL.createObjectURL(pdf));
    } catch {
      setPdfUrl(null);
      setError("Unable to generate the invoice preview. Please try again.");
    }
  }

  function onOpenChange(nextOpen: boolean) {
    setOpen(nextOpen);
    if (nextOpen) generatePreview();
    else {
      setPdfUrl(null);
      setError("");
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger asChild>
        <Button variant="ghost" size="sm" type="button" aria-label={`Preview invoice ${invoice.invoiceNumber}`}>
          <Eye className="h-4 w-4 mr-1" /> Preview
        </Button>
      </DialogTrigger>
      <DialogContent className="flex h-[90dvh] w-[96vw] max-w-5xl flex-col gap-3 p-4 sm:p-6">
        <DialogHeader className="pr-8">
          <DialogTitle>Invoice {invoice.invoiceNumber}</DialogTitle>
          <DialogDescription>Preview the PDF as it will appear when downloaded or emailed.</DialogDescription>
        </DialogHeader>
        {pdfUrl && (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Button asChild variant="outline" size="sm">
              <a href={pdfUrl} download={invoiceFilename(invoice.invoiceNumber)}>
                <Download className="h-4 w-4 mr-2" /> Download PDF
              </a>
            </Button>
            <p className="text-xs text-gray-500">If the preview is unavailable in your browser, download the PDF.</p>
          </div>
        )}
        {error ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-4 rounded-md border bg-gray-50 p-6 text-center">
            <p role="alert" className="text-sm text-red-600">{error}</p>
            <Button variant="outline" onClick={generatePreview}>Retry</Button>
          </div>
        ) : pdfUrl ? (
          <object
            data={pdfUrl}
            type="application/pdf"
            aria-label={`PDF preview of invoice ${invoice.invoiceNumber}`}
            className="min-h-0 w-full flex-1 rounded-md border border-gray-200 bg-gray-100"
          >
            <div className="p-6 text-center text-sm text-gray-600">
              Your browser does not support inline PDF viewing. Use Download PDF above to view the invoice.
            </div>
          </object>
        ) : (
          <p role="status" className="py-6 text-center text-sm text-gray-500">Preparing invoice preview…</p>
        )}
      </DialogContent>
    </Dialog>
  );
}
