import type { RRSession } from '../types';

export type TimePeriod = 'afternoon' | 'evening';

/**
 * Determine whether a session is an afternoon slot (< 17:00) or evening slot (>= 17:00).
 */
export function getSessionPeriod(startTime: string): TimePeriod {
  const hour = Number.parseInt(startTime.split(':')[0] || '0', 10);
  return hour >= 17 ? 'evening' : 'afternoon';
}

export function getPeriodLabel(period: TimePeriod): string {
  return period === 'evening' ? '晚間場' : '下午場';
}

export interface SessionCardTheme {
  period: TimePeriod;
  periodLabel: string;
  cardBorder: string;
  headerBg: string;
  dateText: string;
  dateIcon: string;
  timeText: string;
  timeIcon: string;
  periodText: string;
  statusText: string;
  barColor: string;
  barWidthClass: string;
}

function getBarWidthClass(percent: number): string {
  if (percent <= 0) return 'w-0';
  if (percent < 20) return 'w-1/6';
  if (percent < 35) return 'w-1/3';
  if (percent < 55) return 'w-1/2';
  if (percent < 75) return 'w-2/3';
  if (percent < 95) return 'w-5/6';
  return 'w-full';
}

export function getSessionCardTheme(
  sess: RRSession,
  options?: { isBookedByMe?: boolean }
): SessionCardTheme {
  const period = getSessionPeriod(sess.startTime);
  const periodLabel = getPeriodLabel(period);
  const remaining = Math.max(0, sess.capacity - sess.bookedCount);
  const isClosed = sess.status === 'closed';
  const isFull = remaining === 0 || sess.status === 'full';
  const isLow = !isClosed && !isFull && remaining <= 2;
  const isBookedByMe = Boolean(options?.isBookedByMe);
  const fillPercent =
    sess.capacity > 0 ? Math.min(100, Math.round((sess.bookedCount / sess.capacity) * 100)) : 0;
  const barWidthClass = getBarWidthClass(fillPercent);

  // Remaining count & progress bar colors (semantic availability)
  const statusText = isClosed
    ? 'text-slate-500'
    : isFull
      ? 'text-rose-700'
      : isLow
        ? 'text-amber-700'
        : 'text-emerald-700';

  const barColor = isClosed
    ? 'bg-slate-300'
    : isFull
      ? 'bg-rose-500'
      : isLow
        ? 'bg-amber-500'
        : 'bg-emerald-500';

  // 1. User's own booked session: strong ocean sky highlight
  if (isBookedByMe) {
    return {
      period,
      periodLabel,
      cardBorder: 'border-sky-500 ring-2 ring-sky-500/20',
      headerBg: 'bg-sky-100/85 border-sky-200',
      dateText: 'text-slate-950',
      dateIcon: 'text-sky-700',
      timeText: 'text-sky-900',
      timeIcon: 'text-sky-700',
      periodText: 'text-sky-800',
      statusText,
      barColor: 'bg-sky-600',
      barWidthClass,
    };
  }

  // 2. Closed session: muted cool slate
  if (isClosed) {
    return {
      period,
      periodLabel,
      cardBorder: 'border-slate-200 bg-slate-50/40',
      headerBg: 'bg-slate-100/90 border-slate-200',
      dateText: 'text-slate-500',
      dateIcon: 'text-slate-400',
      timeText: 'text-slate-500',
      timeIcon: 'text-slate-400',
      periodText: 'text-slate-500',
      statusText,
      barColor,
      barWidthClass,
    };
  }

  // 3. Full session: soft rose tint so coaches immediately skip full slots
  if (isFull) {
    return {
      period,
      periodLabel,
      cardBorder: 'border-rose-200',
      headerBg: 'bg-rose-50/85 border-rose-200/80',
      dateText: 'text-rose-950',
      dateIcon: 'text-rose-600',
      timeText: 'text-rose-800',
      timeIcon: 'text-rose-600',
      periodText: 'text-rose-700',
      statusText,
      barColor,
      barWidthClass,
    };
  }

  // 4. Open evening session (>= 17:00): calm twilight indigo
  if (period === 'evening') {
    return {
      period,
      periodLabel,
      cardBorder: 'border-indigo-200/85',
      headerBg: 'bg-indigo-50/85 border-indigo-200/75',
      dateText: 'text-slate-950',
      dateIcon: 'text-indigo-700',
      timeText: 'text-indigo-900',
      timeIcon: 'text-indigo-600',
      periodText: 'text-indigo-700',
      statusText,
      barColor,
      barWidthClass,
    };
  }

  // 5. Open afternoon session (< 17:00): warm daylight amber
  return {
    period,
    periodLabel,
    cardBorder: 'border-amber-200/90',
    headerBg: 'bg-amber-50/85 border-amber-200/75',
    dateText: 'text-slate-950',
    dateIcon: 'text-amber-700',
    timeText: 'text-amber-900',
    timeIcon: 'text-amber-600',
    periodText: 'text-amber-800',
    statusText,
    barColor,
    barWidthClass,
  };
}
