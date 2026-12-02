import { useEffect, useMemo, useState } from 'react';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { ArrowRight, Moon, Sun } from 'lucide-react';
import { db, signInWithGoogle } from '../firebase';
import type { RRSession } from '../types';
import {
  formatDateSlash,
  formatWeekdayShortZh,
  PRESET_ANNUAL_RR_SESSIONS,
} from '../types';
import { getSessionPeriod } from '../utils/sessionTheme';

interface PreviewSessionRow {
  id: string;
  sessionDate: string;
  startTime: string;
  endTime: string;
  capacity: number;
  bookedCount: number;
  status: 'open' | 'full' | 'closed';
}

export function AuthGate() {
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [liveSessions, setLiveSessions] = useState<RRSession[] | null>(null);
  const [liveSynced, setLiveSynced] = useState(false);

  useEffect(() => {
    const q = query(collection(db, 'rr_sessions'), where('isPublished', '==', true));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => d.data() as RRSession)
          .sort((a, b) =>
            `${a.sessionDate}_${a.startTime}`.localeCompare(`${b.sessionDate}_${b.startTime}`)
          );
        setLiveSessions(list);
        setLiveSynced(true);
      },
      () => {
        // Fallback cleanly to preset schedule if offline or temporarily unreachable
        setLiveSessions([]);
        setLiveSynced(false);
      }
    );
    return () => unsub();
  }, []);

  const displayRows: PreviewSessionRow[] = useMemo(() => {
    if (liveSessions && liveSessions.length > 0) {
      return liveSessions.map((s) => ({
        id: s.id,
        sessionDate: s.sessionDate,
        startTime: s.startTime,
        endTime: s.endTime,
        capacity: s.capacity,
        bookedCount: s.bookedCount,
        status: s.status,
      }));
    }
    if (liveSessions === null) {
      return [];
    }
    return PRESET_ANNUAL_RR_SESSIONS.map((s) => ({
      id: s.id,
      sessionDate: s.sessionDate,
      startTime: s.startTime,
      endTime: s.endTime,
      capacity: s.capacity,
      bookedCount: 0,
      status: 'open',
    }));
  }, [liveSessions]);

  const handleLogin = async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      await signInWithGoogle();
    } catch (error) {
      const msg = error instanceof Error ? error.message : '登入失敗';
      if (!msg.includes('popup-closed-by-user')) {
        setErrorMsg('Google 登入未完成，請允許彈出視窗後再試一次。');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      <header className="sticky top-0 z-30 h-14 bg-white/90 backdrop-blur-md border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-4">
        <span className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap">
          年度 RR 更新
        </span>
        <button
          type="button"
          onClick={handleLogin}
          disabled={loading}
          className="min-h-[40px] px-4 text-sm font-medium text-white bg-sky-700 hover:bg-sky-800 disabled:opacity-60 rounded-xl transition-colors whitespace-nowrap cursor-pointer"
        >
          {loading ? '登入中…' : 'Google 登入'}
        </button>
      </header>

      <main className="flex-1 px-4 sm:px-6 py-8 sm:py-12 max-w-4xl w-full mx-auto flex items-center">
        <div className="w-full grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          <div className="lg:col-span-6 bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 flex flex-col justify-between gap-6">
            <div className="space-y-4">
              <div className="text-xs font-medium text-sky-700">
                教練共用報名 · 名額即時同步
              </div>
              <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 leading-snug [text-wrap:balance]">
                年度 RR 更新場次報名
              </h1>
              <p className="text-sm text-slate-600 leading-relaxed">
                右側為各場次即時剩餘名額，登入後即可點選 +1 報名、取消或改期，避免各群組名額不同步；工作人員登入後可查看完整報名姓名並匯出名單。
              </p>
            </div>

            <div className="space-y-3">
              <button
                type="button"
                onClick={handleLogin}
                disabled={loading}
                className="w-full min-h-[48px] px-5 text-sm font-semibold text-white bg-sky-700 hover:bg-sky-800 active:scale-[0.99] disabled:opacity-60 rounded-xl transition-all flex items-center justify-center gap-2 cursor-pointer"
              >
                <span>{loading ? '正在開啟 Google 登入…' : '使用 Google 帳號進入'}</span>
                <ArrowRight className="w-4 h-4" />
              </button>

              {errorMsg && (
                <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl px-3.5 py-2.5">
                  {errorMsg}
                </p>
              )}
            </div>
          </div>

          <div className="lg:col-span-6 bg-white border border-slate-200 rounded-2xl overflow-hidden flex flex-col">
            <div className="px-5 py-3.5 bg-slate-50/80 border-b border-slate-200 flex items-center justify-between gap-2">
              <span className="text-sm font-bold text-slate-900">年度 RR 更新時段</span>
              <span className="text-xs font-medium text-emerald-700">
                {liveSessions === null
                  ? '同步名額中…'
                  : liveSynced
                    ? '即時剩餘名額'
                    : '登入查看即時剩餘'}
              </span>
            </div>

            {liveSessions === null ? (
              <div className="divide-y divide-slate-100">
                {[1, 2, 3, 4, 5, 6, 7].map((n) => (
                  <div
                    key={n}
                    className="px-5 py-3.5 flex items-center justify-between gap-3"
                  >
                    <div className="h-4 w-32 bg-slate-100 rounded animate-pulse" />
                    <div className="h-3.5 w-24 bg-slate-100 rounded animate-pulse" />
                    <div className="h-4 w-10 bg-slate-100 rounded animate-pulse" />
                  </div>
                ))}
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {displayRows.map((s) => {
                  const remaining = Math.max(0, s.capacity - s.bookedCount);
                  const isClosed = s.status === 'closed';
                  const isFull = remaining === 0 || s.status === 'full';
                  const isEvening = getSessionPeriod(s.startTime) === 'evening';

                  const statusText = isClosed
                    ? '已截止'
                    : isFull
                      ? '已額滿'
                      : `剩 ${remaining}`;

                  const statusClass = isClosed
                    ? 'text-slate-500'
                    : isFull
                      ? 'text-rose-700'
                      : remaining <= 2
                        ? 'text-amber-700'
                        : 'text-emerald-700';

                  return (
                    <div
                      key={s.id}
                      className={`px-5 py-3 flex items-center justify-between gap-3 text-sm ${
                        isClosed || isFull ? 'bg-slate-50/60' : ''
                      }`}
                    >
                      <span
                        className={`font-mono tabular-nums font-bold ${
                          isClosed || isFull ? 'text-slate-500' : 'text-slate-950'
                        }`}
                      >
                        {formatDateSlash(s.sessionDate)}({formatWeekdayShortZh(s.sessionDate)})
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 font-mono tabular-nums text-xs font-semibold ${
                          isClosed || isFull
                            ? 'text-slate-400'
                            : isEvening
                              ? 'text-indigo-800'
                              : 'text-amber-800'
                        }`}
                      >
                        {isEvening ? (
                          <Moon className="w-3.5 h-3.5 shrink-0 opacity-80" />
                        ) : (
                          <Sun className="w-3.5 h-3.5 shrink-0 opacity-80" />
                        )}
                        {s.startTime}-{s.endTime}
                      </span>
                      <span
                        className={`font-mono tabular-nums text-xs font-extrabold min-w-[44px] text-right ${statusClass}`}
                      >
                        {statusText}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
