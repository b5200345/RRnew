import { useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  CalendarPlus,
  Clock,
  Edit3,
  Lock,
  Moon,
  Plus,
  RotateCcw,
  Sun,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import type { PublicSetting, Registration, RosterChange, RRSession } from '../types';
import {
  BLUEPRINT_LIMITS,
  BOOTSTRAPPED_ADMIN_EMAIL,
  formatDateSlash,
  formatWeekdayShortZh,
} from '../types';
import type { SessionFormInput } from '../services/firestoreService';
import {
  createRRSession,
  deleteSessionAndRegistrations,
  saveStaffEmailsSetting,
  seedAnnualRRSessions,
  toggleSessionClosed,
  updateRRSession,
} from '../services/firestoreService';
import { getSessionCardTheme } from '../utils/sessionTheme';

interface SessionManagerViewProps {
  adminUid: string;
  isBootstrappedAdmin: boolean;
  settings: PublicSetting;
  staffEmails: string[];
  sessions: RRSession[];
  registrations: Registration[];
  rosterChanges?: RosterChange[];
  onNotify: (message: string, type?: 'success' | 'error') => void;
  onStaffEmailsUpdated: (emails: string[]) => void;
}

const EMPTY_FORM: SessionFormInput = {
  title: '年度RR更新',
  sessionDate: '2027-03-14',
  startTime: '13:00',
  endTime: '17:00',
  location: '年度RR更新',
  capacity: 6,
  status: 'open',
  isPublished: true,
  notes: '',
};

export function SessionManagerView({
  adminUid,
  isBootstrappedAdmin,
  settings,
  staffEmails,
  sessions,
  registrations,
  rosterChanges = [],
  onNotify,
  onStaffEmailsUpdated,
}: SessionManagerViewProps) {
  const [sheetOpen, setSheetOpen] = useState(false);
  const [editingSession, setEditingSession] = useState<RRSession | null>(null);
  const [form, setForm] = useState<SessionFormInput>(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [seeding, setSeeding] = useState(false);

  // Compact staff email access list
  const [emailList, setEmailList] = useState<string[]>(staffEmails);
  const [newEmail, setNewEmail] = useState('');
  const [savingStaff, setSavingStaff] = useState(false);

  useEffect(() => {
    setEmailList(staffEmails);
  }, [staffEmails]);

  const sortedSessions = useMemo(() => {
    return [...sessions].sort((a, b) =>
      `${a.sessionDate}_${a.startTime}`.localeCompare(`${b.sessionDate}_${b.startTime}`)
    );
  }, [sessions]);

  const openCreate = () => {
    setEditingSession(null);
    setForm({ ...EMPTY_FORM });
    setSheetOpen(true);
  };

  const openEdit = (sess: RRSession) => {
    setEditingSession(sess);
    setForm({
      title: sess.title,
      sessionDate: sess.sessionDate,
      startTime: sess.startTime,
      endTime: sess.endTime,
      location: sess.location || '年度RR更新',
      capacity: sess.capacity,
      status: sess.status,
      isPublished: sess.isPublished,
      notes: sess.notes,
    });
    setSheetOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (editingSession) {
        const related = registrations.filter((r) => r.sessionId === editingSession.id);
        await updateRRSession(editingSession, form, related);
        onNotify('已更新時段設定。', 'success');
      } else {
        await createRRSession(form, adminUid, settings.staffUids || []);
        onNotify('已新增更新時段。', 'success');
      }
      setSheetOpen(false);
    } catch (error) {
      onNotify(error instanceof Error ? error.message : '儲存失敗。', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleClosed = async (sess: RRSession) => {
    try {
      await toggleSessionClosed(sess);
      onNotify(sess.status === 'closed' ? '已重新開放此時段。' : '已截止此時段報名。', 'success');
    } catch (error) {
      onNotify(error instanceof Error ? error.message : '更新失敗。', 'error');
    }
  };

  const handleDelete = async (sess: RRSession) => {
    try {
      const related = registrations.filter((r) => r.sessionId === sess.id);
      await deleteSessionAndRegistrations(sess.id, related);
      setConfirmDeleteId(null);
      onNotify('已刪除此時段與關聯名單。', 'success');
    } catch (error) {
      onNotify(error instanceof Error ? error.message : '刪除失敗。', 'error');
    }
  };

  const handleSyncPresets = async () => {
    setSeeding(true);
    try {
      const legacySeeds = sessions.filter((s) => s.id.startsWith('rr_seed_'));
      const existingIds = new Set(sessions.map((s) => s.id));
      const added = await seedAnnualRRSessions(
        adminUid,
        settings.staffUids || [],
        existingIds,
        legacySeeds,
        registrations
      );
      onNotify(
        added > 0 || legacySeeds.length > 0
          ? '已同步為年度 RR 更新 7 個正式時段。'
          : '全部 7 個年度 RR 更新時段皆已就緒。',
        'success'
      );
    } catch (error) {
      onNotify(error instanceof Error ? error.message : '同步預設時段失敗。', 'error');
    } finally {
      setSeeding(false);
    }
  };

  const handleAddStaffEmail = async () => {
    const clean = newEmail.trim().toLowerCase();
    if (!clean || !clean.includes('@')) {
      onNotify('請輸入有效的 Google Email。', 'error');
      return;
    }
    if (clean === BOOTSTRAPPED_ADMIN_EMAIL || emailList.includes(clean)) {
      onNotify('此帳號已在工作人員名單中。', 'error');
      return;
    }
    const next = [...emailList, clean].slice(0, BLUEPRINT_LIMITS.maxStaffCount);
    setSavingStaff(true);
    try {
      await saveStaffEmailsSetting(next, adminUid, {
        isBootstrappedAdmin,
        currentPublic: settings,
        sessions,
        registrations,
        rosterChanges,
      });
      setEmailList(next);
      onStaffEmailsUpdated(next);
      setNewEmail('');
      onNotify(`已授權 ${clean} 查看完整名單與匯出。`, 'success');
    } catch (error) {
      onNotify(error instanceof Error ? error.message : '新增權限失敗。', 'error');
    } finally {
      setSavingStaff(false);
    }
  };

  const handleRemoveStaffEmail = async (target: string) => {
    const next = emailList.filter((e) => e !== target);
    setSavingStaff(true);
    try {
      await saveStaffEmailsSetting(next, adminUid, {
        isBootstrappedAdmin,
        currentPublic: settings,
        sessions,
        registrations,
        rosterChanges,
      });
      setEmailList(next);
      onStaffEmailsUpdated(next);
      onNotify(`已移除 ${target} 的工作人員權限。`, 'success');
    } catch (error) {
      onNotify(error instanceof Error ? error.message : '移除失敗。', 'error');
    } finally {
      setSavingStaff(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Top Action Row */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <button
          type="button"
          onClick={openCreate}
          className="flex-1 sm:flex-none min-h-[44px] px-4 text-sm font-semibold text-white bg-amber-700 hover:bg-amber-800 rounded-xl flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
        >
          <CalendarPlus className="w-4 h-4" />
          新增時段
        </button>
        <button
          type="button"
          disabled={seeding}
          onClick={handleSyncPresets}
          className="flex-1 sm:flex-none min-h-[44px] px-4 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-xl flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          {seeding ? '載入中…' : '補齊 7 個預設時段'}
        </button>
      </div>

      {/* Color-Coded Session Management Cards */}
      {sortedSessions.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center text-sm text-slate-500">
          目前沒有任何時段，請點擊「補齊 7 個預設時段」或「新增時段」。
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {sortedSessions.map((sess) => {
            const remaining = Math.max(0, sess.capacity - sess.bookedCount);
            const isClosed = sess.status === 'closed';
            const isFull = remaining === 0 || sess.status === 'full';
            const theme = getSessionCardTheme(sess);

            return (
              <div
                key={sess.id}
                className={`bg-white border rounded-2xl overflow-hidden ${theme.cardBorder}`}
              >
                <div
                  className={`px-4 py-3 border-b flex items-start justify-between gap-2 ${theme.headerBg}`}
                >
                  <div className="min-w-0 space-y-1">
                    <h3
                      className={`flex items-center gap-1.5 text-base sm:text-lg font-extrabold font-mono tabular-nums tracking-tight leading-snug ${theme.dateText}`}
                    >
                      <Calendar className={`w-4 h-4 shrink-0 ${theme.dateIcon}`} />
                      <span>
                        {formatDateSlash(sess.sessionDate)}({formatWeekdayShortZh(sess.sessionDate)})
                      </span>
                    </h3>
                    <div
                      className={`flex items-center gap-1.5 text-sm sm:text-base font-extrabold font-mono tabular-nums leading-snug ${theme.timeText}`}
                    >
                      <Clock className={`w-3.5 h-3.5 shrink-0 ${theme.timeIcon}`} />
                      <span>
                        {sess.startTime}-{sess.endTime}
                      </span>
                    </div>
                  </div>
                  <span
                    className={`inline-flex items-center gap-1 text-xs font-bold whitespace-nowrap pt-0.5 ${theme.periodText}`}
                  >
                    {theme.period === 'evening' ? (
                      <Moon className="w-3.5 h-3.5 shrink-0" />
                    ) : (
                      <Sun className="w-3.5 h-3.5 shrink-0" />
                    )}
                    {theme.periodLabel}
                  </span>
                </div>

                <div className="px-4 py-2.5 flex items-center justify-between gap-3">
                  <div className="text-xs font-mono tabular-nums text-slate-600 flex flex-wrap items-center gap-x-2">
                    <span>
                      已報 {sess.bookedCount}/{sess.capacity}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className={`font-bold ${theme.statusText}`}>
                      {isClosed ? '已截止' : isFull ? '已滿' : `剩 ${remaining}`}
                    </span>
                  </div>

                  {confirmDeleteId === sess.id ? (
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleDelete(sess)}
                        className="min-h-[36px] px-2.5 text-xs font-semibold text-white bg-rose-600 rounded-lg cursor-pointer"
                      >
                        確認刪除
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="min-h-[36px] px-2 text-xs text-slate-500 cursor-pointer"
                      >
                        取消
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => openEdit(sess)}
                        className="min-w-[40px] min-h-[40px] flex items-center justify-center text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-xl cursor-pointer"
                        aria-label="編輯時段"
                      >
                        <Edit3 className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToggleClosed(sess)}
                        className="min-w-[40px] min-h-[40px] flex items-center justify-center text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-xl cursor-pointer"
                        aria-label={sess.status === 'closed' ? '重新開放' : '截止報名'}
                      >
                        {sess.status === 'closed' ? (
                          <Unlock className="w-4 h-4 text-emerald-700" />
                        ) : (
                          <Lock className="w-4 h-4" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(sess.id)}
                        className="min-w-[40px] min-h-[40px] flex items-center justify-center text-slate-400 hover:text-rose-700 hover:bg-rose-50 rounded-xl cursor-pointer"
                        aria-label="刪除時段"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Compact Staff Access Section */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-3">
        <div>
          <h3 className="text-sm font-bold text-slate-900">其他工作人員權限</h3>
          <p className="text-xs text-slate-500 mt-0.5">
            加入其他工作人員的 Google 信箱，即可一同查看名單與匯出（教練看不到他人姓名）
          </p>
        </div>

        <div className="flex gap-2">
          <input
            type="email"
            value={newEmail}
            onChange={(e) => setNewEmail(e.target.value)}
            placeholder="輸入工作人員 Gmail"
            className="flex-1 min-h-[44px] px-3.5 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:ring-2 focus:ring-sky-600"
          />
          <button
            type="button"
            disabled={savingStaff}
            onClick={handleAddStaffEmail}
            className="min-h-[44px] px-4 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-60 rounded-xl flex items-center gap-1 whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            加入
          </button>
        </div>

        {emailList.length > 0 && (
          <ul className="divide-y divide-slate-100 pt-1">
            {emailList.map((email) => (
              <li key={email} className="py-2 flex items-center justify-between gap-2 text-xs">
                <span className="font-mono text-slate-700 truncate">{email}</span>
                <button
                  type="button"
                  disabled={savingStaff}
                  onClick={() => handleRemoveStaffEmail(email)}
                  className="text-red-600 hover:underline px-2 py-1 cursor-pointer"
                >
                  移除
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* Create / Edit Bottom Sheet */}
      {sheetOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-end sm:items-center justify-center sm:p-4"
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget && !saving) setSheetOpen(false);
          }}
        >
          <div className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl border border-slate-200 overflow-hidden shadow-xl">
            <div className="sm:hidden pt-3 pb-1 flex justify-center">
              <div className="w-10 h-1.5 bg-slate-300 rounded-full" />
            </div>
            <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                {editingSession ? '修改時段與人數上限' : '新增 RR 更新時段'}
              </h3>
              <button
                type="button"
                onClick={() => setSheetOpen(false)}
                className="min-w-[44px] min-h-[44px] -mr-2 flex items-center justify-center text-slate-400 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1.5">日期</label>
                <input
                  type="date"
                  required
                  value={form.sessionDate}
                  onChange={(e) => setForm((f) => ({ ...f, sessionDate: e.target.value }))}
                  className="w-full min-h-[44px] px-3.5 text-sm font-mono border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-sky-600"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1.5">
                    開始時間
                  </label>
                  <input
                    type="time"
                    required
                    value={form.startTime}
                    onChange={(e) => setForm((f) => ({ ...f, startTime: e.target.value }))}
                    className="w-full min-h-[44px] px-3.5 text-sm font-mono border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-sky-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1.5">
                    結束時間
                  </label>
                  <input
                    type="time"
                    required
                    value={form.endTime}
                    onChange={(e) => setForm((f) => ({ ...f, endTime: e.target.value }))}
                    className="w-full min-h-[44px] px-3.5 text-sm font-mono border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-sky-600"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1.5">
                  人數上限（人）
                </label>
                <input
                  type="number"
                  required
                  min={editingSession ? Math.max(1, editingSession.bookedCount) : 1}
                  max={BLUEPRINT_LIMITS.maxCapacity}
                  value={form.capacity}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, capacity: Number(e.target.value) || 1 }))
                  }
                  className="w-full min-h-[44px] px-3.5 text-base font-mono tabular-nums border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-sky-600"
                />
              </div>

              <button
                type="submit"
                disabled={saving}
                className="w-full min-h-[48px] text-sm font-semibold text-white bg-sky-700 hover:bg-sky-800 disabled:opacity-60 rounded-xl cursor-pointer"
              >
                {saving ? '儲存中…' : editingSession ? '儲存變更' : '建立時段'}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
