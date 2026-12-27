export interface OpeningHoursSummary {
  todaySummary: string;
  status: 'open' | 'closed' | 'unknown';
  lines: string[];
  notices: string[];
  fallbackRaw?: string;
}

const DAY_NAMES = ['Nd', 'Pon', 'Wt', 'Śr', 'Czw', 'Pt', 'Sob'] as const;
const DISPLAY_ORDER = [1, 2, 3, 4, 5, 6, 0] as const;

const DAY_TOKEN_TO_IDX: Record<string, number> = {
  nd: 0,
  niedz: 0,
  nie: 0,
  pon: 1,
  pn: 1,
  wt: 2,
  sr: 3,
  śr: 3,
  czw: 4,
  cz: 4,
  pt: 5,
  sob: 6,
  so: 6,
  sb: 6,
};

interface DayEntry {
  display: string;
  intervals: Array<[number, number]>;
  closed: boolean;
  is24h: boolean;
  empty: boolean;
}

function isoDateLocal(now: Date): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function parseMinutes(hourRaw: string, minRaw = '00'): number | null {
  const h = Number(hourRaw);
  const m = Number(minRaw);
  if (!Number.isInteger(h) || !Number.isInteger(m)) return null;
  if (h < 0 || h > 24 || m < 0 || m > 59 || (h === 24 && m > 0)) return null;
  return h * 60 + m;
}

function extractRanges(text: string): DayEntry {
  const trimmed = text.trim();
  if (!trimmed || /^[-–—\s]+$/.test(trimmed)) {
    return { display: 'brak danych', intervals: [], closed: false, is24h: false, empty: true };
  }
  const lower = trimmed.toLowerCase();
  if (/nieczynn|zamkni/i.test(lower)) {
    return { display: 'nieczynne', intervals: [], closed: true, is24h: false, empty: false };
  }
  if (/\b24h\b|24\/7|00:00\s*[-–]\s*24:00|00:00\s*[-–]\s*23:59/.test(lower)) {
    return { display: '00:00–24:00', intervals: [[0, 1440]], closed: false, is24h: true, empty: false };
  }

  const intervals: Array<[number, number]> = [];
  const parts: string[] = [];
  const re = /(\d{1,2})(?::(\d{2}))?\s*[-–]\s*(\d{1,2})(?::(\d{2}))?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(trimmed)) !== null) {
    const startMin = parseMinutes(m[1]!, m[2] ?? '00');
    const rawEndMin = parseMinutes(m[3]!, m[4] ?? '00');
    if (startMin === null || rawEndMin === null) continue;
    const startLabel = `${m[1]!.padStart(2, '0')}:${(m[2] ?? '00').padStart(2, '0')}`;
    const endLabel = `${m[3]!.padStart(2, '0')}:${(m[4] ?? '00').padStart(2, '0')}`;
    const endMin = rawEndMin === 0 && startMin > 0 ? 1440 : rawEndMin;

    if (endMin > startMin) {
      intervals.push([startMin, endMin]);
    } else if (endMin < startMin) {
      intervals.push([startMin, 1440], [0, endMin]);
    } else {
      intervals.push([0, 1440]);
    }
    parts.push(`${startLabel}–${endLabel}`);
  }

  if (parts.length === 0) {
    return { display: trimmed, intervals: [], closed: false, is24h: false, empty: false };
  }
  return { display: parts.join(', '), intervals, closed: false, is24h: false, empty: false };
}

function expandDayRange(startIdx: number, endIdx: number): number[] {
  const out: number[] = [];
  let cur = startIdx;
  for (let guard = 0; guard < 7; guard++) {
    out.push(cur);
    if (cur === endIdx) break;
    cur = (cur + 1) % 7;
  }
  return out;
}

function stripAndCollectNotices(raw: string, todayIso: string): { cleaned: string; notices: string[] } {
  const notices: string[] = [];
  const noticeRe = /W dniu\s+(\d{4}-\d{2}-\d{2})\s+[^;]+;?/gi;
  const cleaned = raw.replace(noticeRe, (full, dateStr: string) => {
    if (dateStr >= todayIso) {
      notices.push(full.replace(/;+$/, '').trim());
    }
    return ' ';
  });
  return { cleaned: cleaned.replace(/\s+/g, ' ').trim(), notices };
}

