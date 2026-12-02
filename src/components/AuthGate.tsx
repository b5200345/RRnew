import { useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { signInWithGoogle } from '../firebase';
import {
  formatDateSlash,
  formatWeekdayShortZh,
  PRESET_ANNUAL_RR_SESSIONS,
} from '../types';

export function AuthGate() {
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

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
                登入後即可查看各時段即時剩餘人數並點選報名，避免各群組名額不同步；工作人員登入後可一次查詢所有報名姓名並匯出名單。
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
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <span className="text-sm font-semibold text-slate-900">年度 RR 更新時段</span>
              <span className="text-xs text-slate-500">登入查看即時剩餘</span>
            </div>
            <div className="divide-y divide-slate-100">
              {PRESET_ANNUAL_RR_SESSIONS.map((s) => (
                <div
                  key={s.id}
                  className="px-5 py-3 flex items-center justify-between gap-3 text-sm"
                >
                  <span className="font-mono tabular-nums font-medium text-slate-900">
                    {formatDateSlash(s.sessionDate)}({formatWeekdayShortZh(s.sessionDate)})
                  </span>
                  <span className="font-mono tabular-nums text-xs text-slate-500">
                    {s.startTime}-{s.endTime}
                  </span>
                  <span className="font-mono tabular-nums text-xs font-semibold text-emerald-700">
                    剩{s.capacity}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
