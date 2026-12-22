import { NextResponse } from "next/server";
import { getAuthorizedSessionUser } from "@lib/auth/getAuthorizedSessionUser";
import { approveReport } from "@lib/reports/approveReport";
import { readDisplayedTotals } from "@lib/reports/readDisplayedTotals";
import { isUuid } from "@lib/validation/uuidSchemas";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id: rawId } = await params;
  if (!isUuid(rawId)) {
    return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  }
  const id = rawId;

  const user = await getAuthorizedSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthenticated" }, { status: 401 });
  }

  const displayed = await readDisplayedTotals(request);
  if (!displayed.valid) {
    return NextResponse.json({ error: "Invalid totals" }, { status: 400 });
  }

  const result = await approveReport({
    userId: user.id,
    reportId: id,
    displayedTotals: displayed.totals,
  });
  if (!result.ok) {
    return NextResponse.json(
      { error: result.message, code: result.code },
      { status: result.httpStatus }
    );
  }
  return NextResponse.json({
    success: true,
    transactionsAdded: result.transactionsAdded,
  });
}
