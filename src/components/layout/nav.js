"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard,
  Package,
  Laptop,
  CalendarDays,
  Users,
  BarChart3,
  Settings,
  ClipboardList,
  CalendarPlus,
} from "lucide-react";
import { cn } from "@/lib/utils";

const NAV = {
  SUPER_ADMIN: [
    { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
    { href: "/inventory", label: "Inventory", icon: Package },
    { href: "/assets", label: "Assets", icon: Laptop },
    { href: "/boardroom", label: "Boardroom", icon: CalendarDays },
    { href: "/employees", label: "Employees", icon: Users },
    { href: "/reports", label: "Reports", icon: BarChart3 },
    { href: "/settings", label: "Settings", icon: Settings },
  ],
  EMPLOYEE: [
    { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
    { href: "/inventory", label: "Inventory", icon: Package },
    { href: "/my-assets", label: "My Assets", icon: Laptop },
    { href: "/boardroom/book", label: "Boardroom Booking", icon: CalendarPlus },
    { href: "/my-requests", label: "My Requests", icon: ClipboardList },
  ],
};

export function NavLinks({ role, badges = {}, onNavigate }) {
  const pathname = usePathname();
  const items = NAV[role] || NAV.EMPLOYEE;
  const activeHref = items
    .filter((i) => pathname === i.href || pathname.startsWith(`${i.href}/`))
    .sort((a, b) => b.href.length - a.href.length)[0]?.href;

  return (
    <nav className="grid gap-0.5">
      {items.map(({ href, label, icon: Icon }) => {
        const active = href === activeHref;
        const badge = badges[href];
        return (
          <Link
            key={href}
            href={href}
            onClick={onNavigate}
            className={cn(
              "flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground",
              active && "bg-white text-foreground shadow-xs ring-1 ring-border"
            )}
          >
            <Icon className="size-4" />
            <span className="flex-1">{label}</span>
            {badge > 0 && (
              <span className="rounded-full bg-amber-100 px-1.5 text-[11px] font-semibold text-amber-800">{badge}</span>
            )}
          </Link>
        );
      })}
    </nav>
  );
}
