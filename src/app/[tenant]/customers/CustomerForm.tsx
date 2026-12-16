"use client";

import React from "react";
import { useTenant } from "@/components/providers/TenantProvider";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { customerSchema, type CustomerFormValues } from "@/lib/customer-schema";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger
} from "@/components/ui/Dialog";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Plus } from "lucide-react";

interface CustomerFormProps {
  onSuccess: () => void;
}

export function CustomerForm({ onSuccess }: CustomerFormProps) {
  const { tenant } = useTenant();

  const [open, setOpen] = React.useState(false);
  const [submitError, setSubmitError] = React.useState("");
  const formId = React.useId();
  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting }
  } = useForm<CustomerFormValues>({
    resolver: zodResolver(customerSchema),
    defaultValues: { name: "", email: "", phone: "", company: "" },
  });

  const onSubmit = async (data: CustomerFormValues) => {
    setSubmitError("");
    try {
      const res = await fetch(`/${tenant}/api/customers`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      const result = await res.json().catch(() => null);
      if (!res.ok) {
        const message = typeof result?.error === "string" ? result.error : "Unable to create customer. Please try again.";
        if (result?.field === "email" || result?.field === "name") {
          setError(result.field, { type: "server", message }, { shouldFocus: true });
        } else {
          setSubmitError(message);
        }
        return;
      }
      reset();
      setOpen(false);
      onSuccess();
    } catch {
      setSubmitError("Unable to reach the server. Check your connection and try again.");
    }
  };

  return (
    <Dialog open={open} onOpenChange={next => {
      if (!isSubmitting) {
        setOpen(next);
        if (!next) setSubmitError("");
      }
    }}>
      <DialogTrigger asChild>
        <Button>
          <Plus className="mr-2 h-4 w-4" /> New Customer
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-[425px]">
        <DialogHeader>
          <DialogTitle>Add New Customer</DialogTitle>
          <DialogDescription>Enter the customer’s contact and company details.</DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4 pt-4">
          <div className="space-y-2">
            <label htmlFor={`${formId}-name`} className="text-sm font-medium">Name</label>
            <Input id={`${formId}-name`} {...register("name")} placeholder="John Doe" />
            {errors.name && <p role="alert" className="text-xs text-red-500">{errors.name.message}</p>}
          </div>
          <div className="space-y-2">
            <label htmlFor={`${formId}-email`} className="text-sm font-medium">Email</label>
            <Input id={`${formId}-email`} {...register("email")} type="email" placeholder="john@example.com" />
            {errors.email && <p role="alert" className="text-xs text-red-500">{errors.email.message}</p>}
          </div>
          <div className="space-y-2">
            <label htmlFor={`${formId}-phone`} className="text-sm font-medium">Phone</label>
            <Input id={`${formId}-phone`} {...register("phone")} placeholder="+1 234 567 890" />
          </div>
          <div className="space-y-2">
            <label htmlFor={`${formId}-company`} className="text-sm font-medium">Company</label>
            <Input id={`${formId}-company`} {...register("company")} placeholder="Acme Inc." />
          </div>
          {submitError && <p role="alert" className="rounded-md bg-red-50 p-3 text-sm text-red-700">{submitError}</p>}
          <div className="flex justify-end space-x-2 pt-4">
            <Button type="button" variant="outline" disabled={isSubmitting} onClick={() => { setOpen(false); setSubmitError(""); }}>Cancel</Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? "Creating..." : "Create Customer"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
