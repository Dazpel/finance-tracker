import { describe, expect, it } from 'vitest';
import { findReportsByIds, getNextSelectedIds } from './selection';

const PAGE_1 = ['a', 'b', 'c', 'd'];
const PAGE_2 = ['e', 'f'];
const reports = [...PAGE_1, ...PAGE_2].map((id) => ({ id }));

describe('getNextSelectedIds', () => {
  it('resolves rows picked on page 2 to the page 2 reports', () => {
    const ids = getNextSelectedIds(new Set(['e', 'f']), [], PAGE_2);
    expect(findReportsByIds(ids, reports)).toEqual([{ id: 'e' }, { id: 'f' }]);
  });

  it('keeps a pick from another page', () => {
    expect(getNextSelectedIds(new Set(['b', 'e']), ['b'], PAGE_2)).toEqual(['b', 'e']);
  });

  it('keeps the picking order whatever order the set has', () => {
    expect(getNextSelectedIds(new Set(['a', 'e']), ['e'], PAGE_1)).toEqual(['e', 'a']);
  });

  it('removes a deselected row', () => {
    expect(getNextSelectedIds(new Set(['b']), ['a', 'b'], PAGE_1)).toEqual(['b']);
  });

  it('clears on an empty set', () => {
    expect(getNextSelectedIds(new Set(), ['a', 'e'], PAGE_1)).toEqual([]);
  });

  it('select-all adds only the visible page, without duplicates', () => {
    expect(getNextSelectedIds('all', ['a', 'e'], PAGE_2)).toEqual(['a', 'e', 'f']);
  });
});

describe('findReportsByIds', () => {
  it('drops ids that no longer exist', () => {
    expect(findReportsByIds(['gone', 'c'], reports)).toEqual([{ id: 'c' }]);
  });
});
