import { describe, it, expect } from 'vitest';
import { ReportStatus, ReportType } from '@generated/prisma/browser';
import { getAnnualBlockReason, getMergeBlockReason } from './reportGuards';

const approved = (id: string) => ({ id, status: ReportStatus.APPROVED, reportType: ReportType.MONTHLY });

describe('getMergeBlockReason', () => {
  it('allows two owned, approved monthly reports', () => {
    expect(getMergeBlockReason('a', 'b', [approved('a'), approved('b')])).toBeNull();
  });

  it('rejects merging a report with itself', () => {
    expect(getMergeBlockReason('a', 'a', [approved('a')])?.status).toBe(400);
  });

  it('returns 404 when either report is not owned by the caller', () => {
    expect(getMergeBlockReason('a', 'b', [approved('a')])).toEqual({ error: 'Report not found', status: 404 });
    expect(getMergeBlockReason('a', 'b', [])?.status).toBe(404);
  });

  it('blocks draft or pending monthly reports', () => {
    const draft = { ...approved('b'), status: ReportStatus.DRAFT };
    const pending = { ...approved('b'), status: ReportStatus.PENDING_APPROVAL };
    expect(getMergeBlockReason('a', 'b', [approved('a'), draft])?.status).toBe(400);
    expect(getMergeBlockReason('a', 'b', [approved('a'), pending])?.status).toBe(400);
  });

  it('blocks annual reports', () => {
    const annual = { ...approved('b'), reportType: ReportType.ANNUAL };
    expect(getMergeBlockReason('a', 'b', [approved('a'), annual])?.status).toBe(400);
  });
});

describe('getAnnualBlockReason', () => {
  it('allows when every requested id was found', () => {
    expect(getAnnualBlockReason(['a', 'b'], ['b', 'a'])).toBeNull();
  });

  it('ignores duplicate requested ids', () => {
    expect(getAnnualBlockReason(['a', 'a'], ['a'])).toBeNull();
  });

  it('returns 404 when an id is missing (not owned or not monthly)', () => {
    expect(getAnnualBlockReason(['a', 'b'], ['a'])).toEqual({ error: 'Report not found', status: 404 });
  });

  it('rejects an empty selection', () => {
    expect(getAnnualBlockReason([], [])?.status).toBe(400);
  });
});
