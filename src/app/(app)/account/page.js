import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { formatDate } from "@/lib/dates";
import { PageHeader } from "@/components/common/page-header";
import { PasswordForm } from "@/components/settings/forms";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export const metadata = { title: "Account" };

export default async function AccountPage() {
  const session = await requireUser();
  const user = await prisma.user.findUnique({ where: { id: session.id } });
  const rows = [
    ["Name", user.name],
    ["Email", user.email],
    ["Role", user.role === "SUPER_ADMIN" ? "Super Admin" : "Employee"],
    ["Department", user.department || "—"],
    ["Phone", user.phone || "—"],
    ["Member since", formatDate(user.createdAt)],
  ];

  return (
    <>
      <PageHeader title="Account" description="Your profile and password." />
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Profile</CardTitle>
            <CardDescription>{user.role === "SUPER_ADMIN" ? "Edit your email in Settings." : "Ask the admin to update these details."}</CardDescription>
          </CardHeader>
          <CardContent>
            <dl className="grid gap-3">
              {rows.map(([k, v]) => (
                <div key={k} className="flex justify-between gap-4 border-b pb-2 text-sm last:border-0">
                  <dt className="text-muted-foreground">{k}</dt>
                  <dd className="text-right font-medium">{v}</dd>
                </div>
              ))}
            </dl>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Change password</CardTitle>
            <CardDescription>You’ll stay signed in here; other devices are signed out.</CardDescription>
          </CardHeader>
          <CardContent>
            <PasswordForm />
          </CardContent>
        </Card>
      </div>
    </>
  );
}
