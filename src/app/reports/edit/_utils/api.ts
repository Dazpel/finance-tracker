import axios from 'axios';
import { ReportStatus } from '@generated/prisma/browser';
import { TransactionWithNotes } from 'utils/types';

// The report as this page loaded it. The server compares against it to find what
// the user really changed, and refuses the save if the report moved on.
export type LoadedReport = {
  status: ReportStatus;
  updatedAt: string;
  rows: Pick<TransactionWithNotes, 'transaction_id' | 'category' | 'amount' | 'notes'>[];
};

type UpdateReportBody = {
  transactions: TransactionWithNotes[];
  reportId: string;
  reportName: string;
  loaded: LoadedReport;
};

export type UpdateReportResult = 'saved' | 'changed' | 'failed';

const CONFLICT = 409;

// Totals are not sent: the server recomputes them from the transactions.
export const updateReport = async (body: UpdateReportBody): Promise<UpdateReportResult> => {
  try {
    const res = await axios.post('/api/prisma/reports/update', body);
    return res.data?.success ? 'saved' : 'failed';
  } catch (error) {
    return axios.isAxiosError(error) && error.response?.status === CONFLICT ? 'changed' : 'failed';
  }
};
