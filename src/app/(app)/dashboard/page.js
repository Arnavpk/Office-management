import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  CalendarPlus,
  CheckCircle2,
  ClipboardList,
  Laptop,
  Package,
  PackageCheck,
  PackagePlus,
  PackageX,
  Plus,
  ShieldAlert,
  UserCheck,
} from "lucide-react";
import { requireUser, isAdmin } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { fmtQty, param } from "@/lib/utils";
import { dbDateToISO, formatDateOnly, formatDateTime, timeRangeLabel, todayISO } from "@/lib/dates";
import { getInventoryCategories, serializeItem, stockWhere } from "@/lib/inventory-queries";
import { getAssetCategories } from "@/lib/asset-queries";
import { isPastSlot } from "@/lib/boardroom";
import { PageHeader } from "@/components/common/page-header";
import { StatCard } from "@/components/common/stat-card";
import { EmptyState } from "@/components/common/empty-state";
import { BookingStatusBadge, StockBadge, TransactionBadge } from "@/components/common/status-badges";
import { ItemFormDialog } from "@/components/inventory/item-form-dialog";
import { StockDialog } from "@/components/inventory/stock-dialog";
import { AssetFormDialog } from "@/components/assets/asset-form-dialog";
import { ReviewActions } from "@/components/boardroom/review-actions";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export const metadata = { title: "Dashboard" };

export default async function DashboardPage({ searchParams }) {
  const user = await requireUser();
  const sp = await searchParams;
  const banner =
    param(sp, "denied") === "1" ? (
      <Alert variant="warning" className="mb-4">
        <ShieldAlert />
        <span>That page is only available to the Super Admin.</span>
      </Alert>
    ) : param(sp, "welcome") === "1" ? (
      <Alert variant="success" className="mb-4">
        <CheckCircle2 />
        <span>Setup complete. Next: add your employees under Employees, then review inventory and assets.</span>
      </Alert>
    ) : null;

  return (
    <>
      {banner}
      {isAdmin(user) ? <AdminDashboard /> : <EmployeeDashboard user={user} />}
    </>
  );
}

function SectionCard({ title, href, linkLabel = "View all", children, className }) {
  return (
    <Card className={className}>
      <CardHeader className="flex-row items-center pb-3">
        <CardTitle>{title}</CardTitle>
        {href && (
          <CardAction>
            <Link href={href} className="flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground">
              {linkLabel} <ArrowRight className="size-3" />
            </Link>
          </CardAction>
        )}
      </CardHeader>
      <div className="px-5 pb-4">{children}</div>
    </Card>
  );
}

function ListRow({ primary, secondary, right }) {
  return (
    <li className="flex items-center justify-between gap-3 py-2.5">
      <div className="min-w-0">
        <p className="truncate text-sm font-medium">{primary}</p>
        {secondary && <p className="truncate text-xs text-muted-foreground">{secondary}</p>}
      </div>
      {right && <div className="shrink-0 text-right text-sm">{right}</div>}
    </li>
  );
}

// ─────────────────────────── Super Admin ───────────────────────────

