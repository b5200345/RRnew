import type { User } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import type {
  BranchId,
  PublicSetting,
  Registration,
  RosterChange,
  RRSession,
  SessionStatus,
  UserProfile,
} from '../types';
import {
  BLUEPRINT_LIMITS,
  BLUEPRINT_PATTERNS,
  clampString,
  DEFAULT_PUBLIC_SETTING,
  formatDateSlash,
  formatWeekdayShortZh,
  PRESET_ANNUAL_RR_SESSIONS,
} from '../types';

function makeSafeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now()}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

function formatSessionTimeRange(startTime: string, endTime: string): string {
  const range = `${startTime}-${endTime}`;
  return BLUEPRINT_PATTERNS.timeRange.test(range) ? range : '00:00-00:00';
}

export async function ensureUserProfile(user: User): Promise<UserProfile> {
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      return snap.data() as UserProfile;
    }
    const fallbackName =
      user.displayName?.trim() || user.email?.split('@')[0] || '教練';
    const payload = {
      uid: user.uid,
      displayName: clampString(fallbackName, BLUEPRINT_LIMITS.displayNameMaxLength) || '教練',
      email: clampString(user.email || '', BLUEPRINT_LIMITS.emailMaxLength),
      defaultBranch: 'branch_a' as BranchId,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(ref, payload);
    return {
      uid: payload.uid,
      displayName: payload.displayName,
      email: payload.email,
      defaultBranch: payload.defaultBranch,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateUserProfile(
  uid: string,
  displayName: string,
  defaultBranch: BranchId
): Promise<void> {
  const path = `users/${uid}`;
  const cleanName = clampString(displayName, BLUEPRINT_LIMITS.displayNameMaxLength);
  if (!cleanName) throw new Error('請輸入教練姓名');

  try {
    await updateDoc(doc(db, 'users', uid), {
      displayName: cleanName,
      defaultBranch,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export interface BookSessionParams {
  sessionId: string;
  coachUid: string;
  coachName: string;
  coachEmail: string;
  branch: BranchId;
  branchLabel: string;
  notes: string;
}

export async function bookSessionAtomic(params: BookSessionParams): Promise<void> {
  const cleanName = clampString(params.coachName, BLUEPRINT_LIMITS.coachNameMaxLength);
  if (!cleanName) throw new Error('請填寫您的姓名再送出');

  const regId = `${params.sessionId}_${params.coachUid}`;
  const sessionRef = doc(db, 'rr_sessions', params.sessionId);
  const regRef = doc(db, 'registrations', regId);
  const publicRef = doc(db, 'settings', 'public');

  try {
    await runTransaction(db, async (tx) => {
      const [sessSnap, regSnap, pubSnap] = await Promise.all([
        tx.get(sessionRef),
        tx.get(regRef),
        tx.get(publicRef),
      ]);

      if (!sessSnap.exists()) {
        throw new Error('找不到此時段，可能已被移除。');
      }
      if (regSnap.exists()) {
        throw new Error('您已報名過此時段囉。');
      }

      const sess = sessSnap.data() as RRSession;
      if (!sess.isPublished || sess.status === 'closed') {
        throw new Error('此時段已截止報名。');
      }
      if (sess.bookedCount >= sess.capacity || sess.status === 'full') {
        throw new Error('此時段剛已額滿，請改選其他日期。');
      }

      const publicStaffUids: string[] = pubSnap.exists()
        ? ((pubSnap.data() as PublicSetting).staffUids || []).slice(
            0,
            BLUEPRINT_LIMITS.maxStaffCount
          )
        : [];

      const nextBooked = sess.bookedCount + 1;
      const nextBranchA =
        params.branch === 'branch_a' ? sess.branchACount + 1 : sess.branchACount;
      const nextBranchB =
        params.branch === 'branch_b' ? sess.branchBCount + 1 : sess.branchBCount;
      const nextStatus: SessionStatus =
        nextBooked >= sess.capacity ? 'full' : 'open';

      tx.set(regRef, {
        id: regId,
        sessionId: params.sessionId,
        sessionDate: sess.sessionDate,
        sessionTitle: sess.title,
        coachUid: params.coachUid,
        coachName: cleanName,
        coachEmail: clampString(params.coachEmail, BLUEPRINT_LIMITS.emailMaxLength),
        branch: params.branch,
        branchLabel:
          clampString(params.branchLabel, BLUEPRINT_LIMITS.branchLabelMaxLength) || '教練',
        notes: clampString(params.notes, BLUEPRINT_LIMITS.regNotesMaxLength),
        registeredByAdmin: false,
        staffUids: publicStaffUids,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      tx.update(sessionRef, {
        bookedCount: nextBooked,
        branchACount: nextBranchA,
        branchBCount: nextBranchB,
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });

      const changeId = makeSafeId('chg');
      tx.set(doc(db, 'roster_changes', changeId), {
        id: changeId,
        eventType: 'booked',
        sessionId: params.sessionId,
        sessionDate: sess.sessionDate,
        sessionTime: formatSessionTimeRange(sess.startTime, sess.endTime),
        previousSessionId: '',
        previousSessionDate: '',
        previousSessionTime: '',
        coachUid: params.coachUid,
        coachName: cleanName,
        detail: clampString('新選擇此場次', BLUEPRINT_LIMITS.changeDetailMaxLength),
        isRead: false,
        readByUid: '',
        readByName: '',
        staffUids: publicStaffUids,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
  } catch (error) {
    if (error instanceof Error && !error.message.toLowerCase().includes('permission')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, `registrations/${regId}`);
  }
}

export async function cancelBookingAtomic(
  sessionId: string,
  coachUid: string
): Promise<void> {
  const regId = `${sessionId}_${coachUid}`;
  const sessionRef = doc(db, 'rr_sessions', sessionId);
  const regRef = doc(db, 'registrations', regId);
  const publicRef = doc(db, 'settings', 'public');

  try {
    await runTransaction(db, async (tx) => {
      const [sessSnap, regSnap, pubSnap] = await Promise.all([
        tx.get(sessionRef),
        tx.get(regRef),
        tx.get(publicRef),
      ]);

      if (!regSnap.exists()) {
        throw new Error('找不到這筆報名紀錄。');
      }
      if (!sessSnap.exists()) {
        throw new Error('此時段已不存在，請聯繫工作人員。');
      }

      const sess = sessSnap.data() as RRSession;
      const reg = regSnap.data() as Registration;

      if (sess.status === 'closed') {
        throw new Error('此時段已截止鎖定，如需取消請聯繫工作人員。');
      }

      const publicStaffUids: string[] = pubSnap.exists()
        ? ((pubSnap.data() as PublicSetting).staffUids || []).slice(
            0,
            BLUEPRINT_LIMITS.maxStaffCount
          )
        : [];

      const nextBooked = Math.max(0, sess.bookedCount - 1);
      const nextBranchA =
        reg.branch === 'branch_a'
          ? Math.max(0, sess.branchACount - 1)
          : sess.branchACount;
      const nextBranchB =
        reg.branch === 'branch_b'
          ? Math.max(0, sess.branchBCount - 1)
          : sess.branchBCount;
      const nextStatus: SessionStatus =
        nextBooked >= sess.capacity ? 'full' : 'open';

      tx.delete(regRef);
      tx.update(sessionRef, {
        bookedCount: nextBooked,
        branchACount: nextBranchA,
        branchBCount: nextBranchB,
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });

      const changeId = makeSafeId('chg');
      tx.set(doc(db, 'roster_changes', changeId), {
        id: changeId,
        eventType: 'cancelled',
        sessionId,
        sessionDate: sess.sessionDate,
        sessionTime: formatSessionTimeRange(sess.startTime, sess.endTime),
        previousSessionId: '',
        previousSessionDate: '',
        previousSessionTime: '',
        coachUid,
        coachName:
          clampString(reg.coachName, BLUEPRINT_LIMITS.coachNameMaxLength) || '教練',
        detail: clampString('已取消此場次報名', BLUEPRINT_LIMITS.changeDetailMaxLength),
        isRead: false,
        readByUid: '',
        readByName: '',
        staffUids: publicStaffUids,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
  } catch (error) {
    if (error instanceof Error && !error.message.toLowerCase().includes('permission')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.DELETE, `registrations/${regId}`);
  }
}

export async function switchBookingAtomic(
  fromSessionId: string,
  params: BookSessionParams
): Promise<void> {
  const cleanName = clampString(params.coachName, BLUEPRINT_LIMITS.coachNameMaxLength);
  if (!cleanName) throw new Error('請填寫您的姓名再進行改期');

  const oldRegId = `${fromSessionId}_${params.coachUid}`;
  const newRegId = `${params.sessionId}_${params.coachUid}`;

  const oldSessionRef = doc(db, 'rr_sessions', fromSessionId);
  const oldRegRef = doc(db, 'registrations', oldRegId);
  const newSessionRef = doc(db, 'rr_sessions', params.sessionId);
  const newRegRef = doc(db, 'registrations', newRegId);
  const publicRef = doc(db, 'settings', 'public');

  try {
    await runTransaction(db, async (tx) => {
      const [oldSessSnap, oldRegSnap, newSessSnap, newRegSnap, pubSnap] =
        await Promise.all([
          tx.get(oldSessionRef),
          tx.get(oldRegRef),
          tx.get(newSessionRef),
          tx.get(newRegRef),
          tx.get(publicRef),
        ]);

      if (!oldRegSnap.exists() || !oldSessSnap.exists()) {
        throw new Error('找不到原本的報名紀錄，請重新整理後再試。');
      }
      if (!newSessSnap.exists()) {
        throw new Error('找不到目標時段。');
      }
      if (newRegSnap.exists()) {
        throw new Error('您已報名過目標時段。');
      }

      const oldSess = oldSessSnap.data() as RRSession;
      const oldReg = oldRegSnap.data() as Registration;
      const newSess = newSessSnap.data() as RRSession;

      if (oldSess.status === 'closed') {
        throw new Error('原時段已截止鎖定，請聯繫工作人員協助改期。');
      }
      if (!newSess.isPublished || newSess.status === 'closed') {
        throw new Error('目標時段已截止。');
      }
      if (newSess.bookedCount >= newSess.capacity || newSess.status === 'full') {
        throw new Error('目標時段剛已額滿，已保留您原本的預約。');
      }

      const publicStaffUids: string[] = pubSnap.exists()
        ? ((pubSnap.data() as PublicSetting).staffUids || []).slice(
            0,
            BLUEPRINT_LIMITS.maxStaffCount
          )
        : [];

      const oldNextBooked = Math.max(0, oldSess.bookedCount - 1);
      const oldNextA =
        oldReg.branch === 'branch_a'
          ? Math.max(0, oldSess.branchACount - 1)
          : oldSess.branchACount;
      const oldNextB =
        oldReg.branch === 'branch_b'
          ? Math.max(0, oldSess.branchBCount - 1)
          : oldSess.branchBCount;

      const newNextBooked = newSess.bookedCount + 1;
      const newNextA =
        params.branch === 'branch_a'
          ? newSess.branchACount + 1
          : newSess.branchACount;
      const newNextB =
        params.branch === 'branch_b'
          ? newSess.branchBCount + 1
          : newSess.branchBCount;

      tx.delete(oldRegRef);
      tx.update(oldSessionRef, {
        bookedCount: oldNextBooked,
        branchACount: oldNextA,
        branchBCount: oldNextB,
        status: oldNextBooked >= oldSess.capacity ? 'full' : 'open',
        updatedAt: serverTimestamp(),
      });

      tx.set(newRegRef, {
        id: newRegId,
        sessionId: params.sessionId,
        sessionDate: newSess.sessionDate,
        sessionTitle: newSess.title,
        coachUid: params.coachUid,
        coachName: cleanName,
        coachEmail: clampString(params.coachEmail, BLUEPRINT_LIMITS.emailMaxLength),
        branch: params.branch,
        branchLabel: clampString(params.branchLabel, BLUEPRINT_LIMITS.branchLabelMaxLength),
        notes: clampString(params.notes, BLUEPRINT_LIMITS.regNotesMaxLength),
        registeredByAdmin: false,
        staffUids: publicStaffUids,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      tx.update(newSessionRef, {
        bookedCount: newNextBooked,
        branchACount: newNextA,
        branchBCount: newNextB,
        status: newNextBooked >= newSess.capacity ? 'full' : 'open',
        updatedAt: serverTimestamp(),
      });

      const oldLabel = `${formatDateSlash(oldSess.sessionDate)}(${formatWeekdayShortZh(oldSess.sessionDate)})`;
      const newLabel = `${formatDateSlash(newSess.sessionDate)}(${formatWeekdayShortZh(newSess.sessionDate)})`;
      const changeId = makeSafeId('chg');
      tx.set(doc(db, 'roster_changes', changeId), {
        id: changeId,
        eventType: 'switched',
        sessionId: params.sessionId,
        sessionDate: newSess.sessionDate,
        sessionTime: formatSessionTimeRange(newSess.startTime, newSess.endTime),
        previousSessionId: fromSessionId,
        previousSessionDate: oldSess.sessionDate,
        previousSessionTime: formatSessionTimeRange(oldSess.startTime, oldSess.endTime),
        coachUid: params.coachUid,
        coachName: cleanName,
        detail: clampString(
          `由 ${oldLabel} 改期至 ${newLabel}`,
          BLUEPRINT_LIMITS.changeDetailMaxLength
        ),
        isRead: false,
        readByUid: '',
        readByName: '',
        staffUids: publicStaffUids,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
  } catch (error) {
    if (error instanceof Error && !error.message.toLowerCase().includes('permission')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, `registrations/${newRegId}`);
  }
}

export async function updateOwnRegistrationDetails(
  regId: string,
  coachName: string,
  notes: string
): Promise<void> {
  const cleanName = clampString(coachName, BLUEPRINT_LIMITS.coachNameMaxLength);
  if (!cleanName) throw new Error('教練姓名不可為空');
  const cleanNotes = clampString(notes, BLUEPRINT_LIMITS.regNotesMaxLength);

  const path = `registrations/${regId}`;
  const regRef = doc(db, 'registrations', regId);
  const publicRef = doc(db, 'settings', 'public');

  try {
    await runTransaction(db, async (tx) => {
      const [regSnap, pubSnap] = await Promise.all([
        tx.get(regRef),
        tx.get(publicRef),
      ]);
      if (!regSnap.exists()) {
        throw new Error('找不到這筆報名紀錄。');
      }
      const existingReg = regSnap.data() as Registration;
      const sessSnap = await tx.get(doc(db, 'rr_sessions', existingReg.sessionId));

      tx.update(regRef, {
        coachName: cleanName,
        notes: cleanNotes,
        updatedAt: serverTimestamp(),
      });

      const nameChanged = cleanName !== existingReg.coachName;
      const notesChanged = cleanNotes !== existingReg.notes;

      if ((nameChanged || notesChanged) && sessSnap.exists()) {
        const sess = sessSnap.data() as RRSession;
        const publicStaffUids: string[] = pubSnap.exists()
          ? ((pubSnap.data() as PublicSetting).staffUids || []).slice(
              0,
              BLUEPRINT_LIMITS.maxStaffCount
            )
          : [];
        const parts: string[] = [];
        if (nameChanged) parts.push(`姓名由「${existingReg.coachName}」改為「${cleanName}」`);
        if (notesChanged) parts.push(cleanNotes ? `更新備註：${cleanNotes}` : '清除備註');

        const changeId = makeSafeId('chg');
        tx.set(doc(db, 'roster_changes', changeId), {
          id: changeId,
          eventType: 'updated',
          sessionId: existingReg.sessionId,
          sessionDate: sess.sessionDate,
          sessionTime: formatSessionTimeRange(sess.startTime, sess.endTime),
          previousSessionId: '',
          previousSessionDate: '',
          previousSessionTime: '',
          coachUid: existingReg.coachUid,
          coachName: cleanName,
          detail: clampString(parts.join('；'), BLUEPRINT_LIMITS.changeDetailMaxLength),
          isRead: false,
          readByUid: '',
          readByName: '',
          staffUids: publicStaffUids,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    });
  } catch (error) {
    if (error instanceof Error && !error.message.toLowerCase().includes('permission')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// =========================================================
// Staff / Admin Operations
// =========================================================

export interface SessionFormInput {
  title: string;
  sessionDate: string;
  startTime: string;
  endTime: string;
  location: string;
  capacity: number;
  status: SessionStatus;
  isPublished: boolean;
  notes: string;
}

export async function createRRSession(
  input: SessionFormInput,
  adminUid: string,
  staffUids: string[]
): Promise<string> {
  const id = makeSafeId('rr');
  const title =
    clampString(input.title, BLUEPRINT_LIMITS.sessionTitleMaxLength) || '年度RR更新';
  const location =
    clampString(input.location, BLUEPRINT_LIMITS.locationMaxLength) || '年度RR更新';
  const capacity = Math.min(
    BLUEPRINT_LIMITS.maxCapacity,
    Math.max(BLUEPRINT_LIMITS.minCapacity, Math.round(input.capacity))
  );

  if (!BLUEPRINT_PATTERNS.date.test(input.sessionDate)) {
    throw new Error('日期格式不正確');
  }
  if (
    !BLUEPRINT_PATTERNS.time.test(input.startTime) ||
    !BLUEPRINT_PATTERNS.time.test(input.endTime)
  ) {
    throw new Error('時間格式不正確');
  }

  const path = `rr_sessions/${id}`;
  try {
    await setDoc(doc(db, 'rr_sessions', id), {
      id,
      title,
      sessionDate: input.sessionDate,
      startTime: input.startTime,
      endTime: input.endTime,
      location,
      capacity,
      bookedCount: 0,
      branchACount: 0,
      branchBCount: 0,
      status: input.status === 'closed' ? 'closed' : 'open',
      isPublished: Boolean(input.isPublished),
      notes: clampString(input.notes, BLUEPRINT_LIMITS.sessionNotesMaxLength),
      staffUids: staffUids.slice(0, BLUEPRINT_LIMITS.maxStaffCount),
      createdBy: adminUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateRRSession(
  session: RRSession,
  input: SessionFormInput,
  relatedRegistrations: Registration[]
): Promise<void> {
  const title =
    clampString(input.title, BLUEPRINT_LIMITS.sessionTitleMaxLength) || '年度RR更新';
  const location =
    clampString(input.location, BLUEPRINT_LIMITS.locationMaxLength) || '年度RR更新';
  const capacity = Math.min(
    BLUEPRINT_LIMITS.maxCapacity,
    Math.max(
      session.bookedCount,
      Math.max(BLUEPRINT_LIMITS.minCapacity, Math.round(input.capacity))
    )
  );

  if (input.capacity < session.bookedCount) {
    throw new Error(`名額上限不可少於目前已報名人數（${session.bookedCount} 人）`);
  }

  const nextStatus: SessionStatus =
    input.status === 'closed'
      ? 'closed'
      : session.bookedCount >= capacity
        ? 'full'
        : 'open';

  const path = `rr_sessions/${session.id}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'rr_sessions', session.id), {
      title,
      sessionDate: input.sessionDate,
      startTime: input.startTime,
      endTime: input.endTime,
      location,
      capacity,
      status: nextStatus,
      isPublished: Boolean(input.isPublished),
      notes: clampString(input.notes, BLUEPRINT_LIMITS.sessionNotesMaxLength),
      updatedAt: serverTimestamp(),
    });

    if (title !== session.title || input.sessionDate !== session.sessionDate) {
      for (const reg of relatedRegistrations) {
        batch.update(doc(db, 'registrations', reg.id), {
          sessionTitle: title,
          sessionDate: input.sessionDate,
          updatedAt: serverTimestamp(),
        });
      }
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function toggleSessionClosed(session: RRSession): Promise<void> {
  const nextStatus: SessionStatus =
    session.status === 'closed'
      ? session.bookedCount >= session.capacity
        ? 'full'
        : 'open'
      : 'closed';
  const path = `rr_sessions/${session.id}`;
  try {
    await updateDoc(doc(db, 'rr_sessions', session.id), {
      status: nextStatus,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteSessionAndRegistrations(
  sessionId: string,
  relatedRegistrations: Registration[]
): Promise<void> {
  const path = `rr_sessions/${sessionId}`;
  try {
    const batch = writeBatch(db);
    for (const reg of relatedRegistrations) {
      batch.delete(doc(db, 'registrations', reg.id));
    }
    batch.delete(doc(db, 'rr_sessions', sessionId));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function adminAddManualRegistration(params: {
  sessionId: string;
  adminUid: string;
  coachName: string;
  coachEmail: string;
  branch: BranchId;
  branchLabel: string;
  notes: string;
}): Promise<void> {
  const cleanName = clampString(params.coachName, BLUEPRINT_LIMITS.coachNameMaxLength);
  if (!cleanName) throw new Error('請輸入教練姓名');

  const regId = `${params.sessionId}_manual_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const sessionRef = doc(db, 'rr_sessions', params.sessionId);
  const regRef = doc(db, 'registrations', regId);
  const publicRef = doc(db, 'settings', 'public');

  try {
    await runTransaction(db, async (tx) => {
      const [sessSnap, pubSnap] = await Promise.all([
        tx.get(sessionRef),
        tx.get(publicRef),
      ]);
      if (!sessSnap.exists()) {
        throw new Error('找不到指定時段');
      }
      const sess = sessSnap.data() as RRSession;
      if (sess.bookedCount >= sess.capacity) {
        throw new Error('此時段已額滿，請先調高名額上限再新增。');
      }

      const publicStaffUids: string[] = pubSnap.exists()
        ? ((pubSnap.data() as PublicSetting).staffUids || []).slice(
            0,
            BLUEPRINT_LIMITS.maxStaffCount
          )
        : [];

      const nextBooked = sess.bookedCount + 1;
      const nextA =
        params.branch === 'branch_a' ? sess.branchACount + 1 : sess.branchACount;
      const nextB =
        params.branch === 'branch_b' ? sess.branchBCount + 1 : sess.branchBCount;
      const nextStatus: SessionStatus =
        sess.status === 'closed'
          ? 'closed'
          : nextBooked >= sess.capacity
            ? 'full'
            : 'open';

      tx.set(regRef, {
        id: regId,
        sessionId: params.sessionId,
        sessionDate: sess.sessionDate,
        sessionTitle: sess.title,
        coachUid: params.adminUid,
        coachName: cleanName,
        coachEmail: clampString(params.coachEmail, BLUEPRINT_LIMITS.emailMaxLength),
        branch: params.branch,
        branchLabel: clampString(params.branchLabel, BLUEPRINT_LIMITS.branchLabelMaxLength),
        notes: clampString(params.notes, BLUEPRINT_LIMITS.regNotesMaxLength),
        registeredByAdmin: true,
        staffUids: publicStaffUids,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      tx.update(sessionRef, {
        bookedCount: nextBooked,
        branchACount: nextA,
        branchBCount: nextB,
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
    });
  } catch (error) {
    if (error instanceof Error && !error.message.toLowerCase().includes('permission')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.CREATE, `registrations/${regId}`);
  }
}

export async function adminUpdateRegistrationDetails(
  regId: string,
  coachName: string,
  notes: string
): Promise<void> {
  const cleanName = clampString(coachName, BLUEPRINT_LIMITS.coachNameMaxLength);
  if (!cleanName) throw new Error('請輸入教練姓名');

  const path = `registrations/${regId}`;
  try {
    await updateDoc(doc(db, 'registrations', regId), {
      coachName: cleanName,
      notes: clampString(notes, BLUEPRINT_LIMITS.regNotesMaxLength),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function adminDeleteRegistration(reg: Registration): Promise<void> {
  const regRef = doc(db, 'registrations', reg.id);
  const sessionRef = doc(db, 'rr_sessions', reg.sessionId);

  try {
    await runTransaction(db, async (tx) => {
      const [regSnap, sessSnap] = await Promise.all([
        tx.get(regRef),
        tx.get(sessionRef),
      ]);
      if (!regSnap.exists()) return;

      tx.delete(regRef);

      if (sessSnap.exists()) {
        const sess = sessSnap.data() as RRSession;
        const nextBooked = Math.max(0, sess.bookedCount - 1);
        const nextA =
          reg.branch === 'branch_a'
            ? Math.max(0, sess.branchACount - 1)
            : sess.branchACount;
        const nextB =
          reg.branch === 'branch_b'
            ? Math.max(0, sess.branchBCount - 1)
            : sess.branchBCount;
        const nextStatus: SessionStatus =
          sess.status === 'closed'
            ? 'closed'
            : nextBooked >= sess.capacity
              ? 'full'
              : 'open';

        tx.update(sessionRef, {
          bookedCount: nextBooked,
          branchACount: nextA,
          branchBCount: nextB,
          status: nextStatus,
          updatedAt: serverTimestamp(),
        });
      }
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `registrations/${reg.id}`);
  }
}

function arraysEqual(a: string[] | undefined, b: string[]): boolean {
  if (!Array.isArray(a) || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

export async function markRosterChangesRead(
  changeIds: string[],
  staffUid: string,
  staffName: string,
  markRead = true
): Promise<void> {
  const uniqueIds = Array.from(new Set(changeIds.filter(Boolean)));
  if (uniqueIds.length === 0) return;

  const cleanStaffName = clampString(staffName, BLUEPRINT_LIMITS.displayNameMaxLength) || '工作人員';

  try {
    const batch = writeBatch(db);
    for (const id of uniqueIds) {
      batch.update(doc(db, 'roster_changes', id), {
        isRead: markRead,
        readByUid: markRead ? staffUid : '',
        readByName: markRead ? cleanStaffName : '',
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, 'roster_changes');
  }
}

export async function syncStaffUidsAcrossAllDocs(
  nextUids: string[],
  actorUid: string,
  currentPublic: PublicSetting,
  sessions: RRSession[],
  registrations: Registration[],
  updatePublicDoc = true,
  rosterChanges: RosterChange[] = []
): Promise<void> {
  const cleanUids = Array.from(new Set(nextUids.filter(Boolean))).slice(
    0,
    BLUEPRINT_LIMITS.maxStaffCount
  );

  try {
    const batch = writeBatch(db);
    let opCount = 0;

    if (updatePublicDoc) {
      batch.set(doc(db, 'settings', 'public'), {
        organizationName:
          currentPublic.organizationName || DEFAULT_PUBLIC_SETTING.organizationName,
        branchALabel: DEFAULT_PUBLIC_SETTING.branchALabel,
        branchBLabel: DEFAULT_PUBLIC_SETTING.branchBLabel,
        announcement: currentPublic.announcement || '',
        staffUids: cleanUids,
        updatedBy: actorUid,
        updatedAt: serverTimestamp(),
      });
      opCount += 1;
    }

    for (const sess of sessions) {
      if (!arraysEqual(sess.staffUids, cleanUids)) {
        batch.update(doc(db, 'rr_sessions', sess.id), {
          staffUids: cleanUids,
          updatedAt: serverTimestamp(),
        });
        opCount += 1;
      }
    }

    for (const reg of registrations) {
      if (!arraysEqual(reg.staffUids, cleanUids)) {
        batch.update(doc(db, 'registrations', reg.id), {
          staffUids: cleanUids,
          updatedAt: serverTimestamp(),
        });
        opCount += 1;
      }
    }

    for (const chg of rosterChanges) {
      if (!arraysEqual(chg.staffUids, cleanUids)) {
        batch.update(doc(db, 'roster_changes', chg.id), {
          staffUids: cleanUids,
          updatedAt: serverTimestamp(),
        });
        opCount += 1;
      }
    }

    if (opCount > 0) {
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, 'settings/public');
  }
}

export async function saveStaffEmailsSetting(
  staffEmails: string[],
  adminUid: string,
  syncContext?: {
    isBootstrappedAdmin: boolean;
    currentPublic: PublicSetting;
    sessions: RRSession[];
    registrations: Registration[];
    rosterChanges?: RosterChange[];
  }
): Promise<void> {
  const cleanEmails = Array.from(
    new Set(
      staffEmails
        .map((e) => e.trim().toLowerCase())
        .filter((e) => e.length >= 3 && e.includes('@'))
    )
  ).slice(0, BLUEPRINT_LIMITS.maxStaffCount);

  try {
    await setDoc(doc(db, 'settings', 'staff_access'), {
      staffEmails: cleanEmails,
      updatedBy: adminUid,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'settings/staff_access');
  }

  // If primary admin is saving, immediately resolve existing users' UIDs and sync staffUids
  // across settings/public, rr_sessions, registrations, and roster_changes so added staff
  // see all existing data right away and removed staff lose list access immediately.
  if (syncContext?.isBootstrappedAdmin) {
    try {
      const usersSnap = await getDocs(collection(db, 'users'));
      const matchedUids: string[] = [];
      for (const userDoc of usersSnap.docs) {
        const data = userDoc.data() as Partial<UserProfile>;
        const email = typeof data.email === 'string' ? data.email.trim().toLowerCase() : '';
        if (email && cleanEmails.includes(email)) {
          matchedUids.push(userDoc.id);
        }
      }
      await syncStaffUidsAcrossAllDocs(
        matchedUids,
        adminUid,
        syncContext.currentPublic,
        syncContext.sessions,
        syncContext.registrations,
        true,
        syncContext.rosterChanges || []
      );
    } catch {
      // Non-blocking: staff member will also self-enroll upon sign-in
    }
  }
}

export async function enrollStaffUidInSettings(
  uid: string,
  currentPublic: PublicSetting,
  sessions: RRSession[],
  registrations: Registration[],
  rosterChanges: RosterChange[] = []
): Promise<void> {
  if (currentPublic.staffUids.includes(uid)) return;
  const nextUids = [...currentPublic.staffUids, uid].slice(
    0,
    BLUEPRINT_LIMITS.maxStaffCount
  );
  await syncStaffUidsAcrossAllDocs(
    nextUids,
    uid,
    currentPublic,
    sessions,
    registrations,
    true,
    rosterChanges
  );
}

/**
 * Idempotently seeds the 7 exact Annual RR Update sessions specified by the user,
 * removes any legacy rr_seed_* demo sessions if provided,
 * and ensures /settings/public uses the unified title.
 */
export async function seedAnnualRRSessions(
  adminUid: string,
  staffUids: string[],
  existingSessionIds: Set<string> = new Set(),
  legacySessionsToRemove: RRSession[] = [],
  allRegistrations: Registration[] = []
): Promise<number> {
  try {
    const batch = writeBatch(db);
    const cleanUids = staffUids.slice(0, BLUEPRINT_LIMITS.maxStaffCount);

    batch.set(doc(db, 'settings', 'public'), {
      organizationName: DEFAULT_PUBLIC_SETTING.organizationName,
      branchALabel: DEFAULT_PUBLIC_SETTING.branchALabel,
      branchBLabel: DEFAULT_PUBLIC_SETTING.branchBLabel,
      announcement: '',
      staffUids: cleanUids,
      updatedBy: adminUid,
      updatedAt: serverTimestamp(),
    });

    const legacyIds = new Set(legacySessionsToRemove.map((s) => s.id));
    for (const reg of allRegistrations) {
      if (legacyIds.has(reg.sessionId)) {
        batch.delete(doc(db, 'registrations', reg.id));
      }
    }
    for (const legacy of legacySessionsToRemove) {
      batch.delete(doc(db, 'rr_sessions', legacy.id));
    }

    let createdCount = 0;
    for (const preset of PRESET_ANNUAL_RR_SESSIONS) {
      if (existingSessionIds.has(preset.id)) continue;
      createdCount += 1;
      batch.set(doc(db, 'rr_sessions', preset.id), {
        id: preset.id,
        title: preset.title,
        sessionDate: preset.sessionDate,
        startTime: preset.startTime,
        endTime: preset.endTime,
        location: '年度RR更新',
        capacity: preset.capacity,
        bookedCount: 0,
        branchACount: 0,
        branchBCount: 0,
        status: 'open',
        isPublished: true,
        notes: '',
        staffUids: cleanUids,
        createdBy: adminUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
    return createdCount;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, 'rr_sessions');
  }
}
