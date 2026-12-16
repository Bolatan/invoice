"use client";

import React from "react";
import Link from "next/link";
import Image from "next/image";
import { usePathname, useParams } from "next/navigation";
import {
  LayoutDashboard,
  Users,
  FileText,
  Receipt,
  CreditCard,
  TrendingDown,
  BarChart3,
  Percent,
  Settings
} from "lucide-react";
import { cn } from "@/lib/utils";

export function Sidebar() {
  const pathname = usePathname();
  const params = useParams();
  const tenant = params?.tenant as string || 'default';

  const navigation = [
    { name: "Dashboard", href: `/${tenant}`, icon: LayoutDashboard },
    { name: "Customers", href: `/${tenant}/customers`, icon: Users },
    { name: "Proposals", href: `/${tenant}/proposals`, icon: FileText },
    { name: "Invoices", href: `/${tenant}/invoices`, icon: Receipt },
    { name: "Taxes", href: `/${tenant}/taxes`, icon: Percent },
    { name: "Payments Received", href: `/${tenant}/payments`, icon: CreditCard },
    { name: "Expenses", href: `/${tenant}/expenses`, icon: TrendingDown },
    { name: "Reports", href: `/${tenant}/reports`, icon: BarChart3 },
  ];

  return (
    <div className="flex flex-col w-64 shrink-0 bg-brand text-white min-h-screen">
      <div className="px-6 py-7">
        <Link href={`/${tenant}`} aria-label="Tech Trends home">
          <Image
            src="/brand/logo-full-white.png"
            alt="Tech Trends"
            width={168}
            height={47}
            priority
          />
        </Link>
      </div>
      <nav className="flex-1 px-4 space-y-1">
        {navigation.map((item) => {
          const isActive = pathname === item.href || (item.href !== `/${tenant}` && pathname?.startsWith(item.href + '/'));
          return (
            <Link
              key={item.name}
              href={item.href}
              className={cn(
                "flex items-center px-4 py-3 text-sm font-medium rounded-lg transition-colors",
                isActive
                  ? "bg-white text-brand"
                  : "text-neutral-300 hover:bg-brand-soft hover:text-white"
              )}
            >
              <item.icon className="mr-3 h-5 w-5" />
              {item.name}
            </Link>
          );
        })}
      </nav>
      <div className="p-4 border-t border-white/10">
        <Link
          href={`/${tenant}/settings`}
          className="flex items-center px-4 py-3 text-sm font-medium text-neutral-300 rounded-lg hover:bg-brand-soft hover:text-white transition-colors"
        >
          <Settings className="mr-3 h-5 w-5" />
          Settings
        </Link>
      </div>
    </div>
  );
}
