import { requireUser, isAdmin } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { AppShell } from "@/components/layout/app-shell";

export default async function AppLayout({ children }) {
  const user = await requireUser();
  const badges = {};
  if (isAdmin(user)) {
    badges["/boardroom"] = await prisma.boardroomBooking.count({ where: { status: "PENDING", type: "MEETING" } });
  }

  return (
    <AppShell user={{ name: user.name, email: user.email, role: user.role }} badges={badges}>
      {children}
    </AppShell>
  );
}
