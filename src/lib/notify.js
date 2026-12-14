import "server-only";

/** Create in-app notifications for one or more users. `db` can be prisma or a transaction client. */
export async function notify(db, userIds, { title, message, type = "INFO", link = null }) {
  const ids = [...new Set([].concat(userIds).filter(Boolean))];
  if (!ids.length) return;
  await db.notification.createMany({
    data: ids.map((userId) => ({ userId, title, message, type, link })),
  });
}

export async function notifyAdmins(db, payload, { exceptUserId } = {}) {
  const admins = await db.user.findMany({
    where: { role: "SUPER_ADMIN", isActive: true, ...(exceptUserId ? { id: { not: exceptUserId } } : {}) },
    select: { id: true },
  });
  await notify(db, admins.map((a) => a.id), payload);
}

export async function logActivity(db, { userId, action, entityType, entityId = null, description }) {
  await db.activityLog.create({
    data: { userId, action, entityType, entityId, description: description.slice(0, 500) },
  });
}
