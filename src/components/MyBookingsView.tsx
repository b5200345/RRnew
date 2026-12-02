import { useMemo, useState } from 'react';
import { Calendar, Check, Clock, Edit3, Moon, Sun, Trash2, X } from 'lucide-react';
import type { Registration, RRSession } from '../types';
import {
  BLUEPRINT_LIMITS,
  formatDateSlash,
  formatWeekdayShortZh,
} from '../types';
import {
  cancelBookingAtomic,
  updateOwnRegistrationDetails,
} from '../services/firestoreService';
import { getPeriodLabel, getSessionPeriod } from '../utils/sessionTheme';

interface MyBookingsViewProps {
  userUid: string;
  sessions: RRSession[];
  myRegistrations: Registration[];
  onNotify: (message: string, type?: 'success' | 'error') => void;
  onGoToBooking: () => void;
}

export function MyBookingsView({
  userUid,
  sessions,
  myRegistrations,
  onNotify,
  onGoToBooking,
}: MyBookingsViewProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmCancelId, setConfirmCancelId] = useState<string | null>(null);

  const sessionMap = useMemo(() => {
    const map = new Map<string, RRSession>();
    for (const s of sessions) map.set(s.id, s);
    return map;
  }, [sessions]);

  const ownBookings = useMemo(() => {
    return myRegistrations
      .filter((r) => !r.registeredByAdmin)
      .sort((a, b) => a.sessionDate.localeCompare(b.sessionDate));
  }, [myRegistrations]);

  const handleSave = async (regId: string) => {
    setBusyId(regId);
    try {
      await updateOwnRegistrationDetails(regId, editName, editNotes);
      setEditingId(null);
      onNotify('已更新報名資訊。', 'success');
    } catch (error) {
      onNotify(error instanceof Error ? error.message : '更新失敗。', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleCancel = async (sessionId: string) => {
    setBusyId(sessionId);
    try {
      await cancelBookingAtomic(sessionId, userUid);
      setConfirmCancelId(null);
      onNotify('已取消報名並釋出名額。', 'success');
    } catch (error) {
      onNotify(error instanceof Error ? error.message : '取消失敗。', 'error');
    } finally {
      setBusyId(null);
    }
  };

  if (ownBookings.length === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center space-y-4">
        <div className="space-y-1">
          <p className="text-base font-semibold text-slate-900">尚未報名任何時段</p>
          <p className="text-xs text-slate-500">前往選擇日期即可查看剩餘名額並報名</p>
        </div>
        <button
          type="button"
          onClick={onGoToBooking}
          className="min-h-[44px] px-5 text-sm font-semibold text-white bg-sky-700 hover:bg-sky-800 rounded-xl cursor-pointer"
        >
          去選更新日期
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="bg-emerald-50/75 border border-emerald-200/80 rounded-2xl px-4 py-3 flex items-center justify-between gap-3 text-xs text-emerald-900">
        <span>每人限選 1 個時段，如需改期請回到「選擇日期」直接點選「改選」。</span>
        <button
          type="button"
          onClick={onGoToBooking}
          className="text-emerald-800 font-bold underline whitespace-nowrap shrink-0 cursor-pointer"
        >
          去改期
        </button>
      </div>
      {ownBookings.map((reg) => {
        const sess = sessionMap.get(reg.sessionId);
        const isClosed = sess?.status === 'closed';
        const isEditing = editingId === reg.id;
        const period = sess ? getSessionPeriod(sess.startTime) : null;

        return (
          <div
            key={reg.id}
            className="bg-white border border-emerald-200 rounded-2xl overflow-hidden"
          >
            {/* Prominent Date & Time Header */}
            <div className="bg-emerald-50/85 border-b border-emerald-200/80 px-5 py-3.5 flex items-start justify-between gap-3">
              <div className="min-w-0 space-y-1">
                <h3 className="flex items-center gap-2 text-lg sm:text-xl font-extrabold font-mono tabular-nums tracking-tight text-slate-950 leading-snug">
                  <Calendar className="w-4 h-4 text-emerald-700 shrink-0" />
                  <span>
                    {formatDateSlash(reg.sessionDate)}({formatWeekdayShortZh(reg.sessionDate)})
                  </span>
                </h3>
                {sess && (
                  <div className="flex items-center gap-1.5 text-base font-extrabold font-mono tabular-nums text-emerald-900">
                    <Clock className="w-4 h-4 text-emerald-700 shrink-0" />
                    <span>
                      {sess.startTime}-{sess.endTime}
                    </span>
                    {period && (
                      <>
                        <span aria-hidden="true" className="opacity-35 text-xs">
                          ·
                        </span>
                        <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-800">
                          {period === 'evening' ? (
                            <Moon className="w-3.5 h-3.5" />
                          ) : (
                            <Sun className="w-3.5 h-3.5" />
                          )}
                          {getPeriodLabel(period)}
                        </span>
                      </>
                    )}
                  </div>
                )}
              </div>
              <span className="text-xs font-bold text-emerald-800 whitespace-nowrap pt-1">
                已報名
              </span>
            </div>

            <div className="p-5 space-y-4">
              <div className="space-y-1">
                <div className="text-sm text-slate-700">
                  報名姓名：
                  <span className="font-semibold text-slate-900">{reg.coachName}</span>
                </div>
                {reg.notes && !isEditing && (
                  <div className="text-xs text-slate-500">備註：{reg.notes}</div>
                )}
              </div>

            {isEditing ? (
              <div className="pt-3 border-t border-slate-100 space-y-3">
                <input
                  type="text"
                  maxLength={BLUEPRINT_LIMITS.coachNameMaxLength}
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  placeholder="教練姓名"
                  className="w-full min-h-[44px] px-3.5 text-sm border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-sky-600"
                />
                <input
                  type="text"
                  maxLength={BLUEPRINT_LIMITS.regNotesMaxLength}
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  placeholder="備註（選填）"
                  className="w-full min-h-[44px] px-3.5 text-sm border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-sky-600"
                />
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setEditingId(null)}
                    className="min-h-[44px] text-sm font-medium text-slate-600 bg-slate-100 rounded-xl flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                    取消
                  </button>
                  <button
                    type="button"
                    disabled={busyId === reg.id}
                    onClick={() => handleSave(reg.id)}
                    className="min-h-[44px] text-sm font-semibold text-white bg-sky-700 hover:bg-sky-800 rounded-xl flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <Check className="w-4 h-4" />
                    儲存
                  </button>
                </div>
              </div>
            ) : (
              <div className="pt-3 border-t border-slate-100 flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setEditingId(reg.id);
                    setEditName(reg.coachName);
                    setEditNotes(reg.notes);
                  }}
                  className="flex-1 min-h-[44px] text-xs font-semibold text-slate-700 bg-slate-50 border border-slate-200 hover:bg-slate-100 rounded-xl flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  修改姓名/備註
                </button>

                {!isClosed && (
                  confirmCancelId === reg.sessionId ? (
                    <div className="flex-1 grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        disabled={busyId === reg.sessionId}
                        onClick={() => handleCancel(reg.sessionId)}
                        className="min-h-[44px] text-xs font-semibold text-white bg-red-600 hover:bg-red-700 rounded-xl cursor-pointer"
                      >
                        確認取消
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmCancelId(null)}
                        className="min-h-[44px] text-xs font-medium text-slate-600 bg-slate-100 rounded-xl cursor-pointer"
                      >
                        返回
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmCancelId(reg.sessionId)}
                      className="flex-1 min-h-[44px] text-xs font-semibold text-red-700 bg-white border border-red-200 hover:bg-red-50 rounded-xl flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      取消報名
                    </button>
                  )
                )}
              </div>
            )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
