import prisma from "@lib/prisma/prismaClient";
import { Prisma, ReportStatus } from "@generated/prisma/browser";
import { z } from "zod";
import { requireMobileUser } from "@lib/auth/requireMobileUser";
import { isCanonicalCategory } from "@lib/categories";
import { lockReport } from "@lib/reports/lockReport";
import { recomputeFrozenReportTotals } from "@lib/reports/recomputeFrozenReportTotals";
import { isUuid } from "@lib/validation/uuidSchemas";

const BodySchema = z
  .object({
    name: z.string().min(1).optional(),
    category: z
      .string()
      .refine(isCanonicalCategory, "Invalid canonical category")
      .optional(),
    amount: z.number().optional(),
    notes: z.string().nullable().optional(),
  })
  .refine(
    (b) =>
      b.name !== undefined ||
      b.category !== undefined ||
      b.amount !== undefined ||
      b.notes !== undefined,
    { message: "At least one editable field is required" }
  );

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await requireMobileUser(request);
  if (!auth.ok) return auth.response;

  const { id: idStr } = await params;
  if (!isUuid(idStr)) {
    return Response.json({ success: false, error: "Invalid id" }, { status: 400 });
  }
  const id = idStr;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ success: false, error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = BodySchema.safeParse(body);
  if (!parsed.success) {
    return Response.json(
      { success: false, error: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const row = await prisma.transaction.findUnique({
    where: { id },
    select: { userId: true, reportId: true },
  });
  if (!row) {
    return Response.json({ success: false, error: "Not found" }, { status: 404 });
  }
  if (row.userId !== auth.user.id) {
    return Response.json({ success: false, error: "Forbidden" }, { status: 403 });
  }

  const data: Prisma.TransactionUpdateInput = {};
  const v = parsed.data;
  if (v.name !== undefined) data.name = v.name;
  if (v.amount !== undefined) data.amount = v.amount;
  if (v.notes !== undefined) data.notes = v.notes;
  if (v.category !== undefined) data.category = [v.category];

  // Atomic update + recompute: APPROVED Reports must never disagree with
  // their Transaction rows. If recompute fails, the row update is rolled back.
  try {
    await prisma.$transaction(async (tx) => {
      // Lock order, see lockReport. If the web editor replaced the rows meanwhile,
      // the update below finds nothing and fails.
      await lockReport(tx, {
        id: row.reportId,
        userId: auth.user.id,
        statuses: [ReportStatus.APPROVED],
      });
      await tx.transaction.update({ where: { id, userId: auth.user.id }, data });
      await recomputeFrozenReportTotals(row.reportId, tx);
    });
  } catch (err) {
    console.error("[mobile/transactions/frozen PATCH] tx failed:", err);
    return Response.json(
      { success: false, error: "Update failed" },
      { status: 500 }
    );
  }

  return Response.json({ success: true, response: { id: idStr } });
}
