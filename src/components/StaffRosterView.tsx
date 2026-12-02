import { useMemo, useState } from 'react';
import {
  BellRing,
  Calendar,
  Check,
  CheckCheck,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Download,
  Edit3,
  FileSpreadsheet,
  History,
  Moon,
  Plus,
  RotateCcw,
  Search,
  Sun,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import type { Registration, RosterChange, RRSession } from '../types';
import {
  BLUEPRINT_LIMITS,
  formatDateSlash,
  formatTimestampZh,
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
  markRosterChangesRead,
} from '../services/firestoreService';
import { getSessionCardTheme, getSessionPeriod } from '../utils/sessionTheme';

interface StaffRosterViewProps {
  adminUid: string;
  adminName: string;
  sessions: RRSession[];
  registrations: Registration[];
  rosterChanges: RosterChange[];
  loading: boolean;
  onNotify: (message: string, type?: 'success' | 'error') => void;
}

type PeriodFilter = 'all' | 'afternoon' | 'evening';

interface ChangeBadgeMeta {
  label: string;
  badgeClass: string;
  description: string;
}

function getChangeMetaForSession(change: RosterChange, sessionId?: string): ChangeBadgeMeta {
  if (change.eventType === 'booked') {
    return {
      label: '新報名',
      badgeClass: 'bg-sky-100 text-sky-900 border border-sky-200',
      description: change.detail || '新選擇此場次',
    };
  }
  if (change.eventType === 'cancelled') {
    return {
      label: '取消報名',
      badgeClass: 'bg-rose-100 text-rose-900 border border-rose-200',
      description: change.detail || '已取消此場次報名',
    };
  }
  if (change.eventType === 'switched') {
    const prevLabel = change.previousSessionDate
      ? `${formatDateSlash(change.previousSessionDate)}(${formatWeekdayShortZh(change.previousSessionDate)})`
      : '';
    const nextLabel = `${formatDateSlash(change.sessionDate)}(${formatWeekdayShortZh(change.sessionDate)})`;

    if (sessionId && change.previousSessionId === sessionId) {
      return {
        label: '改期移出',
        badgeClass: 'bg-orange-100 text-orange-900 border border-orange-200',
        description: `已改期至 ${nextLabel} ${change.sessionTime}`,
      };
    }
    if (sessionId && change.sessionId === sessionId) {
      return {
        label: '改期移入',
        badgeClass: 'bg-amber-100 text-amber-900 border border-amber-200',
        description: prevLabel
          ? `由 ${prevLabel} 改期至此`
          : change.detail || '改期至此場次',
      };
    }
    return {
      label: '改期變動',
      badgeClass: 'bg-amber-100 text-amber-900 border border-amber-200',
      description: change.detail || `改期至 ${nextLabel}`,
    };
  }
  return {
    label: '資料更新',
    badgeClass: 'bg-indigo-100 text-indigo-900 border border-indigo-200',
    description: change.detail || '修改姓名或備註',
  };
}

export function StaffRosterView({
  adminUid,
  adminName,
  sessions,
  registrations,
  rosterChanges,
  loading,
  onNotify,
}: StaffRosterViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [periodFilter, setPeriodFilter] = useState<PeriodFilter>('all');
  const [onlyUnreadSessions, setOnlyUnreadSessions] = useState(false);
  const [showReadHistory, setShowReadHistory] = useState(false);
  const [busyReadKey, setBusyReadKey] = useState<string | null>(null);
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

  const unreadChanges = useMemo(() => {
    return rosterChanges.filter((c) => !c.isRead);
  }, [rosterChanges]);

  const readChanges = useMemo(() => {
    return rosterChanges.filter((c) => c.isRead).slice(0, 30);
  }, [rosterChanges]);

  const unreadBySessionId = useMemo(() => {
    const map = new Map<string, RosterChange[]>();
    const pushTo = (sid: string, chg: RosterChange) => {
      if (!sid) return;
      const list = map.get(sid) || [];
      list.push(chg);
      map.set(sid, list);
    };
    for (const chg of unreadChanges) {
      pushTo(chg.sessionId, chg);
      if (chg.eventType === 'switched' && chg.previousSessionId) {
        pushTo(chg.previousSessionId, chg);
      }
    }
    return map;
  }, [unreadChanges]);

  // Highlight rows for newly added, switched-in, or updated registrants on a date card
  const unreadHighlightByRegKey = useMemo(() => {
    const map = new Map<string, RosterChange>();
    for (const chg of unreadChanges) {
      if (chg.eventType === 'cancelled') continue;
      const key = `${chg.sessionId}_${chg.coachUid}`;
      if (!map.has(key)) {
        map.set(key, chg);
      }
    }
    return map;
  }, [unreadChanges]);

  const visibleSessions = useMemo(() => {
    return sortedSessions.filter((s) => {
      if (periodFilter !== 'all' && getSessionPeriod(s.startTime) !== periodFilter) {
        return false;
      }
      if (onlyUnreadSessions && unreadChanges.length > 0) {
        return (unreadBySessionId.get(s.id)?.length || 0) > 0;
      }
      return true;
    });
  }, [sortedSessions, periodFilter, onlyUnreadSessions, unreadChanges.length, unreadBySessionId]);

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

  const handleMarkChangesRead = async (
    changeIds: string[],
    busyKey: string,
    markRead = true
  ) => {
    if (changeIds.length === 0) return;
    setBusyReadKey(busyKey);
    try {
      await markRosterChangesRead(changeIds, adminUid, adminName, markRead);
      if (markRead) {
        onNotify(
          changeIds.length === 1
            ? '已標記為已讀確認。'
            : `已確認 ${changeIds.length} 筆異動提醒。`,
          'success'
        );
      } else {
        onNotify('已重新標記為未讀提醒。', 'success');
      }
    } catch (error) {
      onNotify(error instanceof Error ? error.message : '更新已讀狀態失敗。', 'error');
    } finally {
      setBusyReadKey(null);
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

      {/* Pending Administrative Change Alerts Banner */}
      {unreadChanges.length > 0 && (
        <section
          aria-label="待確認名單異動提醒"
          className="bg-rose-50/85 border-2 border-rose-300 rounded-2xl overflow-hidden"
        >
          <div className="px-4 py-3 bg-rose-100/75 border-b border-rose-200 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="w-7 h-7 rounded-xl bg-rose-600 text-white flex items-center justify-center shrink-0">
                <BellRing className="w-4 h-4" />
              </span>
              <div className="min-w-0">
                <h2 className="text-sm font-bold text-rose-950 leading-tight">
                  待確認名單異動（{unreadChanges.length} 筆未讀）
                </h2>
                <p className="text-[11px] text-rose-800/90 mt-0.5">
                  下方對應日期卡片也已同步標示提醒，行政作業處理完畢後可點「已讀確認」
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setOnlyUnreadSessions((prev) => !prev)}
                className={`min-h-[36px] px-3 text-xs font-semibold rounded-xl border transition-colors whitespace-nowrap cursor-pointer ${
                  onlyUnreadSessions
                    ? 'bg-rose-700 text-white border-rose-700'
                    : 'bg-white text-rose-900 border-rose-200 hover:bg-rose-100/70'
                }`}
              >
                {onlyUnreadSessions ? '顯示全部場次' : '只看異動場次'}
              </button>
              <button
                type="button"
                disabled={busyReadKey === 'all'}
                onClick={() =>
                  void handleMarkChangesRead(
                    unreadChanges.map((c) => c.id),
                    'all',
                    true
                  )
                }
                className="min-h-[36px] px-3 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <CheckCheck className="w-3.5 h-3.5" />
                {busyReadKey === 'all' ? '處理中…' : '全部已讀確認'}
              </button>
            </div>
          </div>

          <ul className="divide-y divide-rose-200/70 max-h-64 overflow-y-auto">
            {unreadChanges.map((chg) => {
              const meta = getChangeMetaForSession(chg);
              const dateLabel = `${formatDateSlash(chg.sessionDate)}(${formatWeekdayShortZh(chg.sessionDate)})`;
              const isBusy = busyReadKey === chg.id || busyReadKey === 'all';
              return (
                <li
                  key={chg.id}
                  className="px-4 py-2.5 flex items-center justify-between gap-3 bg-white/80"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5 text-xs">
                      <span
                        className={`px-1.5 py-0.5 rounded-md text-[11px] font-bold shrink-0 ${meta.badgeClass}`}
                      >
                        {meta.label}
                      </span>
                      <span className="font-bold font-mono tabular-nums text-slate-900">
                        {dateLabel} {chg.sessionTime}
                      </span>
                      <span className="font-bold text-slate-950">{chg.coachName}</span>
                    </div>
                    <div className="text-xs text-slate-600 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span>{meta.description}</span>
                      <span className="text-[11px] font-mono tabular-nums text-slate-400">
                        {formatTimestampZh(chg.createdAt)}
                      </span>
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleMarkChangesRead([chg.id], chg.id, true)}
                    className="min-h-[36px] px-3 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 disabled:opacity-50 rounded-xl inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" />
                    已讀確認
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}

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
            const sessionUnread = unreadBySessionId.get(sess.id) || [];
            const hasUnread = sessionUnread.length > 0;

            return (
              <div
                key={sess.id}
                className={`bg-white border rounded-2xl overflow-hidden flex flex-col ${
                  hasUnread
                    ? 'border-rose-300 ring-2 ring-rose-300/75 shadow-sm'
                    : theme.cardBorder
                }`}
              >
                <div
                  className={`px-4 py-3.5 border-b flex items-start justify-between gap-2.5 ${theme.headerBg}`}
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3
                        className={`flex items-center gap-2 text-lg font-extrabold font-mono tabular-nums tracking-tight leading-snug ${theme.dateText}`}
                      >
                        <Calendar className={`w-4 h-4 shrink-0 ${theme.dateIcon}`} />
                        <span>
                          {formatDateSlash(sess.sessionDate)}({formatWeekdayShortZh(sess.sessionDate)})
                        </span>
                      </h3>
                      {hasUnread && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-600 text-white text-[11px] font-bold whitespace-nowrap">
                          <BellRing className="w-3 h-3" />
                          {sessionUnread.length} 筆異動
                        </span>
                      )}
                    </div>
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

                {/* Per-Date Inline Change Alerts Strip */}
                {hasUnread && (
                  <div className="px-4 py-2.5 bg-rose-50/90 border-b border-rose-200 space-y-2">
                    {sessionUnread.length > 1 && (
                      <div className="flex items-center justify-between gap-2 pb-1 border-b border-rose-200/70">
                        <span className="text-[11px] font-bold text-rose-900">
                          本日期有 {sessionUnread.length} 筆待確認異動
                        </span>
                        <button
                          type="button"
                          disabled={busyReadKey === `sess_${sess.id}` || busyReadKey === 'all'}
                          onClick={() =>
                            void handleMarkChangesRead(
                              sessionUnread.map((c) => c.id),
                              `sess_${sess.id}`,
                              true
                            )
                          }
                          className="min-h-[30px] px-2.5 text-[11px] font-semibold text-white bg-rose-700 hover:bg-rose-800 disabled:opacity-50 rounded-lg inline-flex items-center gap-1 cursor-pointer"
                        >
                          <CheckCheck className="w-3 h-3" />
                          本日期全部已讀
                        </button>
                      </div>
                    )}

                    <ul className="space-y-1.5">
                      {sessionUnread.map((chg) => {
                        const meta = getChangeMetaForSession(chg, sess.id);
                        const isBusy =
                          busyReadKey === chg.id ||
                          busyReadKey === `sess_${sess.id}` ||
                          busyReadKey === 'all';
                        return (
                          <li
                            key={`${sess.id}_${chg.id}`}
                            className="flex items-center justify-between gap-2 bg-white/95 border border-rose-200/80 rounded-xl px-3 py-2"
                          >
                            <div className="min-w-0 space-y-0.5">
                              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                                <span
                                  className={`px-1.5 py-0.5 rounded-md text-[11px] font-bold shrink-0 ${meta.badgeClass}`}
                                >
                                  {meta.label}
                                </span>
                                <span className="font-bold text-slate-950 truncate">
                                  {chg.coachName}
                                </span>
                                <span className="text-[11px] font-mono tabular-nums text-slate-400">
                                  {formatTimestampZh(chg.createdAt)}
                                </span>
                              </div>
                              <div className="text-xs text-slate-600 leading-snug">
                                {meta.description}
                              </div>
                            </div>

                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleMarkChangesRead([chg.id], chg.id, true)}
                              className="min-h-[34px] px-2.5 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 disabled:opacity-50 rounded-lg inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                            >
                              <Check className="w-3.5 h-3.5" />
                              已讀確認
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                )}

                <div className="px-4 py-2 flex-1">
                  {sessRegs.length === 0 ? (
                    <div className="py-4 text-xs text-slate-400 text-center">
                      {hasSearch ? '查無符合姓名' : '尚無人報名'}
                    </div>
                  ) : (
                    <ul className="divide-y divide-slate-100">
                      {sessRegs.map((reg, idx) => {
                        const isEditing = editingRegId === reg.id;
                        const rowUnreadChange = !reg.registeredByAdmin
                          ? unreadHighlightByRegKey.get(`${sess.id}_${reg.coachUid}`)
                          : undefined;
                        const rowUnreadMeta = rowUnreadChange
                          ? getChangeMetaForSession(rowUnreadChange, sess.id)
                          : null;

                        return (
                          <li
                            key={reg.id}
                            className={`py-2.5 text-sm ${
                              rowUnreadMeta && !isEditing
                                ? 'bg-amber-50/75 -mx-2 px-2 rounded-xl my-0.5'
                                : ''
                            }`}
                          >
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
                                <div className="min-w-0 flex items-center gap-2">
                                  <span className="text-xs font-mono tabular-nums text-slate-400 w-5 shrink-0">
                                    {String(idx + 1).padStart(2, '0')}
                                  </span>
                                  <span className="font-semibold text-slate-900 truncate">
                                    {reg.coachName}
                                  </span>
                                  {rowUnreadMeta && (
                                    <span
                                      className={`px-1.5 py-0.5 rounded text-[10px] font-bold shrink-0 ${rowUnreadMeta.badgeClass}`}
                                    >
                                      {rowUnreadMeta.label}
                                    </span>
                                  )}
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

      {/* Collapsible Confirmed Change History */}
      {readChanges.length > 0 && (
        <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <button
            type="button"
            onClick={() => setShowReadHistory((prev) => !prev)}
            className="w-full px-4 py-3 flex items-center justify-between gap-2 text-left hover:bg-slate-50 transition-colors cursor-pointer"
          >
            <span className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700">
              <History className="w-4 h-4 text-slate-400" />
              已確認異動紀錄（最近 {readChanges.length} 筆）
            </span>
            {showReadHistory ? (
              <ChevronUp className="w-4 h-4 text-slate-400" />
            ) : (
              <ChevronDown className="w-4 h-4 text-slate-400" />
            )}
          </button>

          {showReadHistory && (
            <ul className="border-t border-slate-100 divide-y divide-slate-100">
              {readChanges.map((chg) => {
                const meta = getChangeMetaForSession(chg);
                const dateLabel = `${formatDateSlash(chg.sessionDate)}(${formatWeekdayShortZh(chg.sessionDate)})`;
                return (
                  <li
                    key={chg.id}
                    className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-semibold opacity-80 ${meta.badgeClass}`}
                        >
                          {meta.label}
                        </span>
                        <span className="font-mono tabular-nums font-semibold text-slate-700">
                          {dateLabel}
                        </span>
                        <span className="font-semibold text-slate-900">{chg.coachName}</span>
                        <span className="text-slate-500">{meta.description}</span>
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {formatTimestampZh(chg.createdAt)} · 已由 {chg.readByName || '工作人員'} 確認
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={busyReadKey === chg.id}
                      onClick={() => void handleMarkChangesRead([chg.id], chg.id, false)}
                      className="min-h-[32px] px-2.5 text-[11px] font-medium text-slate-600 hover:text-slate-900 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-lg inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                      標回未讀
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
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