async function AdminDashboard() {
  const today = todayISO();
  const [
    totalItems,
    attentionCount,
    totalAssets,
    availableAssets,
    assignedAssets,
    pendingCount,
    recentUsage,
    recentStock,
    recentAssignments,
    pending,
    lowStock,
    invCategories,
    assetCategories,
    activeItems,
  ] = await Promise.all([
    prisma.inventoryItem.count({ where: { isActive: true } }),
    prisma.inventoryItem.count({ where: { isActive: true, ...stockWhere("attention") } }),
    prisma.asset.count({ where: { isActive: true } }),
    prisma.asset.count({ where: { isActive: true, status: "AVAILABLE" } }),
    prisma.asset.count({ where: { isActive: true, status: "ASSIGNED" } }),
    prisma.boardroomBooking.count({ where: { status: "PENDING" } }),
    prisma.inventoryTransaction.findMany({ where: { type: "USAGE" }, include: { item: true, user: { select: { name: true } } }, orderBy: { createdAt: "desc" }, take: 6 }),
    prisma.inventoryTransaction.findMany({ where: { type: { in: ["STOCK_IN", "STOCK_OUT"] } }, include: { item: true }, orderBy: { createdAt: "desc" }, take: 6 }),
    prisma.assetAssignment.findMany({ include: { asset: true, user: { select: { name: true } } }, orderBy: { createdAt: "desc" }, take: 6 }),
    prisma.boardroomBooking.findMany({ where: { status: "PENDING" }, include: { user: { select: { name: true } } }, orderBy: [{ date: "asc" }, { startMinute: "asc" }], take: 4 }),
    prisma.inventoryItem.findMany({ where: { isActive: true, ...stockWhere("attention") }, include: { category: true }, orderBy: { quantity: "asc" }, take: 8 }),
    getInventoryCategories(),
    getAssetCategories(),
    prisma.inventoryItem.findMany({ where: { isActive: true }, include: { category: true }, orderBy: { name: "asc" } }),
  ]);
  const outCount = lowStock.filter((i) => Number(i.quantity) <= 0).length;

  return (
    <>
      <PageHeader title="Dashboard" description="Everything that needs your attention today." />

      <div className="mb-6 flex flex-wrap gap-2">
        <ItemFormDialog
          categories={invCategories.map((c) => ({ id: c.id, name: c.name }))}
          trigger={
            <Button>
              <Plus /> Add Inventory
            </Button>
          }
        />
        <AssetFormDialog
          categories={assetCategories}
          trigger={
            <Button variant="outline">
              <Laptop /> Add Asset
            </Button>
          }
        />
        <StockDialog
          mode="in"
          items={activeItems.map(serializeItem)}
          trigger={
            <Button variant="outline">
              <PackagePlus /> Add Stock
            </Button>
          }
        />
        <Button variant="outline" asChild>
          <Link href="/boardroom">
            <CalendarClock /> Manage Boardroom
          </Link>
        </Button>
      </div>

      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <StatCard label="Total Inventory Items" value={totalItems} icon={Package} href="/inventory" />
        <StatCard
          label="Low Stock Items"
          value={attentionCount}
          icon={AlertTriangle}
          tone={attentionCount ? "warning" : "success"}
          href="/inventory?stock=attention"
          hint={outCount ? `${outCount} out of stock` : undefined}
        />
        <StatCard label="Total Assets" value={totalAssets} icon={Laptop} href="/assets" />
        <StatCard label="Available Assets" value={availableAssets} icon={PackageCheck} tone="success" href="/assets?status=AVAILABLE" />
        <StatCard label="Assigned Assets" value={assignedAssets} icon={UserCheck} tone="info" href="/assets?status=ASSIGNED" />
        <StatCard label="Pending Requests" value={pendingCount} icon={CalendarClock} tone={pendingCount ? "warning" : "default"} href="/boardroom" hint="Boardroom" />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <SectionCard title="Pending boardroom requests" href="/boardroom" className="lg:col-span-2">
          {pending.length === 0 ? (
            <p className="py-4 text-sm text-muted-foreground">No requests waiting for approval.</p>
          ) : (
            <ul className="divide-y">
              {pending.map((p) => {
                const date = dbDateToISO(p.date);
                const when = `${formatDateOnly(date)}, ${timeRangeLabel(p.startMinute, p.endMinute)}`;
                return (
                  <li key={p.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">{p.title}</p>
                      <p className="text-xs text-muted-foreground">
                        {p.user.name} · {when} · {p.attendees} attendees
                      </p>
                    </div>
                    <ReviewActions booking={{ id: p.id, title: p.title, userName: p.user.name, when }} canApprove={!isPastSlot(date, p.startMinute)} />
                  </li>
                );
              })}
            </ul>
          )}
        </SectionCard>

        <SectionCard title="Low stock alerts" href="/inventory?stock=attention">
          {lowStock.length === 0 ? (
            <p className="flex items-center gap-2 py-4 text-sm text-emerald-700">
              <CheckCircle2 className="size-4" /> All items are above their minimum level.
            </p>
          ) : (
            <ul className="divide-y">
              {lowStock.map((i) => (
                <ListRow
                  key={i.id}
                  primary={<Link href={`/inventory/${i.id}`} className="hover:underline">{i.name}</Link>}
                  secondary={`${i.category.name} · min ${fmtQty(i.minStockLevel)} ${i.unit}`}
                  right={
                    <div className="flex items-center gap-3">
                      <span className="tabular-nums">
                        {fmtQty(i.quantity)} {i.unit}
                      </span>
                      <StockBadge quantity={Number(i.quantity)} minStockLevel={Number(i.minStockLevel)} />
                    </div>
                  }
                />
              ))}
            </ul>
          )}
        </SectionCard>

        <SectionCard title="Recent inventory usage" href="/reports?type=usage">
          {recentUsage.length === 0 ? (
            <p className="py-4 text-sm text-muted-foreground">No usage recorded yet.</p>
          ) : (
            <ul className="divide-y">
              {recentUsage.map((t) => (
                <ListRow
                  key={t.id}
                  primary={`${t.user.name} used ${fmtQty(t.quantity)} ${t.item.unit} ${t.item.name}`}
                  secondary={formatDateTime(t.createdAt)}
                />
              ))}
            </ul>
          )}
        </SectionCard>

        <SectionCard title="Recent stock transactions" href="/reports?type=stock-transactions">
          {recentStock.length === 0 ? (
            <p className="py-4 text-sm text-muted-foreground">No stock movements yet.</p>
          ) : (
            <ul className="divide-y">
              {recentStock.map((t) => (
                <ListRow
                  key={t.id}
                  primary={t.item.name}
                  secondary={`${formatDateTime(t.createdAt)}${t.note ? ` · ${t.note}` : ""}`}
                  right={
                    <div className="flex items-center gap-3">
                      <span className={`tabular-nums font-medium ${t.type === "STOCK_IN" ? "text-emerald-700" : "text-red-700"}`}>
                        {t.type === "STOCK_IN" ? "+" : "−"}
                        {fmtQty(t.quantity)}
                      </span>
                      <TransactionBadge type={t.type} />
                    </div>
                  }
                />
              ))}
            </ul>
          )}
        </SectionCard>

        <SectionCard title="Recently assigned assets" href="/reports?type=asset-allocation">
          {recentAssignments.length === 0 ? (
            <p className="py-4 text-sm text-muted-foreground">No assets assigned yet.</p>
          ) : (
            <ul className="divide-y">
              {recentAssignments.map((a) => (
                <ListRow
                  key={a.id}
                  primary={
                    <Link href={`/assets/${a.assetId}`} className="hover:underline">
                      {a.asset.name} <span className="font-mono text-xs text-muted-foreground">{a.asset.assetTag}</span>
                    </Link>
                  }
                  secondary={`${a.user.name} · ${formatDateOnly(a.assignedAt)}`}
                  right={a.returnedAt ? <span className="text-xs text-muted-foreground">Returned</span> : <span className="text-xs font-medium text-sky-700">With employee</span>}
                />
              ))}
            </ul>
          )}
        </SectionCard>
      </div>
    </>
  );
}

// ─────────────────────────── Employee ───────────────────────────

function greeting() {
  const hour = Number(new Intl.DateTimeFormat("en-GB", { hour: "numeric", hour12: false, timeZone: process.env.NEXT_PUBLIC_APP_TIMEZONE || "Asia/Kolkata" }).format(new Date()));
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

async function EmployeeDashboard({ user }) {
  const today = todayISO();
  const [usage, requests, assetCount, upcoming] = await Promise.all([
    prisma.inventoryTransaction.findMany({ where: { userId: user.id, type: "USAGE" }, include: { item: true }, orderBy: { createdAt: "desc" }, take: 5 }),
    prisma.boardroomBooking.findMany({ where: { userId: user.id, type: "MEETING" }, orderBy: { createdAt: "desc" }, take: 5 }),
    prisma.assetAssignment.count({ where: { userId: user.id, returnedAt: null } }),
    prisma.boardroomBooking.count({ where: { userId: user.id, status: "APPROVED", date: { gte: new Date(`${today}T00:00:00Z`) } } }),
  ]);

  const quick = [
    { href: "/inventory", title: "Inventory", text: "Record items you used", icon: Package, tone: "bg-emerald-50 text-emerald-700" },
    { href: "/my-assets", title: "My Assets", text: assetCount === 1 ? "1 asset assigned to you" : `${assetCount} assets assigned to you`, icon: Laptop, tone: "bg-sky-50 text-sky-700" },
    { href: "/boardroom/book", title: "Boardroom Booking", text: upcoming ? `${upcoming} upcoming confirmed booking(s)` : "Request a meeting slot", icon: CalendarPlus, tone: "bg-amber-50 text-amber-700" },
  ];

  return (
    <>
      <PageHeader title={`${greeting()}, ${user.name.split(" ")[0]}`} description="What would you like to do today?" />
      <div className="mb-6 grid gap-3 sm:grid-cols-3">
        {quick.map(({ href, title, text, icon: Icon, tone }) => (
          <Link key={href} href={href} className="group flex items-center gap-4 rounded-xl border bg-card p-5 transition-colors hover:border-zinc-300 hover:bg-zinc-50/50">
            <span className={`flex size-11 shrink-0 items-center justify-center rounded-lg ${tone}`}>
              <Icon className="size-5" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-semibold">{title}</span>
              <span className="block text-sm text-muted-foreground">{text}</span>
            </span>
            <ArrowRight className="size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
          </Link>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <SectionCard title="My recent inventory usage" href="/inventory?tab=history">
          {usage.length === 0 ? (
            <EmptyState icon={PackageX} title="Nothing recorded yet" description="Use the Inventory page to record items you take." className="py-6" />
          ) : (
            <ul className="divide-y">
              {usage.map((t) => (
                <ListRow key={t.id} primary={t.item.name} secondary={formatDateTime(t.createdAt)} right={<span className="tabular-nums">{fmtQty(t.quantity)} {t.item.unit}</span>} />
              ))}
            </ul>
          )}
        </SectionCard>
        <SectionCard title="My recent boardroom requests" href="/my-requests">
          {requests.length === 0 ? (
            <EmptyState icon={ClipboardList} title="No requests yet" description="Book the boardroom when you need a meeting room." className="py-6" />
          ) : (
            <ul className="divide-y">
              {requests.map((r) => (
                <ListRow
                  key={r.id}
                  primary={r.title}
                  secondary={`${formatDateOnly(r.date)}, ${timeRangeLabel(r.startMinute, r.endMinute)}`}
                  right={<BookingStatusBadge status={r.status} />}
                />
              ))}
            </ul>
          )}
        </SectionCard>
      </div>
    </>
  );
}
