import { useMemo, useState } from 'react';
import {
  Calendar,
  Check,
  Clock,
  Copy,
  Download,
  Edit3,
  FileSpreadsheet,
  Moon,
  Plus,
  Search,
  Sun,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import type { Registration, RRSession } from '../types';
import {
  BLUEPRINT_LIMITS,
  formatDateSlash,
  formatWeekdayShortZh,
} from '../types';
import {
  buildClipboardSummaryText,
  exportDetailedRosterCsv,
  exportSessionSummaryCsv,
} from '../utils/exportUtils';
import {
  adminAddManualRegistration,
  adminDeleteRegistration,
  adminUpdateRegistrationDetails,
} from '../services/firestoreService';
import { getSessionCardTheme, getSessionPeriod } from '../utils/sessionTheme';

interface StaffRosterViewProps {
  adminUid: string;
  sessions: RRSession[];
  registrations: Registration[];
  loading: boolean;
  onNotify: (message: string, type?: 'success' | 'error') => void;
}

type PeriodFilter = 'all' | 'afternoon' | 'evening';

export function StaffRosterView({
  adminUid,
  sessions,
  registrations,
  loading,
  onNotify,
}: StaffRosterViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [periodFilter, setPeriodFilter] = useState<PeriodFilter>('all');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busyDeleteId, setBusyDeleteId] = useState<string | null>(null);

  // Inline edit registrant state
  const [editingRegId, setEditingRegId] = useState<string | null>(null);
  const [editRegName, setEditRegName] = useState('');
  const [editRegNotes, setEditRegNotes] = useState('');
  const [savingEditId, setSavingEditId] = useState<string | null>(null);

  // Manual add personnel sheet (supports single or multiple names at once)
  const [manualOpen, setManualOpen] = useState(false);
  const [manualSessionId, setManualSessionId] = useState('');
  const [manualNamesText, setManualNamesText] = useState('');
  const [manualNotes, setManualNotes] = useState('');
  const [submittingManual, setSubmittingManual] = useState(false);

  const sortedSessions = useMemo(() => {
    return [...sessions].sort((a, b) =>
      `${a.sessionDate}_${a.startTime}`.localeCompare(`${b.sessionDate}_${b.startTime}`)
    );
  }, [sessions]);

  const periodCounts = useMemo(() => {
    let afternoon = 0;
    let evening = 0;
    for (const s of sortedSessions) {
      if (getSessionPeriod(s.startTime) === 'evening') evening += 1;
      else afternoon += 1;
    }
    return { all: sortedSessions.length, afternoon, evening };
  }, [sortedSessions]);

  const visibleSessions = useMemo(() => {
    if (periodFilter === 'all') return sortedSessions;
    return sortedSessions.filter((s) => getSessionPeriod(s.startTime) === periodFilter);
  }, [sortedSessions, periodFilter]);

  const sessionsMap = useMemo(() => {
    const map = new Map<string, RRSession>();
    for (const s of sortedSessions) map.set(s.id, s);
    return map;
  }, [sortedSessions]);

  const filteredRegistrations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return registrations
      .filter((reg) => {
        if (!q) return true;
        const hay = [reg.coachName, reg.notes, formatDateSlash(reg.sessionDate)]
          .join(' ')
          .toLowerCase();
        return hay.includes(q);
      })
      .sort((a, b) => {
        if (a.sessionDate !== b.sessionDate) return a.sessionDate.localeCompare(b.sessionDate);
        return a.coachName.localeCompare(b.coachName, 'zh-Hant');
      });
  }, [registrations, searchQuery]);

  const totals = useMemo(() => {
    const capacity = sortedSessions.reduce((acc, s) => acc + s.capacity, 0);
    return {
      sessionsCount: sortedSessions.length,
      total: registrations.length,
      remaining: Math.max(0, capacity - registrations.length),
    };
  }, [registrations, sortedSessions]);

  const selectedManualSession = manualSessionId
    ? sessionsMap.get(manualSessionId) || null
    : null;
  const selectedManualRemaining = selectedManualSession
    ? Math.max(0, selectedManualSession.capacity - selectedManualSession.bookedCount)
    : 0;

  const parsedManualNames = useMemo(() => {
    return manualNamesText
      .split(/[\n,，、]+/)
      .map((name) => name.trim())
      .filter((name) => name.length > 0);
  }, [manualNamesText]);

  const handleExportDetailed = () => {
    if (filteredRegistrations.length === 0) {
      onNotify('目前沒有可匯出的報名名單。', 'error');
      return;
    }
    exportDetailedRosterCsv(filteredRegistrations, sessionsMap);
    onNotify(`已匯出 ${filteredRegistrations.length} 筆報名名單 CSV。`, 'success');
  };

  const handleExportSummary = () => {
    if (sortedSessions.length === 0) {
      onNotify('目前沒有場次可匯出。', 'error');
      return;
    }
    exportSessionSummaryCsv(sortedSessions, registrations);
    onNotify('已匯出各場次總表 CSV。', 'success');
  };

  const handleCopyText = async () => {
    const text = buildClipboardSummaryText(sortedSessions, registrations, true);
    try {
      await navigator.clipboard.writeText(text);
      onNotify('已複製全部時段、剩餘名額與報名姓名文字，可直接貼上群組。', 'success');
    } catch {
      onNotify('無法存取剪貼簿，請改用匯出 CSV。', 'error');
    }
  };

  const handleDelete = async (reg: Registration) => {
    setBusyDeleteId(reg.id);
    try {
      await adminDeleteRegistration(reg);
      setConfirmDeleteId(null);
      onNotify(`已移除 ${reg.coachName}，名額已自動補回。`, 'success');
    } catch (error) {
      onNotify(error instanceof Error ? error.message : '移除失敗。', 'error');
    } finally {
      setBusyDeleteId(null);
    }
  };

  const startEditReg = (reg: Registration) => {
    setEditingRegId(reg.id);
    setEditRegName(reg.coachName);
    setEditRegNotes(reg.notes);
    setConfirmDeleteId(null);
  };

  const handleSaveEditReg = async (regId: string) => {
    setSavingEditId(regId);
    try {
      await adminUpdateRegistrationDetails(regId, editRegName, editRegNotes);
      setEditingRegId(null);
      onNotify('已更新人員姓名與備註。', 'success');
    } catch (error) {
      onNotify(error instanceof Error ? error.message : '更新失敗。', 'error');
    } finally {
      setSavingEditId(null);
    }
  };

  const openManual = (preselectedSessionId?: string) => {
    const targetId =
      preselectedSessionId ||
      sortedSessions.find((s) => s.bookedCount < s.capacity)?.id ||
      sortedSessions[0]?.id ||
      '';
    setManualSessionId(targetId);
    setManualNamesText('');
    setManualNotes('');
    setManualOpen(true);
  };

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualSessionId) {
      onNotify('請先選擇要加入的時段。', 'error');
      return;
    }
    if (parsedManualNames.length === 0) {
      onNotify('請至少輸入一位人員姓名。', 'error');
      return;
    }
    if (parsedManualNames.length > selectedManualRemaining) {
      onNotify(
        `此時段目前僅剩 ${selectedManualRemaining} 個名額，您輸入了 ${parsedManualNames.length} 人。請減少人數或先到「時段管理」調高上限。`,
        'error'
      );
      return;
    }

    setSubmittingManual(true);
    let addedCount = 0;
    try {
      for (const name of parsedManualNames) {
        await adminAddManualRegistration({
          sessionId: manualSessionId,
          adminUid,
          coachName: name,
          coachEmail: '',
          branch: 'branch_a',
          branchLabel: '教練',
          notes: manualNotes,
        });
        addedCount += 1;
      }
      setManualOpen(false);
      onNotify(
        addedCount === 1
          ? `已手動加入「${parsedManualNames[0]}」，剩餘人數已即時更新。`
          : `已成功加入 ${addedCount} 位人員，剩餘人數已即時更新。`,
        'success'
      );
    } catch (error) {
      const msg = error instanceof Error ? error.message : '新增失敗。';
      onNotify(
        addedCount > 0 ? `已加入 ${addedCount} 位，但後續中斷：${msg}` : msg,
        'error'
      );
    } finally {
      setSubmittingManual(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Color-Coded Compact Stats Bar */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden grid grid-cols-3 divide-x divide-slate-200 text-center">
        <div className="py-3.5 px-2 bg-slate-50/70">
          <div className="text-[11px] font-medium text-slate-600">場次總數</div>
          <div className="text-lg font-extrabold font-mono tabular-nums text-slate-900 mt-0.5">
            {totals.sessionsCount}
          </div>
        </div>
        <div className="py-3.5 px-2 bg-indigo-50/65">
          <div className="text-[11px] font-medium text-indigo-700">已報名人數</div>
          <div className="text-lg font-extrabold font-mono tabular-nums text-indigo-900 mt-0.5">
            {totals.total}
          </div>
        </div>
        <div className="py-3.5 px-2 bg-emerald-50/65">
          <div className="text-[11px] font-medium text-emerald-700">總剩餘名額</div>
          <div className="text-lg font-extrabold font-mono tabular-nums text-emerald-800 mt-0.5">
            {totals.remaining}
          </div>
        </div>
      </div>

      {/* Search, Manual Add & Instant Export Controls */}
      <div className="bg-white border border-indigo-200/70 rounded-2xl p-4 space-y-3">
        <div className="flex items-center gap-2">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="查詢報名人員姓名或日期…"
              className="w-full min-h-[44px] pl-10 pr-3.5 text-sm bg-slate-50 border border-slate-200 rounded-xl text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-600"
            />
          </div>

          <button
            type="button"
            onClick={() => openManual()}
            disabled={sortedSessions.length === 0}
            className="min-h-[44px] px-4 text-xs font-semibold text-white bg-indigo-700 hover:bg-indigo-800 disabled:opacity-50 rounded-xl flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <UserPlus className="w-4 h-4 shrink-0" />
            手動加入人員
          </button>
        </div>

        <div className="grid grid-cols-3 gap-2">
          <button
            type="button"
            onClick={handleExportDetailed}
            className="min-h-[44px] px-3 text-xs font-semibold text-slate-700 bg-slate-50 border border-slate-200 hover:bg-slate-100 rounded-xl flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 shrink-0 text-indigo-700" />
            匯出 CSV
          </button>
          <button
            type="button"
            onClick={handleExportSummary}
            className="min-h-[44px] px-3 text-xs font-semibold text-slate-700 bg-slate-50 border border-slate-200 hover:bg-slate-100 rounded-xl flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 shrink-0 text-emerald-700" />
            匯出總表
          </button>
          <button
            type="button"
            onClick={handleCopyText}
            className="min-h-[44px] px-3 text-xs font-semibold text-slate-700 bg-slate-50 border border-slate-200 hover:bg-slate-100 rounded-xl flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <Copy className="w-3.5 h-3.5 shrink-0 text-sky-700" />
            複製文字
          </button>
        </div>
      </div>

      {/* Period Filter & Legend */}
      {!loading && sortedSessions.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div
            className="inline-flex items-center gap-1 p-1 bg-white border border-slate-200 rounded-xl"
            role="tablist"
            aria-label="篩選場次時段"
          >
            <button
              type="button"
              role="tab"
              aria-selected={periodFilter === 'all'}
              onClick={() => setPeriodFilter('all')}
              className={`min-h-[38px] px-3 text-xs font-semibold rounded-lg whitespace-nowrap transition-colors cursor-pointer ${
                periodFilter === 'all'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              全部 ({periodCounts.all})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={periodFilter === 'afternoon'}
              onClick={() => setPeriodFilter('afternoon')}
              className={`min-h-[38px] px-3 text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer ${
                periodFilter === 'afternoon'
                  ? 'bg-amber-600 text-white'
                  : 'text-amber-800 hover:bg-amber-50'
              }`}
            >
              <Sun className="w-3.5 h-3.5 shrink-0" />
              下午場 ({periodCounts.afternoon})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={periodFilter === 'evening'}
              onClick={() => setPeriodFilter('evening')}
              className={`min-h-[38px] px-3 text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer ${
                periodFilter === 'evening'
                  ? 'bg-indigo-700 text-white'
                  : 'text-indigo-800 hover:bg-indigo-50'
              }`}
            >
              <Moon className="w-3.5 h-3.5 shrink-0" />
              晚間場 ({periodCounts.evening})
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-sm bg-amber-300 border border-amber-400" />
              下午場
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-sm bg-indigo-300 border border-indigo-400" />
              晚間場
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-sm bg-rose-300 border border-rose-400" />
              已額滿
            </span>
          </div>
        </div>
      )}

      {/* Unified Color-Coded Date-by-Date Roster Cards */}
      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((n) => (
            <div
              key={n}
              className="h-28 bg-white border border-slate-200 rounded-2xl animate-pulse"
            />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
          {visibleSessions.map((sess) => {
            const sessRegs = filteredRegistrations.filter((r) => r.sessionId === sess.id);
            const hasSearch = searchQuery.trim().length > 0;
            if (hasSearch && sessRegs.length === 0) {
              const dateMatches = formatDateSlash(sess.sessionDate).includes(searchQuery.trim());
              if (!dateMatches) return null;
            }

            const remaining = Math.max(0, sess.capacity - sess.bookedCount);
            const isClosed = sess.status === 'closed';
            const isFull = remaining === 0 || sess.status === 'full';
            const theme = getSessionCardTheme(sess);

            return (
              <div
                key={sess.id}
                className={`bg-white border rounded-2xl overflow-hidden flex flex-col ${theme.cardBorder}`}
              >
                <div
                  className={`px-4 py-3.5 border-b flex items-start justify-between gap-2.5 ${theme.headerBg}`}
                >
                  <div className="min-w-0 space-y-1">
                    <h3
                      className={`flex items-center gap-2 text-lg font-extrabold font-mono tabular-nums tracking-tight leading-snug ${theme.dateText}`}
                    >
                      <Calendar className={`w-4 h-4 shrink-0 ${theme.dateIcon}`} />
                      <span>
                        {formatDateSlash(sess.sessionDate)}({formatWeekdayShortZh(sess.sessionDate)})
                      </span>
                    </h3>
                    <div
                      className={`flex items-center gap-1.5 text-base font-extrabold font-mono tabular-nums leading-snug ${theme.timeText}`}
                    >
                      <Clock className={`w-4 h-4 shrink-0 ${theme.timeIcon}`} />
                      <span>
                        {sess.startTime}-{sess.endTime}
                      </span>
                      <span aria-hidden="true" className="opacity-35 text-xs">
                        ·
                      </span>
                      <span className={`text-xs font-bold ${theme.periodText}`}>
                        {theme.periodLabel}
                      </span>
                    </div>
                    <div className="flex items-center gap-2.5 pt-0.5">
                      <div className="text-xs font-mono tabular-nums text-slate-600">
                        已報 {sess.bookedCount}/{sess.capacity} ·{' '}
                        <span className={`font-bold ${theme.statusText}`}>
                          {isClosed ? '已截止' : isFull ? '已額滿' : `剩 ${remaining}`}
                        </span>
                      </div>
                      <div className="h-1.5 w-16 bg-white/80 rounded-full overflow-hidden shrink-0">
                        <div className={`h-full rounded-full ${theme.barColor} ${theme.barWidthClass}`} />
                      </div>
                    </div>
                  </div>

                  {/* Direct per-date manual add button */}
                  <button
                    type="button"
                    disabled={remaining === 0}
                    onClick={() => openManual(sess.id)}
                    className="min-h-[38px] px-3 text-xs font-semibold text-indigo-800 bg-white border border-indigo-200 hover:bg-indigo-50 disabled:opacity-40 disabled:cursor-not-allowed rounded-xl inline-flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    加入人員
                  </button>
                </div>

                <div className="px-4 py-2 flex-1">
                  {sessRegs.length === 0 ? (
                    <div className="py-4 text-xs text-slate-400 text-center">
                      {hasSearch ? '查無符合姓名' : '尚無人報名'}
                    </div>
                  ) : (
                    <ul className="divide-y divide-slate-100">
                      {sessRegs.map((reg, idx) => {
                        const isEditing = editingRegId === reg.id;
                        return (
                          <li key={reg.id} className="py-2.5 text-sm">
                            {isEditing ? (
                              <div className="space-y-2">
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                  <input
                                    type="text"
                                    maxLength={BLUEPRINT_LIMITS.coachNameMaxLength}
                                    value={editRegName}
                                    onChange={(e) => setEditRegName(e.target.value)}
                                    placeholder="姓名"
                                    className="min-h-[40px] px-3 text-sm border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-600"
                                  />
                                  <input
                                    type="text"
                                    maxLength={BLUEPRINT_LIMITS.regNotesMaxLength}
                                    value={editRegNotes}
                                    onChange={(e) => setEditRegNotes(e.target.value)}
                                    placeholder="備註（選填）"
                                    className="min-h-[40px] px-3 text-sm border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-600"
                                  />
                                </div>
                                <div className="flex items-center justify-end gap-2">
                                  <button
                                    type="button"
                                    onClick={() => setEditingRegId(null)}
                                    className="min-h-[36px] px-3 text-xs text-slate-600 bg-slate-100 rounded-lg cursor-pointer"
                                  >
                                    取消
                                  </button>
                                  <button
                                    type="button"
                                    disabled={savingEditId === reg.id}
                                    onClick={() => handleSaveEditReg(reg.id)}
                                    className="min-h-[36px] px-3 text-xs font-semibold text-white bg-indigo-700 rounded-lg inline-flex items-center gap-1 cursor-pointer"
                                  >
                                    <Check className="w-3.5 h-3.5" />
                                    儲存
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <div className="flex items-center justify-between gap-2">
                                <div className="min-w-0 flex items-center gap-2.5">
                                  <span className="text-xs font-mono tabular-nums text-slate-400 w-5 shrink-0">
                                    {String(idx + 1).padStart(2, '0')}
                                  </span>
                                  <span className="font-semibold text-slate-900 truncate">
                                    {reg.coachName}
                                  </span>
                                  {reg.registeredByAdmin && (
                                    <span className="text-[11px] font-semibold text-amber-700 shrink-0">
                                      手動
                                    </span>
                                  )}
                                  {reg.notes && (
                                    <span className="text-xs text-slate-500 truncate">
                                      · {reg.notes}
                                    </span>
                                  )}
                                </div>

                                <div className="shrink-0">
                                  {confirmDeleteId === reg.id ? (
                                    <div className="flex items-center gap-2">
                                      <button
                                        type="button"
                                        disabled={busyDeleteId === reg.id}
                                        onClick={() => handleDelete(reg)}
                                        className="text-xs font-semibold text-red-700 px-2 py-1 cursor-pointer"
                                      >
                                        確認移除
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setConfirmDeleteId(null)}
                                        className="text-xs text-slate-500 px-1 py-1 cursor-pointer"
                                      >
                                        取消
                                      </button>
                                    </div>
                                  ) : (
                                    <div className="flex items-center gap-0.5">
                                      <button
                                        type="button"
                                        onClick={() => startEditReg(reg)}
                                        className="min-w-[36px] min-h-[36px] flex items-center justify-center text-slate-400 hover:text-slate-800 rounded-lg cursor-pointer"
                                        aria-label={`編輯 ${reg.coachName}`}
                                      >
                                        <Edit3 className="w-3.5 h-3.5" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setConfirmDeleteId(reg.id)}
                                        className="min-w-[36px] min-h-[36px] flex items-center justify-center text-slate-400 hover:text-red-700 rounded-lg cursor-pointer"
                                        aria-label={`移除 ${reg.coachName}`}
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    </div>
                                  )}
                                </div>
                              </div>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Manual Add Personnel Bottom Sheet */}
      {manualOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-end sm:items-center justify-center sm:p-4"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget && !submittingManual) setManualOpen(false);
          }}
        >
          <div className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl border border-slate-200 overflow-hidden shadow-xl">
            <div className="sm:hidden pt-3 pb-1 flex justify-center">
              <div className="w-10 h-1.5 bg-slate-300 rounded-full" />
            </div>
            <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">手動加入人員</h3>
              <button
                type="button"
                onClick={() => setManualOpen(false)}
                className="min-w-[44px] min-h-[44px] -mr-2 flex items-center justify-center text-slate-400 cursor-pointer"
                aria-label="關閉"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleManualSubmit} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1.5">
                  選擇場次時段
                </label>
                <select
                  value={manualSessionId}
                  onChange={(e) => setManualSessionId(e.target.value)}
                  required
                  className="w-full min-h-[44px] px-3 text-sm font-mono bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-sky-600"
                >
                  {sortedSessions.map((s) => (
                    <option key={s.id} value={s.id} disabled={s.bookedCount >= s.capacity}>
                      {formatDateSlash(s.sessionDate)}({formatWeekdayShortZh(s.sessionDate)}){' '}
                      {s.startTime}-{s.endTime} (剩{Math.max(0, s.capacity - s.bookedCount)})
                    </option>
                  ))}
                </select>
                {selectedManualSession && (
                  <p className="text-xs text-slate-500 mt-1.5 font-mono tabular-nums">
                    此時段剩餘 {selectedManualRemaining} 位（{selectedManualSession.bookedCount}/
                    {selectedManualSession.capacity}）
                  </p>
                )}
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label
                    htmlFor="manual-names-input"
                    className="block text-xs font-medium text-slate-600"
                  >
                    人員姓名（可輸入單人，或換行／頓號批次加入多人）
                  </label>
                  {parsedManualNames.length > 0 && (
                    <span className="text-xs font-mono tabular-nums font-semibold text-sky-700">
                      共 {parsedManualNames.length} 人
                    </span>
                  )}
                </div>
                <textarea
                  id="manual-names-input"
                  rows={3}
                  required
                  value={manualNamesText}
                  onChange={(e) => setManualNamesText(e.target.value)}
                  placeholder={'例如：\n王小明\n陳大華（或：王小明、陳大華）'}
                  className="w-full px-3.5 py-2.5 text-base border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-sky-600 resize-none"
                />
              </div>

              <div>
                <label
                  htmlFor="manual-notes-input"
                  className="block text-xs font-medium text-slate-600 mb-1.5"
                >
                  備註（選填）
                </label>
                <input
                  id="manual-notes-input"
                  type="text"
                  maxLength={BLUEPRINT_LIMITS.regNotesMaxLength}
                  value={manualNotes}
                  onChange={(e) => setManualNotes(e.target.value)}
                  placeholder="例如：群組登記、現場補報"
                  className="w-full min-h-[44px] px-3.5 text-sm border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-sky-600"
                />
              </div>

              <button
                type="submit"
                disabled={submittingManual || selectedManualRemaining === 0}
                className="w-full min-h-[48px] text-sm font-semibold text-white bg-sky-700 hover:bg-sky-800 disabled:opacity-50 rounded-xl cursor-pointer"
              >
                {submittingManual
                  ? '加入中…'
                  : parsedManualNames.length > 1
                    ? `確認加入 ${parsedManualNames.length} 位人員`
                    : '確認加入人員'}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
