import type { Registration, RRSession } from '../types';
import { formatDateSlash, formatTimestampZh, formatWeekdayShortZh } from '../types';

function escapeCsvCell(value: string | number): string {
  const str = String(value ?? '');
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function downloadCsvFile(filename: string, headers: string[], rows: (string | number)[][]) {
  const bom = '\uFEFF';
  const lines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((row) => row.map(escapeCsvCell).join(',')),
  ];
  const blob = new Blob([bom + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function getTodayStamp(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}`;
}

export function exportDetailedRosterCsv(
  registrations: Registration[],
  sessionsMap: Map<string, RRSession>
) {
  const headers = ['日期', '星期', '時段', '教練姓名', '備註', '聯絡 Email', '報名時間'];

  const sorted = [...registrations].sort((a, b) => {
    if (a.sessionDate !== b.sessionDate) return a.sessionDate.localeCompare(b.sessionDate);
    return a.coachName.localeCompare(b.coachName, 'zh-Hant');
  });

  const rows = sorted.map((reg) => {
    const sess = sessionsMap.get(reg.sessionId);
    return [
      formatDateSlash(reg.sessionDate),
      `(${formatWeekdayShortZh(reg.sessionDate)})`,
      sess ? `${sess.startTime}-${sess.endTime}` : '-',
      reg.coachName,
      reg.notes || '',
      reg.coachEmail || '',
      formatTimestampZh(reg.createdAt),
    ];
  });

  downloadCsvFile(`年度RR更新報名名單_${getTodayStamp()}.csv`, headers, rows);
}

export function exportSessionSummaryCsv(
  sessions: RRSession[],
  registrations: Registration[]
) {
  const headers = ['日期', '時段', '名額上限', '已報名', '剩餘名額', '報名教練名單'];

  const sortedSessions = [...sessions].sort((a, b) =>
    `${a.sessionDate}_${a.startTime}`.localeCompare(`${b.sessionDate}_${b.startTime}`)
  );

  const rows = sortedSessions.map((sess) => {
    const names = registrations
      .filter((r) => r.sessionId === sess.id)
      .map((r) => r.coachName)
      .join('、');
    const remaining = Math.max(0, sess.capacity - sess.bookedCount);

    return [
      `${formatDateSlash(sess.sessionDate)}(${formatWeekdayShortZh(sess.sessionDate)})`,
      `${sess.startTime}-${sess.endTime}`,
      sess.capacity,
      sess.bookedCount,
      remaining,
      names || '-',
    ];
  });

  downloadCsvFile(`年度RR更新各場次總表_${getTodayStamp()}.csv`, headers, rows);
}

export function buildClipboardSummaryText(
  sessions: RRSession[],
  registrations: Registration[],
  includeNames = true
): string {
  const sortedSessions = [...sessions].sort((a, b) =>
    `${a.sessionDate}_${a.startTime}`.localeCompare(`${b.sessionDate}_${b.startTime}`)
  );

  const lines: string[] = ['年度RR更新'];

  for (const sess of sortedSessions) {
    const remaining = Math.max(0, sess.capacity - sess.bookedCount);
    const statusStr =
      sess.status === 'closed'
        ? '已截止'
        : remaining === 0
          ? '已額滿'
          : `剩${remaining}`;
    lines.push(
      `${formatDateSlash(sess.sessionDate)}(${formatWeekdayShortZh(sess.sessionDate)}) ${sess.startTime}-${sess.endTime} ${statusStr}`
    );

    if (includeNames) {
      const names = registrations
        .filter((r) => r.sessionId === sess.id)
        .map((r) => r.coachName);
      if (names.length > 0) {
        lines.push(`  報名：${names.join('、')}`);
      }
    }
  }

  return lines.join('\n');
}
