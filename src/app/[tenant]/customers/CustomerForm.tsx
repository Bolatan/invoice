"use client";

import React from "react";
import { useTenant } from "@/components/providers/TenantProvider";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { customerSchema, type CustomerFormValues, type CustomerDetails } from "@/lib/customer-schema";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle
} from "@/components/ui/Dialog";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";

interface CustomerFormProps {
  customer?: CustomerDetails;
  onClose: () => void;
  onSuccess: () => void;
}

export function CustomerForm({ customer, onClose, onSuccess }: CustomerFormProps) {
  const { tenant } = useTenant();

  const [submitError, setSubmitError] = React.useState("");
  const formId = React.useId();
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting }
  } = useForm<CustomerFormValues>({
    resolver: zodResolver(customerSchema),
    defaultValues: {
      name: customer?.name ?? "",
      email: customer?.email ?? "",
      phone: customer?.phone ?? "",
      company: customer?.company ?? "",
    },
  });

  const onSubmit = async (data: CustomerFormValues) => {
    setSubmitError("");
    try {
      const res = await fetch(`/${tenant}/api/customers`, {
        method: customer ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...data, ...(customer ? { id: customer._id } : {}) }),
      });
      const result = await res.json().catch(() => null);
      if (!res.ok) {
        const message = typeof result?.error === "string" ? result.error : "Unable to save customer. Please try again.";
        if (result?.field === "email" || result?.field === "name") {
          setError(result.field, { type: "server", message }, { shouldFocus: true });
        } else {
          setSubmitError(message);
        }
        return;
      }
      onSuccess();
    } catch {
      setSubmitError("Unable to reach the server. Check your connection and try again.");
    }
  };

  return (
    <Dialog open onOpenChange={next => { if (!next && !isSubmitting) onClose(); }}>
      <DialogContent className="sm:max-w-[425px]">
        <DialogHeader>
          <DialogTitle>{customer ? "Edit Customer" : "Add New Customer"}</DialogTitle>
          <DialogDescription>{customer ? "Update the customer’s contact and company details." : "Enter the customer’s contact and company details."}</DialogDescription>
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
            <Button type="button" variant="outline" disabled={isSubmitting} onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? "Saving..." : customer ? "Save Changes" : "Create Customer"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
