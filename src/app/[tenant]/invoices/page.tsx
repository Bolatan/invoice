"use client";

import React, { useState, useEffect } from "react";
import { useTenant } from "@/components/providers/TenantProvider";
import { Plus, Download, Mail, RefreshCw, Pencil } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { loadLogoDataUrl } from "@/lib/brand";
import { createInvoicePdf, invoiceFilename } from "@/lib/invoice-pdf";
import type { InvoiceDetails } from "@/lib/invoice";
import { InvoiceForm } from "./InvoiceForm";
import { formatCurrency } from "@/lib/utils";

export default function InvoicesPage() {
  const { tenant } = useTenant();
  const [invoices, setInvoices] = useState<InvoiceDetails[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [formOpen, setFormOpen] = useState(false);
  const [editingInvoice, setEditingInvoice] = useState<InvoiceDetails | undefined>();
  const [sendingId, setSendingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ message: string; error: boolean } | null>(null);

  const [refreshKey, setRefreshKey] = useState(0);
  const [loadedTenant, setLoadedTenant] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetch(`/${tenant}/api/invoices`, { signal: controller.signal })
      .then(async res => {
        if (!res.ok) throw new Error("Unable to load invoices");
        const data = await res.json();
        if (controller.signal.aborted) return;
        setInvoices(data);
        setLoadError("");
        setLoadedTenant(tenant);
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setLoadError("Unable to load invoices. Please refresh and try again.");
          setInvoices([]);
          setLoadedTenant(tenant);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [tenant, refreshKey]);

  const openForm = (invoice?: InvoiceDetails) => {
    setEditingInvoice(invoice);
    setFormOpen(true);
  };

  const generatePDF = async (invoice: InvoiceDetails) => {
    try {
      const logo = await loadLogoDataUrl();
      const doc = createInvoicePdf({
        ...invoice,
        customerName: invoice.customerId?.name ?? "Unknown customer",
      }, logo);
      doc.save(invoiceFilename(invoice.invoiceNumber));
    } catch {
      setFeedback({ message: "Unable to generate the PDF. Please try again.", error: true });
    }
  };

  const emailInvoice = async (invoice: InvoiceDetails) => {
    setFeedback(null);
    setSendingId(invoice._id);
    try {
      const res = await fetch(`/${tenant}/api/email`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ invoiceId: invoice._id }),
      });
      const result = await res.json();
      if (!res.ok) {
        setFeedback({ message: result.error || "Unable to send invoice.", error: true });
        return;
      }
      setFeedback({ message: result.message || "Invoice emailed successfully.", error: false });
      setRefreshKey(key => key + 1);
    } catch {
      setFeedback({ message: "Unable to reach the email service. Please try again.", error: true });
    } finally {
      setSendingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Invoices</h1>
          <p className="text-gray-500">Create and manage client invoices.</p>
        </div>
        <Button onClick={() => openForm()}>
          <Plus className="mr-2 h-4 w-4" /> New Invoice
        </Button>
      </div>

      {formOpen && (
        <InvoiceForm
          invoice={editingInvoice}
          onClose={() => setFormOpen(false)}
          onSuccess={() => {
            setFormOpen(false);
            setFeedback({ message: editingInvoice ? "Invoice updated successfully." : "Invoice created successfully.", error: false });
            setRefreshKey(key => key + 1);
          }}
        />
      )}
      {feedback && (
        <p role={feedback.error ? "alert" : "status"} className={`rounded-md p-3 text-sm ${feedback.error ? "bg-red-50 text-red-700" : "bg-green-50 text-green-800"}`}>
          {feedback.message}
        </p>
      )}
      {loadError && <p role="alert" className="text-sm text-red-600">{loadError}</p>}

      <div className="bg-white rounded-lg shadow overflow-x-auto">
        <table className="min-w-full divide-y divide-gray-200">
          <thead className="bg-gray-50">
            <tr>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Number</th>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Date</th>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Customer</th>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Status</th>
              <th className="px-6 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">Total</th>
              <th className="px-6 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">Actions</th>
            </tr>
          </thead>
          <tbody className="bg-white divide-y divide-gray-200">
            {loading || loadedTenant !== tenant ? (
              <tr>
                <td colSpan={6} className="px-6 py-10 text-center text-gray-500">Loading invoices...</td>
              </tr>
            ) : invoices.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-6 py-10 text-center text-gray-500">No invoices found.</td>
              </tr>
            ) : (
              invoices.map((invoice) => (
                <tr key={invoice._id} className="hover:bg-gray-50">
                  <td className="px-6 py-4 whitespace-nowrap text-sm font-medium text-gray-900 flex items-center">
                    {invoice.invoiceNumber}
                    {invoice.isRecurring && <RefreshCw className="ml-2 h-3 w-3 text-blue-500" />}
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">
                    {new Date(invoice.date).toLocaleDateString()}
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">{invoice.customerId?.name ?? "Unknown customer"}</td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">
                    <span className={`px-2 inline-flex text-xs leading-5 font-semibold rounded-full uppercase ${
                      invoice.status === 'paid' ? 'bg-green-100 text-green-800' : 'bg-yellow-100 text-yellow-800'
                    }`}>
                      {invoice.status}
                    </span>
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap text-right text-sm text-gray-900 font-medium">
                    {formatCurrency(invoice.total)}
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap text-right text-sm font-medium space-x-2">
                    <Button variant="ghost" size="sm" onClick={() => openForm(invoice)}>
                      <Pencil className="h-4 w-4 mr-1" /> Edit
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => generatePDF(invoice)}>
                      <Download className="h-4 w-4 mr-1" /> PDF
                    </Button>
                    <Button variant="ghost" size="sm" disabled={sendingId !== null} onClick={() => emailInvoice(invoice)}>
                      <Mail className="h-4 w-4 mr-1" /> {sendingId === invoice._id ? "Sending..." : "Email"}
                    </Button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