function parseDayMap(cleaned: string): Map<number, DayEntry> {
  const map = new Map<number, DayEntry>();

  if (/dni robocze:|soboty:|niedziele i święta:/i.test(cleaned)) {
    const workMatch = /dni robocze:\s*([^;]+)/i.exec(cleaned);
    if (workMatch) {
      const workBody = workMatch[1]!;
      const segRe = /(Pon|Wt|Śr|Sr|Czw|Pt)\.?:\s*(.*?)(?=(?:\s+(?:Pon|Wt|Śr|Sr|Czw|Pt)\.?:\s*)|$)/gi;
      let sm: RegExpExecArray | null;
      while ((sm = segRe.exec(workBody)) !== null) {
        const idx = DAY_TOKEN_TO_IDX[sm[1]!.toLowerCase()];
        if (idx !== undefined) {
          const parsed = extractRanges(sm[2]!);
          if (!parsed.empty) map.set(idx, parsed);
        }
      }
    }
    const satMatch = /soboty:\s*([^;]+)/i.exec(cleaned);
    if (satMatch) {
      const parsed = extractRanges(satMatch[1]!);
      if (!parsed.empty) map.set(6, parsed);
    }
    const sunMatch = /niedziele(?:\s+i\s+święta)?:\s*([^;]+)/i.exec(cleaned);
    if (sunMatch) {
      const parsed = extractRanges(sunMatch[1]!);
      if (!parsed.empty) map.set(0, parsed);
    }
    return map;
  }

  const dayTok = '(Pon|Pn|Wt|Śr|Sr|Czw|Cz|Pt|Sob|So|Sb|Nd|Niedz)';
  const tokenRe = new RegExp(
    `${dayTok}\\s*(?:[-–]\\s*${dayTok})?\\s*(?::\\s*|\\s+)(nieczynn\\w*|zamkni\\w*|24h|24\\/7|\\d{1,2}(?::\\d{2})?\\s*[-–]\\s*\\d{1,2}(?::\\d{2})?(?:\\s*,\\s*\\d{1,2}(?::\\d{2})?\\s*[-–]\\s*\\d{1,2}(?::\\d{2})?)*|-+)`,
    'gi',
  );
  let match: RegExpExecArray | null;
  while ((match = tokenRe.exec(cleaned)) !== null) {
    const startIdx = DAY_TOKEN_TO_IDX[match[1]!.toLowerCase()];
    const endIdx = match[2] ? DAY_TOKEN_TO_IDX[match[2].toLowerCase()] : startIdx;
    if (startIdx === undefined || endIdx === undefined) continue;
    const parsed = extractRanges(match[3]!);
    if (parsed.empty) continue;
    for (const dayIdx of expandDayRange(startIdx, endIdx)) {
      map.set(dayIdx, parsed);
    }
  }
  return map;
}

function statusForEntry(entry: DayEntry | undefined, nowMinutes: number): 'open' | 'closed' | 'unknown' {
  if (!entry || entry.empty) return 'unknown';
  if (entry.closed) return 'closed';
  if (entry.is24h) return 'open';
  if (entry.intervals.length === 0) return 'unknown';
  for (const [start, end] of entry.intervals) {
    if (nowMinutes >= start && nowMinutes < end) return 'open';
  }
  return 'closed';
}

export function summarizeOpeningHours(
  raw: string | undefined,
  is247: boolean,
  now: Date = new Date(),
): OpeningHoursSummary | null {
  const trimmed = raw?.trim() ?? '';
  if (!trimmed) {
    return is247 ? { todaySummary: 'Czynne 24/7', status: 'open', lines: [], notices: [] } : null;
  }
  if (/^24\s*\/\s*7$/i.test(trimmed)) {
    return { todaySummary: 'Czynne 24/7', status: 'open', lines: [], notices: [] };
  }

  const todayIso = isoDateLocal(now);
  const { cleaned, notices } = stripAndCollectNotices(trimmed, todayIso);
  const dayMap = parseDayMap(cleaned);

  if (dayMap.size === 0) {
    if (/^[-–—\s]+$/.test(cleaned)) return null;
    if (is247 && !/nieczynn|zamkni|\d{1,2}[:\-–]\d{1,2}/i.test(cleaned)) {
      return { todaySummary: 'Czynne 24/7', status: 'open', lines: [], notices };
    }
    return {
      todaySummary: cleaned.length > 52 ? `${cleaned.slice(0, 50).trim()}…` : cleaned,
      status: 'unknown',
      lines: [],
      notices,
      fallbackRaw: cleaned,
    };
  }

  const all24h = DISPLAY_ORDER.every((idx) => dayMap.get(idx)?.is24h === true);
  if (all24h) {
    return { todaySummary: 'Czynne 24/7', status: 'open', lines: [], notices };
  }

  const hasAllWeekdays = [1, 2, 3, 4, 5].every((idx) => dayMap.has(idx));
  if (hasAllWeekdays) {
    const closedPlaceholder: DayEntry = {
      display: 'nieczynne',
      intervals: [],
      closed: true,
      is24h: false,
      empty: false,
    };
    if (!dayMap.has(6)) dayMap.set(6, closedPlaceholder);
    if (!dayMap.has(0)) dayMap.set(0, closedPlaceholder);
  }

  const todayIdx = now.getDay();
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const todayEntry = dayMap.get(todayIdx);
  const todayNotice = notices.find((n) => n.includes(todayIso));

  let status = statusForEntry(todayEntry, nowMinutes);
  let todaySummary = todayEntry ? `Dziś: ${todayEntry.display}` : 'Dziś: brak danych';

  if (todayNotice && /nieczynn|zamkni/i.test(todayNotice)) {
    status = 'closed';
    todaySummary = 'Dziś: nieczynne (święto)';
  }

  const lines = DISPLAY_ORDER.filter((idx) => dayMap.has(idx)).map(
    (idx) => `${DAY_NAMES[idx]}: ${dayMap.get(idx)!.display}`,
  );

  return { todaySummary, status, lines, notices };
}
