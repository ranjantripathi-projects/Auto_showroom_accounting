import { PrismaClient } from "@prisma/client";

const g = globalThis as unknown as { prisma?: PrismaClient };
export const prisma = g.prisma ?? new PrismaClient({ log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"] });
if (process.env.NODE_ENV !== "production") g.prisma = prisma;

export async function getSettings() {
  const s = await prisma.showroomSettings.findUnique({ where: { id: 1 } });
  if (!s) throw new Error("ShowroomSettings not configured — run `npm run db:seed`");
  return s;
}

export async function audit(action: string, entity: string, entityId: string | null, detail?: unknown, actor = "desktop") {
  await prisma.auditLog.create({ data: { action, entity, entityId, detail: detail as object | undefined, actor } });
}
