import { requireMobileUser } from '@lib/auth/requireMobileUser';
import { checkThresholdsAndNotify } from '@lib/notifications/thresholdCheck';
import { REPORT_APPROVED } from '@lib/reports/constants';
import { upsertCurrentMonthDraftReport } from '@lib/reports/draftReport';
import { loadReviewQueue } from '@lib/reports/review/loadReviewQueue';
import { saveReview } from '@lib/reports/review/saveReview';
import type { ReviewFailure } from '@lib/reports/review/types';
import { isUuid } from '@lib/validation/uuidSchemas';
import { BodySchema } from './_utils/schemas';
import { serializeGroup } from './_utils/serializeGroup';

const LOG_PREFIX = '[/api/mobile/reports/[id]/review]';

type RouteContext = { params: Promise<{ id: string }> };

const invalidIdResponse = () => Response.json({ success: false, error: 'Invalid id' }, { status: 400 });

const failureResponse = ({ reason }: ReviewFailure) =>
  reason === 'APPROVED'
    ? Response.json(
        { success: false, error: 'The report for this month is already approved', code: REPORT_APPROVED },
        { status: 409 }
      )
    : Response.json({ success: false, error: 'Not found' }, { status: 404 });

const unexpectedErrorResponse = (error: unknown) => {
  console.error(LOG_PREFIX, error);
  return Response.json({ success: false, error: 'Internal server error' }, { status: 500 });
};

// The answer is already saved, so a failure here is logged and not reported to the user.
const refreshAfterChange = async (userId: string) => {
  try {
    const now = new Date();
    await upsertCurrentMonthDraftReport(userId, now);
    await checkThresholdsAndNotify(userId, now);
  } catch (error) {
    console.error(`${LOG_PREFIX} post-save refresh failed:`, error);
  }
};

export async function GET(request: Request, { params }: RouteContext) {
  const auth = await requireMobileUser(request);
  if (!auth.ok) return auth.response;

  const { id: reportId } = await params;
  if (!isUuid(reportId)) return invalidIdResponse();

  try {
    const queue = await loadReviewQueue(auth.user.id, reportId);
    if (!queue.ok) return failureResponse(queue);

    const { monthKey, unreviewedCount, groups } = queue;
    return Response.json({
      success: true,
      response: { reportId, monthKey, unreviewedCount, groups: groups.map(serializeGroup) },
    });
  } catch (error) {
    return unexpectedErrorResponse(error);
  }
}

export async function POST(request: Request, { params }: RouteContext) {
  const auth = await requireMobileUser(request);
  if (!auth.ok) return auth.response;

  const { id: reportId } = await params;
  if (!isUuid(reportId)) return invalidIdResponse();

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ success: false, error: 'Invalid JSON' }, { status: 400 });
  }

  const parsed = BodySchema.safeParse(body);
  if (!parsed.success) {
    return Response.json({ success: false, error: parsed.error.flatten() }, { status: 400 });
  }

  try {
    const { ids, shownCategory, category } = parsed.data;
    const result = await saveReview({ userId: auth.user.id, reportId, ids, shownCategory, category });
    if (!result.ok) return failureResponse(result);

    const { updated, skipped } = result;
    // A plain confirmation changes no totals.
    if (category !== shownCategory && updated > 0) await refreshAfterChange(auth.user.id);

    return Response.json({ success: true, response: { updated, skipped } });
  } catch (error) {
    return unexpectedErrorResponse(error);
  }
}
