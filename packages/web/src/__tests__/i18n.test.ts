import { afterEach, describe, expect, it } from 'vitest';
import { formatRelativeTime } from '../format';
import { summarizeOpeningHours } from '../hours';
import { detectLang, setLang, t } from '../i18n';

afterEach(() => setLang('pl'));

describe('i18n', () => {
  it('declines Polish counted nouns', () => {
    expect([1, 2, 5, 12, 22].map((n) => t().points(n))).toEqual([
      '1 punkt',
      '2 punkty',
      '5 punktów',
      '12 punktów',
      '22 punkty',
    ]);
    expect(t().activeFilters(2)).toBe('2 aktywne filtry');
    expect(t().activeCount(1)).toBe('1 aktywny');
    expect(t().daysAgo(1)).toBe('1 dzień temu');
    expect(t().daysAgo(7)).toBe('7 dni temu');
  });

  it('switches formatted output to English', () => {
    setLang('en');
    const now = Date.UTC(2026, 11, 27, 12);
    expect(t().points(1)).toBe('1 point');
    expect(t().points(158633)).toBe('158,633 points');
    expect(formatRelativeTime(new Date(now - 7 * 86_400_000).toISOString(), now)).toBe('7 days ago');
    expect(summarizeOpeningHours('PN-SB 07-22', false, new Date(2026, 11, 27, 12))).toMatchObject({
      todaySummary: 'Today: closed',
      lines: expect.arrayContaining(['Sun: closed', 'Mon: 07:00–22:00']),
    });
  });

  it('prefers the stored choice, then the browser languages', () => {
    expect(detectLang('en', ['pl-PL'])).toBe('en');
    expect(detectLang(null, ['pl-PL', 'en'])).toBe('pl');
    expect(detectLang(null, ['de-DE', 'en-US'])).toBe('en');
    expect(detectLang(null, ['de-DE'])).toBe('en');
    expect(detectLang('xx', [])).toBe('pl');
  });
});
