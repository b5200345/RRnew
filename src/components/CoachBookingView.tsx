import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeftRight, Calendar, Check, Clock, Minus, Plus } from 'lucide-react';
import type { BranchId, PublicSetting, Registration, RRSession } from '../types';
import {
  BLUEPRINT_LIMITS,
  formatDateSlash,
  formatWeekdayShortZh,
} from '../types';
import {
  bookSessionAtomic,
  cancelBookingAtomic,
  seedAnnualRRSessions,
  switchBookingAtomic,
  updateOwnRegistrationDetails,
  updateUserProfile,
} from '../services/firestoreService';

interface CoachBookingViewProps {
  userUid: string;
  userEmail: string;
  defaultCoachName: string;
  defaultBranch: BranchId;
  isStaff: boolean;
  settings: PublicSetting;
  sessions: RRSession[];
  myRegistrations: Registration[];
  loading: boolean;
  onNotify: (message: string, type?: 'success' | 'error') => void;
}

export function CoachBookingView({
  userUid,
  userEmail,
  defaultCoachName,
  isStaff,
  settings,
  sessions,
  myRegistrations,
  loading,
  onNotify,
}: CoachBookingViewProps) {
  const [coachName, setCoachName] = useState<string>(defaultCoachName);
  const [busySessionId, setBusySessionId] = useState<string | null>(null);
  const [savingName, setSavingName] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const nameInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (defaultCoachName) {
      setCoachName(defaultCoachName);
    }
  }, [defaultCoachName]);

  const visibleSessions = useMemo(() => {
    return sessions
      .filter((s) => s.isPublished)
      .sort((a, b) =>
        `${a.sessionDate}_${a.startTime}`.localeCompare(`${b.sessionDate}_${b.startTime}`)
      );
  }, [sessions]);

  const ownRegistrations = useMemo(() => {
    return myRegistrations
      .filter((r) => !r.registeredByAdmin)
      .sort((a, b) => a.sessionDate.localeCompare(b.sessionDate));
  }, [myRegistrations]);

  const myRegBySessionId = useMemo(() => {
    const map = new Map<string, Registration>();
    for (const r of ownRegistrations) {
      map.set(r.sessionId, r);
    }
    return map;
  }, [ownRegistrations]);

  // Primary active booking (1 per coach)
  const primaryBooking = ownRegistrations[0] || null;
  const primarySession = primaryBooking
    ? visibleSessions.find((s) => s.id === primaryBooking.sessionId) || null
    : null;
  const isPrimaryLocked = primarySession?.status === 'closed';

  const totalRemaining = useMemo(() => {
    return visibleSessions.reduce((acc, s) => {
      if (s.status === 'closed') return acc;
      return acc + Math.max(0, s.capacity - s.bookedCount);
    }, 0);
  }, [visibleSessions]);

  const hasUnsavedNameChange = Boolean(
    primaryBooking && coachName.trim() && coachName.trim() !== primaryBooking.coachName
  );

  const handleSaveName = async () => {
    const cleanName = coachName.trim();
    if (!cleanName) {
      onNotify('請輸入您的姓名。', 'error');
      return;
    }
    setSavingName(true);
    try {
      await updateUserProfile(userUid, cleanName, 'branch_a');
      if (primaryBooking) {
        await updateOwnRegistrationDetails(primaryBooking.id, cleanName, primaryBooking.notes);
      }
      onNotify('已更新您的報名姓名。', 'success');
    } catch (error) {
      onNotify(error instanceof Error ? error.message : '更新姓名失敗。', 'error');
    } finally {
      setSavingName(false);
    }
  };

  const handlePlusOrSwitch = async (targetSession: RRSession) => {
    const cleanName = coachName.trim();
    if (!cleanName) {
      onNotify('請先在上方輸入您的姓名，再點選 +1 報名。', 'error');
      nameInputRef.current?.focus();
      return;
    }

    setBusySessionId(targetSession.id);
    try {
      if (primaryBooking) {
        if (isPrimaryLocked) {
          onNotify('您原報名的時段已截止鎖定，如需更改請聯繫工作人員。', 'error');
          return;
        }
        await switchBookingAtomic(primaryBooking.sessionId, {
          sessionId: targetSession.id,
          coachUid: userUid,
          coachName: cleanName,
          coachEmail: userEmail,
          branch: 'branch_a',
          branchLabel: '教練',
          notes: primaryBooking.notes || '',
        });
        onNotify(
          `已改選 ${formatDateSlash(targetSession.sessionDate)}(${formatWeekdayShortZh(targetSession.sessionDate)})，原場次名額已自動補回。`,
          'success'
        );
      } else {
        await bookSessionAtomic({
          sessionId: targetSession.id,
          coachUid: userUid,
          coachName: cleanName,
          coachEmail: userEmail,
          branch: 'branch_a',
          branchLabel: '教練',
          notes: '',
        });
        onNotify(
          `已 +1 報名 ${formatDateSlash(targetSession.sessionDate)}(${formatWeekdayShortZh(targetSession.sessionDate)})，剩餘名額已同步更新。`,
          'success'
        );
      }

      if (cleanName !== defaultCoachName) {
        await updateUserProfile(userUid, cleanName, 'branch_a').catch(() => {});
      }
    } catch (error) {
      onNotify(error instanceof Error ? error.message : '操作失敗，請再試一次。', 'error');
    } finally {
      setBusySessionId(null);
    }
  };

  const handleMinusCancel = async (sessionId: string, sessionDate: string) => {
    setBusySessionId(sessionId);
    try {
      await cancelBookingAtomic(sessionId, userUid);
      onNotify(
        `已 -1 取消 ${formatDateSlash(sessionDate)}(${formatWeekdayShortZh(sessionDate)})，名額已即時釋出。`,
        'success'
      );
    } catch (error) {
      onNotify(error instanceof Error ? error.message : '取消失敗，請再試一次。', 'error');
    } finally {
      setBusySessionId(null);
    }
  };

  const handleSeed = async () => {
    setSeeding(true);
    try {
      await seedAnnualRRSessions(userUid, settings.staffUids || []);
      onNotify('已載入年度 RR 更新 7 個時段。', 'success');
    } catch (error) {
      onNotify(error instanceof Error ? error.message : '載入失敗。', 'error');
    } finally {
      setSeeding(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Compact Header & Coach Name Bar */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-3.5">
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-0.5">
            <h2 className="text-base font-bold text-slate-900">年度 RR 更新</h2>
            <p className="text-xs text-slate-500">
              每人限選 1 個時段，臨時有事可直接點「-1 取消」或「改選」
            </p>
          </div>
          <div className="text-right font-mono tabular-nums shrink-0">
            <div className="text-[11px] text-slate-500">總剩餘</div>
            <div className="text-base font-bold text-sky-700 leading-tight">
              {totalRemaining}
            </div>
          </div>
        </div>

        {/* Inline Coach Name Input */}
        <div className="flex items-center gap-2">
          <label htmlFor="quick-coach-name" className="text-xs font-semibold text-slate-600 whitespace-nowrap shrink-0">
            教練姓名
          </label>
          <input
            ref={nameInputRef}
            id="quick-coach-name"
            type="text"
            maxLength={BLUEPRINT_LIMITS.coachNameMaxLength}
            value={coachName}
            onChange={(e) => setCoachName(e.target.value)}
            placeholder="請輸入您的姓名"
            className="flex-1 min-w-0 min-h-[44px] px-3.5 text-sm bg-slate-50 border border-slate-200 rounded-xl text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-sky-600"
          />
          {hasUnsavedNameChange && (
            <button
              type="button"
              disabled={savingName}
              onClick={handleSaveName}
              className="min-h-[44px] px-3.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-60 rounded-xl whitespace-nowrap shrink-0 cursor-pointer"
            >
              {savingName ? '儲存中' : '更新姓名'}
            </button>
          )}
        </div>

        {/* Current Selection Status Line */}
        {primaryBooking && (
          <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-3">
            <div className="min-w-0 space-y-0.5">
              <div className="text-[11px] font-semibold text-sky-700">目前選擇時段</div>
              <div className="flex flex-wrap items-baseline gap-x-2 font-mono tabular-nums">
                <span className="text-base font-extrabold text-slate-950">
                  {formatDateSlash(primaryBooking.sessionDate)}(
                  {formatWeekdayShortZh(primaryBooking.sessionDate)})
                </span>
                {primarySession && (
                  <span className="text-sm font-extrabold text-sky-800">
                    {primarySession.startTime}-{primarySession.endTime}
                  </span>
                )}
              </div>
            </div>
            {!isPrimaryLocked && (
              <button
                type="button"
                disabled={busySessionId !== null}
                onClick={() =>
                  handleMinusCancel(primaryBooking.sessionId, primaryBooking.sessionDate)
                }
                className="text-xs font-semibold text-red-700 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
              >
                取消預約
              </button>
            )}
          </div>
        )}
      </div>

      {/* Direct +1 / -1 / Switch Schedule List */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {[1, 2, 3, 4].map((n) => (
            <div
              key={n}
              className="h-32 bg-white border border-slate-200 rounded-2xl p-4 animate-pulse"
            />
          ))}
        </div>
      ) : visibleSessions.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center space-y-4">
          <p className="text-sm font-medium text-slate-700">目前尚未建立年度 RR 更新時段</p>
          {isStaff && (
            <button
              type="button"
              onClick={handleSeed}
              disabled={seeding}
              className="min-h-[44px] px-5 text-sm font-semibold text-white bg-sky-700 hover:bg-sky-800 rounded-xl cursor-pointer"
            >
              {seeding ? '載入中…' : '一鍵載入年度 RR 7 個時段'}
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {visibleSessions.map((sess) => {
            const remaining = Math.max(0, sess.capacity - sess.bookedCount);
            const isBookedHere = myRegBySessionId.has(sess.id);
            const isClosed = sess.status === 'closed';
            const isFull = remaining === 0 || sess.status === 'full';
            const isLow = !isClosed && !isFull && remaining <= 2;
            const isThisBusy = busySessionId === sess.id;
            const anyBusy = busySessionId !== null;
            const isUnavailable = isClosed || isFull;

            return (
              <div
                key={sess.id}
                className={`bg-white border rounded-2xl overflow-hidden transition-colors ${
                  isBookedHere
                    ? 'border-sky-600 ring-1 ring-sky-600/20'
                    : isUnavailable
                      ? 'border-slate-200 bg-slate-50/50'
                      : 'border-slate-200'
                }`}
              >
                {/* Prominent Date & Time Slot Header */}
                <div
                  className={`px-4 py-3 border-b flex items-start justify-between gap-2 ${
                    isBookedHere
                      ? 'bg-sky-50/85 border-sky-200/80'
                      : isUnavailable
                        ? 'bg-slate-100/70 border-slate-200/70'
                        : 'bg-slate-50/90 border-slate-200/70'
                  }`}
                >
                  <div className="min-w-0 space-y-1">
                    <h3
                      className={`flex items-center gap-2 text-lg sm:text-[19px] font-extrabold font-mono tabular-nums tracking-tight leading-snug ${
                        isUnavailable && !isBookedHere ? 'text-slate-500' : 'text-slate-950'
                      }`}
                    >
                      <Calendar
                        className={`w-4 h-4 shrink-0 ${
                          isBookedHere
                            ? 'text-sky-700'
                            : isUnavailable
                              ? 'text-slate-400'
                              : 'text-sky-700'
                        }`}
                      />
                      <span>
                        {formatDateSlash(sess.sessionDate)}({formatWeekdayShortZh(sess.sessionDate)})
                      </span>
                    </h3>

                    <div
                      className={`flex items-center gap-1.5 text-base font-extrabold font-mono tabular-nums leading-snug ${
                        isUnavailable && !isBookedHere ? 'text-slate-400' : 'text-sky-800'
                      }`}
                    >
                      <Clock
                        className={`w-4 h-4 shrink-0 ${
                          isUnavailable && !isBookedHere ? 'text-slate-400' : 'text-sky-600'
                        }`}
                      />
                      <span>
                        {sess.startTime}-{sess.endTime}
                      </span>
                    </div>
                  </div>

                  {isBookedHere && (
                    <span className="inline-flex items-center gap-1 text-xs font-bold text-sky-700 whitespace-nowrap pt-1 shrink-0">
                      <Check className="w-3.5 h-3.5" />
                      已選
                    </span>
                  )}
                </div>

                {/* Remaining Count & Direct Action Row */}
                <div className="px-4 py-3 flex items-center justify-between gap-3">
                  <div className="flex items-baseline gap-1.5 font-mono tabular-nums">
                    <span
                      className={`text-sm font-bold ${
                        isClosed
                          ? 'text-slate-400'
                          : isFull
                            ? 'text-red-700'
                            : isLow
                              ? 'text-amber-700'
                              : 'text-emerald-700'
                      }`}
                    >
                      {isClosed ? '已截止' : isFull ? '已額滿' : `剩 ${remaining}`}
                    </span>
                    <span className="text-xs text-slate-400">
                      ({sess.bookedCount}/{sess.capacity})
                    </span>
                  </div>

                  {/* Direct +1 / -1 / Switch Touch Button */}
                  <div className="shrink-0">
                    {isBookedHere ? (
                      isClosed ? (
                        <span className="inline-flex items-center justify-center min-h-[44px] px-3.5 text-xs font-medium text-slate-400 bg-slate-100 rounded-xl whitespace-nowrap">
                          已鎖定
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={anyBusy}
                          onClick={() => handleMinusCancel(sess.id, sess.sessionDate)}
                          className="min-h-[44px] px-3.5 text-xs font-semibold text-red-700 bg-red-50 border border-red-200 hover:bg-red-100 active:scale-[0.97] disabled:opacity-50 rounded-xl inline-flex items-center gap-1 whitespace-nowrap transition-all cursor-pointer"
                        >
                          <Minus className="w-3.5 h-3.5" />
                          {isThisBusy ? '處理中…' : '1 取消'}
                        </button>
                      )
                    ) : isClosed ? (
                      <span className="inline-flex items-center justify-center min-h-[44px] px-3.5 text-xs font-medium text-slate-400 bg-slate-100 rounded-xl whitespace-nowrap">
                        已截止
                      </span>
                    ) : isFull ? (
                      <span className="inline-flex items-center justify-center min-h-[44px] px-3.5 text-xs font-medium text-slate-400 bg-slate-100 rounded-xl whitespace-nowrap">
                        已額滿
                      </span>
                    ) : primaryBooking ? (
                      <button
                        type="button"
                        disabled={anyBusy || isPrimaryLocked}
                        onClick={() => handlePlusOrSwitch(sess)}
                        className="min-h-[44px] px-3.5 text-xs font-semibold text-sky-800 bg-sky-50 border border-sky-200 hover:bg-sky-100 active:scale-[0.97] disabled:opacity-50 rounded-xl inline-flex items-center gap-1 whitespace-nowrap transition-all cursor-pointer"
                      >
                        <ArrowLeftRight className="w-3.5 h-3.5" />
                        {isThisBusy ? '改選中…' : '改選'}
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={anyBusy}
                        onClick={() => handlePlusOrSwitch(sess)}
                        className="min-h-[44px] px-4 text-xs font-semibold text-white bg-sky-700 hover:bg-sky-800 active:scale-[0.97] disabled:opacity-50 rounded-xl inline-flex items-center gap-1 whitespace-nowrap transition-all cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        {isThisBusy ? '送出中…' : '1 報名'}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
