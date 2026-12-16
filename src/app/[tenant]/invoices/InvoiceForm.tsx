"use client";

import React, { useState, useEffect, useId } from "react";
import { useTenant } from "@/components/providers/TenantProvider";
import { useForm, useFieldArray, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/Dialog";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Trash2 } from "lucide-react";
import { formatCurrency } from "@/lib/utils";
import { calculateInvoiceTotals, type InvoiceDetails } from "@/lib/invoice";
import { invoiceSchema, invoiceStatuses, invoiceStatusSchema, type InvoiceFormValues } from "@/lib/invoice-schema";
import { DEFAULT_TAX_CONFIG, taxConfigSchema } from "@/lib/tax";

interface InvoiceFormProps {
  invoice?: InvoiceDetails;
  onClose: () => void;
  onSuccess: () => void;
}

const dateInput = (date: string) => date.slice(0, 10);
const displayAmount = (amount: number) => Number.isFinite(amount) ? formatCurrency(amount) : "—";

function getDefaults(invoice?: InvoiceDetails): InvoiceFormValues {
  if (invoice) {
    return {
      invoiceNumber: invoice.invoiceNumber,
      customerId: invoice.customerId?._id ?? "",
      date: dateInput(invoice.date),
      dueDate: dateInput(invoice.dueDate),
      subscriptionStartDate: invoice.subscriptionStartDate ? dateInput(invoice.subscriptionStartDate) : "",
      subscriptionEndDate: invoice.subscriptionEndDate ? dateInput(invoice.subscriptionEndDate) : "",
      isRecurring: invoice.isRecurring ?? false,
      recurringInterval: invoice.recurringInterval ?? "monthly",
      items: invoice.items.map(({ description, quantity, rate }) => ({ description, quantity, rate })),
      tax: invoice.tax ?? 0,
      taxMode: invoice.taxMode ?? "fixed",
      taxValue: invoice.taxValue ?? invoice.tax ?? 0,
      notes: invoice.notes ?? "",
      status: invoiceStatusSchema.safeParse(invoice.status).data,
    };
  }
  return {
    invoiceNumber: `INV-${Date.now().toString().slice(-6)}`,
    customerId: "",
    date: dateInput(new Date().toISOString()),
    dueDate: dateInput(new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString()),
    subscriptionStartDate: "",
    subscriptionEndDate: "",
    items: [{ description: "", quantity: 1, rate: 0 }],
    isRecurring: false,
    recurringInterval: "monthly",
    tax: 0,
    ...DEFAULT_TAX_CONFIG,
    notes: "",
  };
}

export function InvoiceForm({ invoice, onClose, onSuccess }: InvoiceFormProps) {
  const { tenant } = useTenant();
  const formId = useId();
  const [customers, setCustomers] = useState<Array<{ _id: string; name: string }>>([]);
  const [customersLoading, setCustomersLoading] = useState(true);
  const [customerError, setCustomerError] = useState("");
  const [submitError, setSubmitError] = useState("");
  const [taxLoading, setTaxLoading] = useState(!invoice);
  const [taxError, setTaxError] = useState("");

  const {
    register,
    handleSubmit,
    control,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<InvoiceFormValues>({
    resolver: zodResolver(invoiceSchema),
    defaultValues: getDefaults(invoice),
  });

  const { fields, append, remove } = useFieldArray({ control, name: "items" });
  const items = useWatch({ control, name: "items" });
  const taxMode = useWatch({ control, name: "taxMode" });
  const taxValue = useWatch({ control, name: "taxValue" });
  const isRecurring = useWatch({ control, name: "isRecurring" });
  const totals = calculateInvoiceTotals(items, { taxMode: taxMode ?? "fixed", taxValue: taxValue ?? 0 });

  useEffect(() => {
    const controller = new AbortController();
    fetch(`/${tenant}/api/customers`, { signal: controller.signal })
      .then(async res => {
        if (!res.ok) throw new Error("Unable to load customers");
        setCustomers(await res.json());
      })
      .catch(() => {
        if (!controller.signal.aborted) setCustomerError("Unable to load customers. Close and reopen this form to retry.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setCustomersLoading(false);
      });
    return () => controller.abort();
  }, [tenant]);

  useEffect(() => {
    if (invoice) return;
    const controller = new AbortController();
    fetch(`/${tenant}/api/taxes`, { signal: controller.signal })
      .then(async res => {
        if (!res.ok) throw new Error("Unable to load tax settings");
        const config = taxConfigSchema.parse(await res.json());
        if (!controller.signal.aborted) {
          setValue("taxMode", config.taxMode);
          setValue("taxValue", config.taxValue);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setTaxError("Unable to load the default tax settings. Close and reopen this form to retry.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setTaxLoading(false);
      });
    return () => controller.abort();
  }, [tenant, invoice, setValue]);

  const onSubmit = async (data: InvoiceFormValues) => {
    setSubmitError("");
    const config = taxConfigSchema.safeParse({
      taxMode: data.taxMode,
      taxValue: data.taxValue,
    });
    if (!config.success) {
      setSubmitError(config.error.issues[0]?.message || "Invalid tax settings.");
      return;
    }
    const calculated = calculateInvoiceTotals(data.items, config.data);
    if (!Number.isFinite(calculated.total)) {
      setSubmitError("Invoice amount is too large or invalid.");
      return;
    }
    const { status, ...editableData } = data;
    // Preserve an automatic payment/email status change occurring while the
    // form is open unless the user deliberately selected a new status.
    const statusUpdate = invoice && status !== invoice.status && status !== undefined ? { status } : {};
    try {
      const res = await fetch(`/${tenant}/api/invoices`, {
        method: invoice ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...editableData, ...calculated, ...statusUpdate, ...(invoice ? { id: invoice._id } : {}) }),
      });

      const result = await res.json().catch(() => ({}));
      if (!res.ok) {
        setSubmitError(result.error || "Unable to save invoice. Please check the details and try again.");
        return;
      }
      onSuccess();
    } catch {
      setSubmitError("Unable to reach the server. Please try again.");
    }
  };

  return (
    <Dialog open onOpenChange={open => { if (!open && !isSubmitting) onClose(); }}>
      <DialogContent className="sm:max-w-[800px] max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{invoice ? "Edit Invoice" : "Create New Invoice"}</DialogTitle>
          <DialogDescription>{invoice ? "Update the customer, dates, status, and invoice items." : "Enter the customer, dates, and invoice items."}</DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-6 pt-4">
          {invoice?.status === "paid" && (
            <p className="rounded-md bg-amber-50 p-3 text-sm text-amber-800">
              This invoice is marked paid. Status-confirmed balances update Payments Received; actual recorded receipts remain unchanged.
            </p>
          )}
          <fieldset disabled={isSubmitting} className="space-y-6">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-2">
                <label htmlFor={`${formId}-number`} className="text-sm font-medium">Invoice Number</label>
                <Input id={`${formId}-number`} {...register("invoiceNumber")} />
                {errors.invoiceNumber && <p className="text-xs text-red-600">{errors.invoiceNumber.message}</p>}
              </div>
              <div className="space-y-2">
                <label htmlFor={`${formId}-customer`} className="text-sm font-medium">Customer</label>
                <select
                  id={`${formId}-customer`}
                  {...register("customerId")}
                  disabled={customersLoading || !!customerError}
                  className="flex h-10 w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  <option value="">{customersLoading ? "Loading customers..." : "Select a customer"}</option>
                  {invoice?.customerId && !customers.some(c => c._id === invoice.customerId?._id) && (
                    <option value={invoice.customerId._id}>{invoice.customerId.name}</option>
                  )}
                  {customers.map(c => <option key={c._id} value={c._id}>{c.name}</option>)}
                </select>
                {(customerError || errors.customerId) && <p role="alert" className="text-xs text-red-600">{customerError || errors.customerId?.message}</p>}
              </div>
              <div className="space-y-2">
                <label htmlFor={`${formId}-date`} className="text-sm font-medium">Date</label>
                <Input id={`${formId}-date`} {...register("date")} type="date" />
                {errors.date && <p className="text-xs text-red-600">{errors.date.message}</p>}
              </div>
              <div className="space-y-2">
                <label htmlFor={`${formId}-due`} className="text-sm font-medium">Due Date</label>
                <Input id={`${formId}-due`} {...register("dueDate")} type="date" />
                {errors.dueDate && <p className="text-xs text-red-600">{errors.dueDate.message}</p>}
              </div>
              <div className="space-y-2">
                <label htmlFor={`${formId}-subscription-start`} className="text-sm font-medium">Subscription Start Date <span className="font-normal text-gray-500">(optional)</span></label>
                <Input id={`${formId}-subscription-start`} {...register("subscriptionStartDate")} type="date" />
                {errors.subscriptionStartDate && <p role="alert" className="text-xs text-red-600">{errors.subscriptionStartDate.message}</p>}
              </div>
              <div className="space-y-2">
                <label htmlFor={`${formId}-subscription-end`} className="text-sm font-medium">Subscription End Date <span className="font-normal text-gray-500">(optional)</span></label>
                <Input id={`${formId}-subscription-end`} {...register("subscriptionEndDate")} type="date" />
                {errors.subscriptionEndDate && <p role="alert" className="text-xs text-red-600">{errors.subscriptionEndDate.message}</p>}
              </div>
              {invoice && (
                <div className="space-y-2 sm:col-span-2">
                  <label htmlFor={`${formId}-status`} className="text-sm font-medium">Invoice Status</label>
                  <select id={`${formId}-status`} {...register("status")}
                    className="flex h-10 w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500">
                    <option value="" disabled>Select status</option>
                    {invoiceStatuses.map(status => (
                      <option key={status} value={status}>{status[0].toUpperCase() + status.slice(1)}</option>
                    ))}
                  </select>
                  {errors.status && <p role="alert" className="text-xs text-red-600">{errors.status.message}</p>}
                  <p className="text-xs text-gray-500">Marking Paid confirms the remaining balance in Payments Received. Existing receipt records are not changed.</p>
                </div>
              )}
            </div>

            <div className="space-y-2">
              <div className="flex items-center space-x-2">
                <input type="checkbox" {...register("isRecurring")} id={`${formId}-recurring`} />
                <label htmlFor={`${formId}-recurring`} className="text-sm font-medium">Recurring Invoice</label>
              </div>
              {isRecurring && (
                <select
                  aria-label="Recurring interval"
                  {...register("recurringInterval")}
                  className="mt-2 flex h-10 w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm"
                >
                  <option value="weekly">Weekly</option>
                  <option value="monthly">Monthly</option>
                  <option value="yearly">Yearly</option>
                </select>
              )}
              {errors.recurringInterval && <p className="text-xs text-red-600">{errors.recurringInterval.message}</p>}
            </div>

            <div className="space-y-4">
              <div className="flex justify-between items-center">
                <h3 className="text-sm font-semibold">Items</h3>
                <Button type="button" variant="outline" size="sm" onClick={() => append({ description: "", quantity: 1, rate: 0 })}>
                  Add Item
                </Button>
              </div>
              {fields.map((field, index) => (
                <div key={field.id} className="grid grid-cols-2 sm:grid-cols-[minmax(0,3fr)_minmax(0,1fr)_minmax(0,1.5fr)_minmax(0,1.5fr)_auto] gap-2 items-start">
                  <div className="col-span-2 sm:col-span-1 space-y-1">
                    <label className="text-xs font-medium" htmlFor={`${field.id}-description`}>Description</label>
                    <Input id={`${field.id}-description`} {...register(`items.${index}.description`)} placeholder="Description" />
                    {errors.items?.[index]?.description && <p className="text-xs text-red-600">{errors.items[index]?.description?.message}</p>}
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-medium" htmlFor={`${field.id}-quantity`}>Quantity</label>
                    <Input id={`${field.id}-quantity`} {...register(`items.${index}.quantity`, { valueAsNumber: true })} type="number" min="1" step="any" />
                    {errors.items?.[index]?.quantity && <p className="text-xs text-red-600">{errors.items[index]?.quantity?.message}</p>}
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-medium" htmlFor={`${field.id}-rate`}>Rate (₦)</label>
                    <Input id={`${field.id}-rate`} {...register(`items.${index}.rate`, { valueAsNumber: true })} type="number" min="0" step="any" />
                    {errors.items?.[index]?.rate && <p className="text-xs text-red-600">{errors.items[index]?.rate?.message}</p>}
                  </div>
                  <div className="space-y-1 min-w-0">
                    <span className="text-xs font-medium">Amount</span>
                    <output className="flex min-h-10 items-center text-sm font-medium break-all">
                      {displayAmount(totals.items[index]?.amount ?? 0)}
                    </output>
                  </div>
                  <div className="pt-5">
                    <Button type="button" variant="ghost" size="sm" disabled={fields.length === 1} aria-label={`Remove item ${index + 1}`} onClick={() => remove(index)}>
                      <Trash2 className="h-4 w-4 text-red-500" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 border-t pt-4">
              <div className="space-y-2">
                <label htmlFor={`${formId}-notes`} className="text-sm font-medium">Notes</label>
                <textarea id={`${formId}-notes`} {...register("notes")} rows={3} className="w-full rounded-md border border-gray-300 p-2 text-sm" />
              </div>
              <div className="space-y-3 text-sm">
                <div className="flex justify-between"><span>Subtotal</span><output>{displayAmount(totals.subtotal)}</output></div>
                <div className="space-y-2">
                  <label htmlFor={`${formId}-tax-mode`}>Tax calculation</label>
                  <select id={`${formId}-tax-mode`} {...register("taxMode")} disabled={taxLoading || !!taxError}
                    className="flex h-10 w-full rounded-md border border-gray-300 bg-white px-3 text-sm">
                    <option value="percentage">Percentage of subtotal</option>
                    <option value="fixed">Fixed amount (₦)</option>
                  </select>
                </div>
                <div className="flex items-center justify-between gap-4">
                  <label htmlFor={`${formId}-tax-value`}>{taxMode === "percentage" ? "Tax rate (%)" : "Fixed tax amount (₦)"}</label>
                  <Input id={`${formId}-tax-value`} className="max-w-32" {...register("taxValue", { valueAsNumber: true })}
                    disabled={taxLoading || !!taxError} type="number" min="0" max={taxMode === "percentage" ? 100 : undefined} step="any" />
                </div>
                {taxLoading && <p className="text-xs text-gray-500">Loading default tax settings...</p>}
                {(taxError || errors.taxValue) && <p role="alert" className="text-xs text-red-600">{taxError || errors.taxValue?.message}</p>}
                <div className="flex justify-between"><span>Calculated tax</span><output>{taxLoading ? "—" : displayAmount(totals.tax)}</output></div>
                <div className="flex justify-between font-semibold text-base border-t pt-3"><span>Total</span><output>{displayAmount(totals.total)}</output></div>
              </div>
            </div>
          </fieldset>

          {submitError && <p role="alert" className="text-sm text-red-600">{submitError}</p>}
          <div className="flex justify-end space-x-2 pt-4">
            <Button type="button" variant="outline" disabled={isSubmitting} onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={isSubmitting || customersLoading || !!customerError || taxLoading || !!taxError}>
              {isSubmitting ? "Saving..." : invoice ? "Save Changes" : "Create Invoice"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
