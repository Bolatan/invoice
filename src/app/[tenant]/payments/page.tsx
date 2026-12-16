"use client";

import React, { useState, useEffect } from "react";
import { useTenant } from "@/components/providers/TenantProvider";
import { Plus, Receipt } from "lucide-react";
import { Button } from "@/components/ui/Button";
import jsPDF from "jspdf";
import { BRAND, loadLogoDataUrl } from "@/lib/brand";
import { formatCurrency } from "@/lib/utils";
import type { PaymentActivity } from "@/lib/payment-activity";
import { PaymentDateDialog } from "./PaymentDateDialog";

export default function PaymentsPage() {
  const { tenant } = useTenant();
  const [payments, setPayments] = useState<PaymentActivity[]>([]);
  const [loading, setLoading] = useState(true);

  const [loadError, setLoadError] = useState("");
  const [loadedTenant, setLoadedTenant] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetch(`/${tenant}/api/payments`, { signal: controller.signal })
      .then(async res => {
        if (!res.ok) throw new Error("Unable to load payments");
        const data = await res.json();
        if (!controller.signal.aborted) {
          setPayments(data);
          setLoadError("");
          setLoadedTenant(tenant);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setPayments([]);
          setLoadError("Unable to load payments. Please refresh and try again.");
          setLoadedTenant(tenant);
        }
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [tenant]);

  const generateReceipt = async (payment: PaymentActivity) => {
    if (payment.source !== "recorded") return;
    const doc = new jsPDF();
    const logo = await loadLogoDataUrl();
    if (logo) {
      const w = 52;
      doc.addImage(logo, "PNG", 200 - 6 - w, 14, w, w / BRAND.logoRatio);
    }

    doc.setFontSize(20);
    doc.text("PAYMENT RECEIPT", 14, 22);

    doc.setFontSize(12);
    doc.text(`Receipt Number: ${payment.paymentNumber}`, 14, 40);
    doc.text(`Date: ${payment.date ? new Date(payment.date).toLocaleDateString() : "Not recorded"}`, 14, 50);
    doc.text(`Received From: ${payment.customerId?.name ?? "Unknown customer"}`, 14, 60);
    doc.text(`Amount Received: NGN ${payment.amount.toFixed(2)}`, 14, 70);
    doc.text(`Payment Mode: ${payment.paymentMode}`, 14, 80);
    if (payment.reference) {
      doc.text(`Reference: ${payment.reference}`, 14, 90);
    }

    doc.rect(10, 10, 190, 100);

    doc.save(`Receipt_${payment.paymentNumber}.pdf`);
  };

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Payments Received</h1>
          <p className="text-gray-500">View recorded receipts and invoices marked paid.</p>
        </div>
        <Button>
          <Plus className="mr-2 h-4 w-4" /> Record Payment
        </Button>
      </div>

      {loadError && <p role="alert" className="text-sm text-red-600">{loadError}</p>}
      <div className="bg-white rounded-lg shadow overflow-x-auto">
        <table className="min-w-full divide-y divide-gray-200">
          <thead className="bg-gray-50">
            <tr>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Date</th>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Number</th>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Customer</th>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Invoice</th>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Mode</th>
              <th className="px-6 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">Amount</th>
              <th className="px-6 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">Actions</th>
            </tr>
          </thead>
          <tbody className="bg-white divide-y divide-gray-200">
            {loading || loadedTenant !== tenant ? (
              <tr>
                <td colSpan={7} className="px-6 py-10 text-center text-gray-500">Loading payments...</td>
              </tr>
            ) : payments.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-6 py-10 text-center text-gray-500">No payments found.</td>
              </tr>
            ) : (
              payments.map((payment) => (
                <tr key={payment._id} className="hover:bg-gray-50">
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">
                    {payment.date ? new Date(payment.date).toLocaleDateString() : "Not recorded"}
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm font-medium text-gray-900">{payment.paymentNumber ?? "—"}</td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">{payment.customerId?.company || payment.customerId?.name || "Unknown customer"}</td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">{payment.invoiceId?.invoiceNumber ?? "—"}</td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500 capitalize">{payment.source === "invoice_status" ? (
                    <span className="inline-flex rounded-full bg-green-100 px-2 py-1 text-xs font-medium text-green-800" title="Confirmed by invoice status; payment method not recorded">Marked paid</span>
                  ) : payment.paymentMode.replaceAll("_", " ")}</td>
                  <td className="px-6 py-4 whitespace-nowrap text-right text-sm text-gray-900 font-medium">
                    {formatCurrency(payment.amount)}
                  </td>
                  <td className="px-6 py-4 whitespace-nowrap text-right text-sm font-medium">
                    {payment.source === "recorded" ? (
                      <Button variant="ghost" size="sm" onClick={() => generateReceipt(payment)}>
                        <Receipt className="h-4 w-4 mr-1" /> Receipt
                      </Button>
                    ) : !payment.date && payment.invoiceId ? (
                      <PaymentDateDialog
                        tenant={tenant}
                        invoiceId={payment.invoiceId._id}
                        invoiceNumber={payment.invoiceId.invoiceNumber}
                        onSaved={date => setPayments(rows => rows.map(row => row._id === payment._id ? { ...row, date } : row)
                          .sort((a, b) => (b.date ? Date.parse(b.date) : 0) - (a.date ? Date.parse(a.date) : 0)))}
                      />
                    ) : <span className="text-xs text-gray-500">Status confirmation</span>}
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
