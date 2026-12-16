import { UserPlus, Users } from "lucide-react";
import { requireAdmin } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { param } from "@/lib/utils";
import { formatDate, formatDateTime } from "@/lib/dates";
import { PageHeader } from "@/components/common/page-header";
import { TabLinks } from "@/components/common/tab-links";
import { FilterBar } from "@/components/common/filter-bar";
import { EmptyState } from "@/components/common/empty-state";
import { ActiveBadge } from "@/components/common/status-badges";
import { EmployeeFormDialog, EmployeeRowActions } from "@/components/employees/employee-dialogs";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export const metadata = { title: "Employees" };

export default async function EmployeesPage({ searchParams }) {
  await requireAdmin();
  const sp = await searchParams;
  const tab = param(sp, "tab") === "inactive" ? "inactive" : "active";
  const q = param(sp, "q").trim();

  const where = {
    role: "EMPLOYEE",
    isActive: tab === "active",
    ...(q ? { OR: [{ name: { contains: q, mode: "insensitive" } }, { email: { contains: q, mode: "insensitive" } }, { department: { contains: q, mode: "insensitive" } }] } : {}),
  };
  const [employees, activeCount, inactiveCount] = await Promise.all([
    prisma.user.findMany({
      where,
      orderBy: { name: "asc" },
      include: { _count: { select: { assetAssignments: { where: { returnedAt: null } } } } },
    }),
    prisma.user.count({ where: { role: "EMPLOYEE", isActive: true } }),
    prisma.user.count({ where: { role: "EMPLOYEE", isActive: false } }),
  ]);

  return (
    <>
      <PageHeader
        title="Employees"
        description="Create logins, reset passwords and deactivate leavers."
        actions={
          <EmployeeFormDialog
            trigger={
              <Button>
                <UserPlus /> Add Employee
              </Button>
            }
          />
        }
      />
      <TabLinks
        active={tab}
        tabs={[
          { value: "active", label: "Active", href: "/employees", count: activeCount },
          { value: "inactive", label: "Deactivated", href: "/employees?tab=inactive", count: inactiveCount },
        ]}
      />
      <Card>
        <div className="border-b p-3">
          <FilterBar placeholder="Search name, email, department…" />
        </div>
        {employees.length === 0 ? (
          <EmptyState icon={Users} title={q ? "No employees match your search" : tab === "active" ? "No employees yet" : "No deactivated employees"} description={tab === "active" && !q ? "Add employees so they can sign in." : undefined} />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead className="hidden md:table-cell">Department</TableHead>
                <TableHead className="hidden sm:table-cell">Assets held</TableHead>
                <TableHead className="hidden lg:table-cell">Last sign-in</TableHead>
                <TableHead className="hidden lg:table-cell">Added</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {employees.map((e) => (
                <TableRow key={e.id}>
                  <TableCell>
                    <p className="font-medium">{e.name}</p>
                    <p className="text-xs text-muted-foreground">{e.email}</p>
                  </TableCell>
                  <TableCell className="hidden text-muted-foreground md:table-cell">{e.department || "—"}</TableCell>
                  <TableCell className="hidden tabular-nums sm:table-cell">{e._count.assetAssignments}</TableCell>
                  <TableCell className="hidden whitespace-nowrap text-muted-foreground lg:table-cell">{e.lastLoginAt ? formatDateTime(e.lastLoginAt) : "Never"}</TableCell>
                  <TableCell className="hidden whitespace-nowrap text-muted-foreground lg:table-cell">{formatDate(e.createdAt)}</TableCell>
                  <TableCell>
                    <ActiveBadge active={e.isActive} inactiveLabel="Deactivated" />
                  </TableCell>
                  <TableCell className="text-right">
                    <EmployeeRowActions employee={{ id: e.id, name: e.name, email: e.email, department: e.department, phone: e.phone, isActive: e.isActive }} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>
    </>
  );
}
