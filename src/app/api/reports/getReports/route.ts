import { RecurringReportDataDTO, ReportDataDTO } from "utils/types";
import { getReports } from "@lib/prisma/prismaFunctions";
import prisma from "@lib/prisma/prismaClient";
import { NextRequest } from "next/server";
import { getAuthorizedSessionUser } from "@lib/auth/getAuthorizedSessionUser";

const cleanReportData = (reportData: any[], recurring: boolean): ReportDataDTO[] | RecurringReportDataDTO[] => {
  return reportData
    .map((report) => {
      if (recurring) {
        const { userId, ...cleanReport } = report;
        return cleanReport;
      }

      const { userId, updatedAt, ...cleanReport } = report;
      return cleanReport;
    })
    .sort(
      (a, b) =>
        new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
    );
};

export async function GET(request: NextRequest) {
  const user = await getAuthorizedSessionUser();
  if (!user) {
    return Response.json({ success: false, error: "Unauthorized" }, { status: 401 });
  }

  const recurring = request.nextUrl.searchParams.get("recurring") === "true" ? true : false;
  const response = await getReports(prisma, user.email, recurring);
  if (!response.success) {
    return Response.json(
      { success: false, error: "Failed to load reports" },
      { status: 500 }
    );
  }

  const reportData: ReportDataDTO[] | RecurringReportDataDTO[] =
    response.data.length > 0 ? cleanReportData(response.data, recurring) : [];

  return Response.json({ success: true, reportData });
}
