import { describe, expect, it, vi } from "vitest";
import type { PrismaClient } from "@generated/prisma/client";

vi.mock("@lib/prisma/prismaClient", () => ({ default: {} }));

import { deleteRecurringReport } from "./prismaFunctions";

const makePrisma = (report: { userId: string } | null) => {
  const mocks = {
    recurringReport: { findFirst: vi.fn().mockResolvedValue(report), deleteMany: vi.fn() },
    recurringTransaction: { deleteMany: vi.fn() },
    $transaction: vi.fn().mockResolvedValue([]),
  };
  return { mocks, prisma: mocks as unknown as PrismaClient };
};

describe("deleteRecurringReport", () => {
  it("deletes the report and its transactions, scoped to the owner", async () => {
    const { mocks, prisma } = makePrisma({ userId: "user-1" });

    expect(await deleteRecurringReport(prisma, "report-1", "me@example.com")).toEqual({ success: true });
    expect(mocks.$transaction).toHaveBeenCalledOnce();
    expect(mocks.recurringTransaction.deleteMany).toHaveBeenCalledWith({
      where: { userId: "user-1", OR: [{ inflowReportId: "report-1" }, { outflowReportId: "report-1" }] },
    });
    expect(mocks.recurringReport.deleteMany).toHaveBeenCalledWith({ where: { id: "report-1", userId: "user-1" } });
  });

  it("returns 404 and deletes nothing when the user doesn't own the report", async () => {
    const { mocks, prisma } = makePrisma(null);

    expect(await deleteRecurringReport(prisma, "report-1", "me@example.com")).toMatchObject({
      success: false,
      status: 404,
    });
    expect(mocks.recurringReport.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "report-1", user: { email: "me@example.com" } } })
    );
    expect(mocks.$transaction).not.toHaveBeenCalled();
  });
});
