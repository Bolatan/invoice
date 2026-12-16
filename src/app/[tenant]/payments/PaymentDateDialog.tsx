"use client";

import { useId, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/Dialog";

export function PaymentDateDialog({ tenant, invoiceId, invoiceNumber, onSaved }: {
  tenant: string;
  invoiceId: string;
  invoiceNumber: string;
  onSaved: (date: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const inputId = useId();

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!date || saving) return;
    setSaving(true);
    setError("");
    try {
      const response = await fetch(`/${tenant}/api/payments`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ invoiceId, date }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Unable to save the paid date.");
      onSaved(result.date);
      setOpen(false);
    } catch (error) {
      setError(error instanceof Error ? error.message : "Unable to save the paid date.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={next => {
      if (saving) return;
      setOpen(next);
      if (next) { setDate(""); setError(""); }
    }}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" type="button">Set paid date</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Paid date — {invoiceNumber}</DialogTitle>
          <DialogDescription>
            This invoice was marked paid before its status-change date was recorded. Enter the date it actually became paid.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={save} className="space-y-4">
          <div className="space-y-2">
            <label htmlFor={inputId} className="text-sm font-medium">Date marked paid</label>
            <Input id={inputId} type="date" value={date} onChange={event => setDate(event.target.value)}
              required disabled={saving} />
          </div>
          {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" disabled={saving} onClick={() => setOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={saving || !date}>{saving ? "Saving..." : "Save paid date"}</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
