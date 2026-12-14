import "server-only";
import { prisma } from "./prisma";
import { dbDateToISO } from "./dates";

export const assetInclude = {
  category: true,
  assignments: { where: { returnedAt: null }, include: { user: { select: { id: true, name: true } } }, take: 1 },
};

export async function getAssetCategories() {
  const cats = await prisma.assetCategory.findMany({ orderBy: { sortOrder: "asc" } });
  return cats.map((c) => ({ id: c.id, name: c.name, group: c.group, assignable: c.assignable }));
}

export async function getActiveEmployees() {
  return prisma.user.findMany({
    where: { isActive: true, role: "EMPLOYEE" },
    select: { id: true, name: true, department: true },
    orderBy: { name: "asc" },
  });
}

export function serializeAsset(a) {
  const current = a.assignments?.[0];
  return {
    id: a.id,
    name: a.name,
    assetTag: a.assetTag,
    categoryId: a.categoryId,
    categoryName: a.category?.name,
    group: a.category?.group,
    assignable: a.category?.assignable ?? true,
    brandModel: a.brandModel,
    serialNumber: a.serialNumber,
    purchaseDate: a.purchaseDate ? dbDateToISO(a.purchaseDate) : "",
    location: a.location,
    condition: a.condition,
    status: a.status,
    remarks: a.remarks,
    isActive: a.isActive,
    currentAssignment: current
      ? {
          id: current.id,
          userId: current.user.id,
          userName: current.user.name,
          assignedAt: dbDateToISO(current.assignedAt),
          expectedReturnDate: current.expectedReturnDate ? dbDateToISO(current.expectedReturnDate) : null,
        }
      : null,
  };
}
