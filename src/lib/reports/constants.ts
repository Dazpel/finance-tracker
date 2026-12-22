import { ReportStatus } from '@generated/prisma/browser';

// Not locked yet: the report follows the live synced transactions.
export const OPEN_REPORT_STATUSES: ReportStatus[] = [ReportStatus.DRAFT, ReportStatus.PENDING_APPROVAL];

// Machine-readable reasons in a 409 body. The mobile app and the web pages branch on these.
export const TOTALS_CHANGED = 'TOTALS_CHANGED';
export const REPORT_APPROVED = 'REPORT_APPROVED';
export const REPORT_CHANGED = 'REPORT_CHANGED';
