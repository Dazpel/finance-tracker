import { describe, expect, it } from 'vitest';
import { redactUrl } from './redactUrl';

describe('redactUrl', () => {
  it.each([
    ['https://app.test/connect?external_auth_id=abc', 'https://app.test/connect'],
    ['https://app.test/connect/?external_auth_id=abc', 'https://app.test/connect/'],
    ['https://app.test/connect?external_auth_id=abc#top', 'https://app.test/connect'],
    ['/connect?external_auth_id=abc', '/connect'],
  ])('strips the query from %s', (url, expected) => {
    expect(redactUrl(url)).toBe(expected);
  });

  it.each([
    'https://app.test/connect',
    'https://app.test/',
    'https://app.test/insights?year=2026&month=12#chart',
    'https://app.test/connected?tab=1',
    'https://app.test/reports?next=/connect',
  ])('leaves %s unchanged', (url) => {
    expect(redactUrl(url)).toBe(url);
  });
});
