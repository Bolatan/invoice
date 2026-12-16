"use client";

import React, { useState, useEffect } from "react";
import { useTenant } from "@/components/providers/TenantProvider";
import { Search, Plus, Pencil } from "lucide-react";
import { Button } from "@/components/ui/Button";
import type { CustomerDetails } from "@/lib/customer-schema";
import { Input } from "@/components/ui/Input";
import { CustomerForm } from "./CustomerForm";

export default function CustomersPage() {
  const { tenant } = useTenant();

  const [customers, setCustomers] = useState<CustomerDetails[]>([]);
  const [loadedTenant, setLoadedTenant] = useState<string | null>(null);
  const [loadError, setLoadError] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);
  const [search, setSearch] = useState("");
  const [feedback, setFeedback] = useState("");
  const [formOpen, setFormOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<CustomerDetails | undefined>();

  const openForm = (customer?: CustomerDetails) => {
    setEditingCustomer(customer);
    setFeedback("");
    setFormOpen(true);
  };

  useEffect(() => {
    const controller = new AbortController();
    fetch(`/${tenant}/api/customers`, { signal: controller.signal })
      .then(async res => {
        const data = await res.json();
        if (!res.ok || !Array.isArray(data)) throw new Error(data?.error || "Unable to load customers");
        if (!controller.signal.aborted) {
          setCustomers(data);
          setLoadError("");
          setLoadedTenant(tenant);
        }
      })
      .catch(error => {
        if (!controller.signal.aborted) {
          setCustomers([]);
          setLoadError(error instanceof Error ? error.message : "Unable to load customers");
          setLoadedTenant(tenant);
        }
      });
    return () => controller.abort();
  }, [tenant, refreshKey]);

  const visibleCustomers = customers.filter(customer =>
    [customer.name, customer.email, customer.phone, customer.company].some(value =>
      value?.toLowerCase().includes(search.trim().toLowerCase())
    )
  );

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Customers</h1>
          <p className="text-gray-500">Manage your customer relationships.</p>
        </div>
        <Button onClick={() => openForm()}>
          <Plus className="mr-2 h-4 w-4" /> New Customer
        </Button>
      </div>

      {formOpen && (
        <CustomerForm
          customer={editingCustomer}
          onClose={() => setFormOpen(false)}
          onSuccess={() => {
            setFormOpen(false);
            setFeedback(editingCustomer ? "Customer updated successfully." : "Customer created successfully.");
            setSearch("");
            setRefreshKey(key => key + 1);
          }}
        />
      )}
      {feedback && <p role="status" className="rounded-md bg-green-50 p-3 text-sm text-green-800">{feedback}</p>}
      {loadError && <p role="alert" className="rounded-md bg-red-50 p-3 text-sm text-red-700">{loadError}</p>}
      <div className="flex items-center space-x-4 bg-white p-4 rounded-lg shadow-sm">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
          <Input className="pl-10" placeholder="Search customers..." aria-label="Search customers" value={search} onChange={event => setSearch(event.target.value)} />
        </div>
      </div>

      <div className="bg-white rounded-lg shadow overflow-x-auto">
        <table className="min-w-full divide-y divide-gray-200">
          <thead className="bg-gray-50">
            <tr>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Name</th>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Company</th>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Email</th>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Phone</th>
              <th className="px-6 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">Actions</th>
            </tr>
          </thead>
          <tbody className="bg-white divide-y divide-gray-200">
            {loadedTenant !== tenant ? (
              <tr>
                <td colSpan={5} className="px-6 py-10 text-center text-gray-500">Loading customers...</td>
              </tr>
            ) : loadError ? (
              <tr><td colSpan={5} className="px-6 py-10 text-center text-gray-500">Customer list unavailable.</td></tr>
            ) : visibleCustomers.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-6 py-10 text-center text-gray-500">{search.trim() ? "No matching customers." : "No customers found."}</td>
              </tr>
            ) : (
              visibleCustomers.map((customer) => (
                <tr key={customer._id} className="hover:bg-gray-50">
                  <td className="px-6 py-4 whitespace-nowrap text-sm font-medium text-gray-900">{customer.name}</td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">{customer.company || "-"}</td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">{customer.email}</td>
                  <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">{customer.phone || "-"}</td>
                  <td className="px-6 py-4 whitespace-nowrap text-right text-sm font-medium">
                    <Button variant="ghost" size="sm" onClick={() => openForm(customer)} aria-label={`Edit ${customer.name}`}>
                      <Pencil className="h-4 w-4 mr-1" /> Edit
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
