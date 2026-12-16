"use client";

import React, { useEffect, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useTenant } from "@/components/providers/TenantProvider";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { DEFAULT_TAX_CONFIG, taxConfigSchema, type TaxConfig } from "@/lib/tax";
import { calculateInvoiceTotals } from "@/lib/invoice";
import { formatCurrency } from "@/lib/utils";

export default function TaxesPage() {
  const { tenant } = useTenant();
  const [loadedTenant, setLoadedTenant] = useState<string | null>(null);
  const [loadError, setLoadError] = useState("");
  const [feedback, setFeedback] = useState<{ error: boolean; text: string } | null>(null);
  const [refresh, setRefresh] = useState(0);
  const { register, control, handleSubmit, reset, formState: { errors, isSubmitting } } = useForm<TaxConfig>({
    resolver: zodResolver(taxConfigSchema),
    defaultValues: DEFAULT_TAX_CONFIG,
  });
  const taxMode = useWatch({ control, name: "taxMode" });
  const taxValue = useWatch({ control, name: "taxValue" });
  const example = calculateInvoiceTotals([{ description: "Example", quantity: 1, rate: 100000 }], { taxMode, taxValue });
  const currency = (amount: number) => Number.isFinite(amount) ? formatCurrency(amount) : "—";

  useEffect(() => {
    const controller = new AbortController();
    fetch(`/${tenant}/api/taxes`, { signal: controller.signal })
      .then(async res => {
        if (!res.ok) throw new Error("Unable to load tax settings");
        const data = taxConfigSchema.parse(await res.json());
        if (!controller.signal.aborted) {
          reset(data);
          setLoadError("");
          setLoadedTenant(tenant);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setLoadError("Unable to load tax settings. Please retry.");
          setLoadedTenant(tenant);
        }
      });
    return () => controller.abort();
  }, [tenant, reset, refresh]);

  const save = async (data: TaxConfig) => {
    setFeedback(null);
    try {
      const res = await fetch(`/${tenant}/api/taxes`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      const result = await res.json().catch(() => null);
      if (!res.ok) throw new Error(result?.error || "Unable to save tax settings");
      reset(taxConfigSchema.parse(result));
      setFeedback({ error: false, text: "Tax settings saved. New invoices will use this default." });
    } catch (error) {
      setFeedback({ error: true, text: error instanceof Error ? error.message : "Unable to save tax settings." });
    }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Taxes</h1>
        <p className="text-gray-500">Set the default tax calculation for new invoices.</p>
      </div>
      {loadedTenant !== tenant ? (
        <p className="text-gray-500">Loading tax settings...</p>
      ) : loadError ? (
        <div role="alert" className="rounded-lg bg-white shadow p-6 space-y-3">
          <p className="text-red-600">{loadError}</p>
          <Button variant="outline" onClick={() => { setLoadedTenant(null); setRefresh(value => value + 1); }}>Retry</Button>
        </div>
      ) : (
        <>
          {feedback && <p role={feedback.error ? "alert" : "status"} className={`rounded-md p-3 text-sm ${feedback.error ? "bg-red-50 text-red-700" : "bg-green-50 text-green-800"}`}>{feedback.text}</p>}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
            <form onSubmit={handleSubmit(save)} className="rounded-lg bg-white shadow p-6 space-y-5">
              <fieldset disabled={isSubmitting} className="space-y-5">
                <legend className="text-lg font-semibold text-gray-900 mb-3">Default invoice tax</legend>
                <div className="space-y-2">
                  <label htmlFor="tax-mode" className="text-sm font-medium">Calculation type</label>
                  <select id="tax-mode" {...register("taxMode")}
                    className="flex h-10 w-full rounded-md border border-gray-300 bg-white px-3 text-sm">
                    <option value="percentage">Percentage of subtotal</option>
                    <option value="fixed">Fixed amount (₦)</option>
                  </select>
                </div>
                <div className="space-y-2">
                  <label htmlFor="tax-value" className="text-sm font-medium">{taxMode === "percentage" ? "Tax percentage (%)" : "Fixed tax amount (₦)"}</label>
                  <Input id="tax-value" type="number" min="0" max={taxMode === "percentage" ? 100 : undefined} step="any" {...register("taxValue", { valueAsNumber: true })} />
                  {errors.taxValue && <p role="alert" className="text-sm text-red-600">{errors.taxValue.message}</p>}
                  <p className="text-xs text-gray-500">Enter 0 to apply no tax.</p>
                </div>
                <Button type="submit" disabled={isSubmitting}>{isSubmitting ? "Saving..." : "Save Tax Settings"}</Button>
              </fieldset>
            </form>
            <div className="rounded-lg bg-white shadow p-6 space-y-4 text-sm">
              <h2 className="text-lg font-semibold text-gray-900">Calculation preview</h2>
              <div className="flex justify-between gap-4"><span>Example subtotal</span><span>{currency(example.subtotal)}</span></div>
              <div className="flex justify-between gap-4"><span>Tax</span><span>{currency(example.tax)}</span></div>
              <div className="flex justify-between gap-4 border-t pt-3 font-semibold text-base"><span>Invoice total</span><span>{currency(example.total)}</span></div>
              <p className="text-xs text-gray-500">Changing this default does not recalculate previously saved invoices. Individual invoices can use a different tax rate or amount.</p>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
