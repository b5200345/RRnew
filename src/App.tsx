import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import { onAuthStateChanged } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  onSnapshot,
  query,
  where,
} from 'firebase/firestore';
import {
  AlertCircle,
  CalendarCheck,
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  LogOut,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import {
  auth,
  db,
  handleFirestoreError,
  OperationType,
  signOutUser,
} from './firebase';
import type {
  PublicSetting,
  Registration,
  RosterChange,
  RRSession,
  StaffAccessSetting,
  UserProfile,
} from './types';
import { BOOTSTRAPPED_ADMIN_EMAIL, DEFAULT_PUBLIC_SETTING } from './types';
import {
  enrollStaffUidInSettings,
  ensureUserProfile,
  seedAnnualRRSessions,
  syncStaffUidsAcrossAllDocs,
} from './services/firestoreService';
import { AuthGate } from './components/AuthGate';
import { CoachBookingView } from './components/CoachBookingView';
import { MyBookingsView } from './components/MyBookingsView';
import { StaffRosterView } from './components/StaffRosterView';
import { SessionManagerView } from './components/SessionManagerView';

type ActiveTab = 'booking' | 'my_bookings' | 'staff_roster' | 'session_manager';

interface ToastState {
  message: string;
  type: 'success' | 'error';
}

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);

  const [publicSettings, setPublicSettings] = useState<PublicSetting>(DEFAULT_PUBLIC_SETTING);
  const [publicSettingsReady, setPublicSettingsReady] = useState(false);
  const [staffEmails, setStaffEmails] = useState<string[]>([]);
  const [isStaff, setIsStaff] = useState(false);
  const [isStaffEnrolledUid, setIsStaffEnrolledUid] = useState(false);

  const [sessions, setSessions] = useState<RRSession[]>([]);
  const [registrations, setRegistrations] = useState<Registration[]>([]);
  const [rosterChanges, setRosterChanges] = useState<RosterChange[]>([]);
  const [sessionsLoading, setSessionsLoading] = useState(true);
  const [registrationsLoading, setRegistrationsLoading] = useState(true);

  const [activeTab, setActiveTab] = useState<ActiveTab>('booking');
  const [toast, setToast] = useState<ToastState | null>(null);
  const [fatalError, setFatalError] = useState<Error | null>(null);
  const autoSeededRef = useRef(false);
  const lastBackfillKeyRef = useRef('');

  if (fatalError) {
    throw fatalError;
  }

  const notify = useCallback((message: string, type: 'success' | 'error' = 'success') => {
    setToast({ message, type });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 3800);
    return () => window.clearTimeout(timer);
  }, [toast]);

  // 1. Auth listener
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (!nextUser) {
        setProfile(null);
        setPublicSettings(DEFAULT_PUBLIC_SETTING);
        setPublicSettingsReady(false);
        setIsStaff(false);
        setIsStaffEnrolledUid(false);
        setStaffEmails([]);
        setSessions([]);
        setRegistrations([]);
        setRosterChanges([]);
        setActiveTab('booking');
        autoSeededRef.current = false;
        lastBackfillKeyRef.current = '';
      }
    });
    return () => unsubscribe();
  }, []);

  const isBootstrappedAdmin = Boolean(
    user &&
      user.emailVerified &&
      user.email &&
      user.email.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase()
  );

  // 2. Load profile & staff authorization
  useEffect(() => {
    if (!authReady || !user) return;
    let cancelled = false;

    async function bootstrapUser() {
      if (!user) return;
      try {
        const userProf = await ensureUserProfile(user);
        if (!cancelled) setProfile(userProf);
      } catch (err) {
        if (!cancelled && err instanceof Error) setFatalError(err);
        return;
      }

      let staffAuthorized = isBootstrappedAdmin;
      try {
        const staffSnap = await getDoc(doc(db, 'settings', 'staff_access'));
        if (staffSnap.exists()) {
          const data = staffSnap.data() as StaffAccessSetting;
          const emails = Array.isArray(data.staffEmails) ? data.staffEmails : [];
          if (!cancelled) setStaffEmails(emails);
          if (user.emailVerified && user.email && emails.includes(user.email.toLowerCase())) {
            staffAuthorized = true;
          }
        }
      } catch {
        // Non-staff coaches cannot read settings/staff_access
      }

      if (!cancelled) setIsStaff(staffAuthorized);
    }

    void bootstrapUser();
    return () => {
      cancelled = true;
    };
  }, [authReady, user, isBootstrappedAdmin]);

  // 3. Subscribe to /settings/public
  useEffect(() => {
    if (!authReady || !user) return;
    const unsub = onSnapshot(
      doc(db, 'settings', 'public'),
      (snap) => {
        if (snap.exists()) {
          const data = snap.data() as PublicSetting;
          setPublicSettings(data);
          setIsStaffEnrolledUid(
            Array.isArray(data.staffUids) && data.staffUids.includes(user.uid)
          );
        } else {
          setPublicSettings(DEFAULT_PUBLIC_SETTING);
          setIsStaffEnrolledUid(false);
        }
        setPublicSettingsReady(true);
      },
      (error) => {
        try {
          handleFirestoreError(error, OperationType.GET, 'settings/public');
        } catch (wrapped) {
          if (wrapped instanceof Error) setFatalError(wrapped);
        }
      }
    );
    return () => unsub();
  }, [authReady, user]);

  // 4. Enroll non-bootstrapped staff UID once publicSettings & sessions have loaded
  useEffect(() => {
    if (
      !user ||
      !isStaff ||
      isBootstrappedAdmin ||
      isStaffEnrolledUid ||
      !publicSettingsReady ||
      sessionsLoading ||
      registrationsLoading
    ) {
      return;
    }
    void enrollStaffUidInSettings(user.uid, publicSettings, sessions, registrations).catch(
      () => {}
    );
  }, [
    user,
    isStaff,
    isBootstrappedAdmin,
    isStaffEnrolledUid,
    publicSettingsReady,
    sessionsLoading,
    registrationsLoading,
    publicSettings,
    sessions,
    registrations,
  ]);

  // 4b. Primary admin automatically backfills publicSettings.staffUids onto any sessions/registrations out of sync
  useEffect(() => {
    if (
      !user ||
      !isBootstrappedAdmin ||
      !publicSettingsReady ||
      sessionsLoading ||
      registrationsLoading
    ) {
      return;
    }

    const targetUids = Array.from(new Set((publicSettings.staffUids || []).filter(Boolean)));
    const targetKey = [...targetUids].sort().join(',');

    const isOutOfSync = (docUids?: string[]) => {
      const current = Array.isArray(docUids) ? docUids : [];
      if (current.length !== targetUids.length) return true;
      return targetUids.some((uid) => !current.includes(uid));
    };

    const needsSync =
      sessions.some((s) => isOutOfSync(s.staffUids)) ||
      registrations.some((r) => isOutOfSync(r.staffUids)) ||
      rosterChanges.some((c) => isOutOfSync(c.staffUids));

    if (!needsSync) return;

    const syncSignature = `${targetKey}|s:${sessions.length}|r:${registrations.length}|c:${rosterChanges.length}`;
    if (lastBackfillKeyRef.current === syncSignature) return;
    lastBackfillKeyRef.current = syncSignature;

    void syncStaffUidsAcrossAllDocs(
      targetUids,
      user.uid,
      publicSettings,
      sessions,
      registrations,
      false,
      rosterChanges
    ).catch(() => {
      lastBackfillKeyRef.current = '';
    });
  }, [
    user,
    isBootstrappedAdmin,
    publicSettingsReady,
    sessionsLoading,
    registrationsLoading,
    publicSettings,
    sessions,
    registrations,
    rosterChanges,
  ]);

  // 5. Subscribe to /rr_sessions
  useEffect(() => {
    if (!authReady || !user) return;
    setSessionsLoading(true);

    const sessionsCol = collection(db, 'rr_sessions');
    const q = isBootstrappedAdmin
      ? sessionsCol
      : isStaff && isStaffEnrolledUid
        ? query(sessionsCol, where('staffUids', 'array-contains', user.uid))
        : query(sessionsCol, where('isPublished', '==', true));

    const unsub = onSnapshot(
      q,
      (snap) => {
        const list: RRSession[] = snap.docs.map((d) => d.data() as RRSession);
        setSessions(list);
        setSessionsLoading(false);
      },
      (error) => {
        setSessionsLoading(false);
        try {
          handleFirestoreError(error, OperationType.LIST, 'rr_sessions');
        } catch (wrapped) {
          if (wrapped instanceof Error) setFatalError(wrapped);
        }
      }
    );

    return () => unsub();
  }, [authReady, user, isBootstrappedAdmin, isStaff, isStaffEnrolledUid]);

  // 6. Auto-initialize the 7 exact Annual RR sessions (and clean up any old rr_seed_* demo docs)
  useEffect(() => {
    if (
      !user ||
      !isBootstrappedAdmin ||
      sessionsLoading ||
      registrationsLoading ||
      autoSeededRef.current
    ) {
      return;
    }

    const legacySeeds = sessions.filter((s) => s.id.startsWith('rr_seed_'));
    const existingIds = new Set(sessions.map((s) => s.id));
    const hasAnyOfficial = [
      'rr_20261208',
      'rr_20261225',
      'rr_20270105',
      'rr_20270123',
      'rr_20270214',
      'rr_20270304',
      'rr_20270307',
    ].some((id) => existingIds.has(id));

    if (sessions.length === 0 || legacySeeds.length > 0 || !hasAnyOfficial) {
      autoSeededRef.current = true;
      void seedAnnualRRSessions(
        user.uid,
        publicSettings.staffUids || [],
        existingIds,
        legacySeeds,
        registrations
      ).catch(() => {});
    }
  }, [
    user,
    isBootstrappedAdmin,
    sessionsLoading,
    registrationsLoading,
    sessions,
    registrations,
    publicSettings.staffUids,
  ]);

  // 7. Subscribe to /registrations
  useEffect(() => {
    if (!authReady || !user) return;
    setRegistrationsLoading(true);

    const regsCol = collection(db, 'registrations');
    const q = isBootstrappedAdmin
      ? regsCol
      : isStaff && isStaffEnrolledUid
        ? query(regsCol, where('staffUids', 'array-contains', user.uid))
        : query(regsCol, where('coachUid', '==', user.uid));

    const unsub = onSnapshot(
      q,
      (snap) => {
        const list: Registration[] = snap.docs.map((d) => d.data() as Registration);
        setRegistrations(list);
        setRegistrationsLoading(false);
      },
      (error) => {
        setRegistrationsLoading(false);
        try {
          handleFirestoreError(error, OperationType.LIST, 'registrations');
        } catch (wrapped) {
          if (wrapped instanceof Error) setFatalError(wrapped);
        }
      }
    );

    return () => unsub();
  }, [authReady, user, isBootstrappedAdmin, isStaff, isStaffEnrolledUid]);

  // 8. Subscribe to /roster_changes for authorized staff (new bookings / switches / cancellations / edits)
  useEffect(() => {
    if (!authReady || !user) return;
    if (!isBootstrappedAdmin && !(isStaff && isStaffEnrolledUid)) {
      setRosterChanges([]);
      return;
    }

    const changesCol = collection(db, 'roster_changes');
    const q = isBootstrappedAdmin
      ? changesCol
      : query(changesCol, where('staffUids', 'array-contains', user.uid));

    const unsub = onSnapshot(
      q,
      (snap) => {
        const list: RosterChange[] = snap.docs
          .map((d) => d.data() as RosterChange)
          .sort((a, b) => {
            const ta = a.createdAt && typeof a.createdAt.toMillis === 'function' ? a.createdAt.toMillis() : Date.now();
            const tb = b.createdAt && typeof b.createdAt.toMillis === 'function' ? b.createdAt.toMillis() : Date.now();
            return tb - ta;
          });
        setRosterChanges(list);
      },
      (error) => {
        try {
          handleFirestoreError(error, OperationType.LIST, 'roster_changes');
        } catch (wrapped) {
          if (wrapped instanceof Error) setFatalError(wrapped);
        }
      }
    );

    return () => unsub();
  }, [authReady, user, isBootstrappedAdmin, isStaff, isStaffEnrolledUid]);

  const unreadChangesCount = useMemo(() => {
    return rosterChanges.filter((c) => !c.isRead).length;
  }, [rosterChanges]);

  const myRegistrations = useMemo(() => {
    if (!user) return [];
    return registrations.filter((r) => r.coachUid === user.uid && !r.registeredByAdmin);
  }, [registrations, user]);

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="text-sm text-slate-500">載入中…</div>
      </div>
    );
  }

  if (!user) {
    return <AuthGate />;
  }

  const navItems: {
    id: ActiveTab;
    label: string;
    icon: typeof CalendarDays;
    badge?: number;
    unreadBadge?: number;
    desktopActive: string;
    mobileActive: string;
  }[] = isStaff
    ? [
        {
          id: 'booking',
          label: '選擇日期',
          icon: CalendarDays,
          desktopActive: 'text-sky-700 font-semibold border-b-2 border-sky-700',
          mobileActive: 'text-sky-700 bg-sky-50/80',
        },
        {
          id: 'staff_roster',
          label: '報名名單',
          icon: ClipboardList,
          badge: registrations.length,
          unreadBadge: unreadChangesCount,
          desktopActive: 'text-indigo-700 font-semibold border-b-2 border-indigo-700',
          mobileActive: 'text-indigo-700 bg-indigo-50/80',
        },
        {
          id: 'session_manager',
          label: '時段管理',
          icon: SlidersHorizontal,
          desktopActive: 'text-amber-700 font-semibold border-b-2 border-amber-700',
          mobileActive: 'text-amber-700 bg-amber-50/80',
        },
      ]
    : [
        {
          id: 'booking',
          label: '選擇日期',
          icon: CalendarDays,
          desktopActive: 'text-sky-700 font-semibold border-b-2 border-sky-700',
          mobileActive: 'text-sky-700 bg-sky-50/80',
        },
        {
          id: 'my_bookings',
          label: '我的報名',
          icon: CalendarCheck,
          badge: myRegistrations.length,
          desktopActive: 'text-emerald-700 font-semibold border-b-2 border-emerald-700',
          mobileActive: 'text-emerald-700 bg-emerald-50/80',
        },
      ];

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col pb-20 lg:pb-8">
      {/* Compact Sticky Top Bar (52px on mobile, clean 3-zone on desktop) */}
      <header className="sticky top-0 z-30 h-13 sm:h-14 bg-white/95 backdrop-blur-md border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-6">
        <span className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
          年度 RR 更新
        </span>

        {/* Desktop Inline Navigation */}
        <nav className="hidden lg:flex items-center gap-6 text-sm font-medium">
          {navItems.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`py-1 transition-colors whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 cursor-pointer ${
                  active ? item.desktopActive : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <span>
                  {item.label}
                  {typeof item.badge === 'number' && item.badge > 0 ? ` (${item.badge})` : ''}
                </span>
                {typeof item.unreadBadge === 'number' && item.unreadBadge > 0 && (
                  <span className="inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full bg-rose-600 text-white text-[11px] font-bold font-mono tabular-nums leading-none">
                    {item.unreadBadge}
                  </span>
                )}
              </button>
            );
          })}
          {isStaff && (
            <button
              type="button"
              onClick={() => setActiveTab('my_bookings')}
              className={`py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeTab === 'my_bookings'
                  ? 'text-emerald-700 font-semibold border-b-2 border-emerald-700'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              我的報名{myRegistrations.length > 0 ? ` (${myRegistrations.length})` : ''}
            </button>
          )}
        </nav>

        {/* Right: User Name & Sign Out */}
        <div className="flex items-center gap-2 shrink-0">
          <span className="hidden sm:inline text-xs text-slate-500 max-w-[140px] truncate">
            {profile?.displayName || user.displayName || user.email}
          </span>
          <button
            type="button"
            onClick={() => void signOutUser()}
            className="min-h-[40px] px-3 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-xl flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            aria-label="登出"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>登出</span>
          </button>
        </div>
      </header>

      {/* Main Content Container (Mobile-First -> Multi-Column Desktop) */}
      <main className="flex-1 px-4 sm:px-6 py-5 max-w-5xl w-full mx-auto">
        {activeTab === 'booking' && (
          <CoachBookingView
            userUid={user.uid}
            userEmail={user.email || ''}
            defaultCoachName={profile?.displayName || user.displayName || ''}
            defaultBranch={profile?.defaultBranch || 'branch_a'}
            isStaff={isStaff}
            settings={publicSettings}
            sessions={sessions}
            myRegistrations={myRegistrations}
            loading={sessionsLoading}
            onNotify={notify}
          />
        )}

        {activeTab === 'my_bookings' && (
          <MyBookingsView
            userUid={user.uid}
            sessions={sessions}
            myRegistrations={myRegistrations}
            onNotify={notify}
            onGoToBooking={() => setActiveTab('booking')}
          />
        )}

        {activeTab === 'staff_roster' && isStaff && (
          <StaffRosterView
            adminUid={user.uid}
            adminName={profile?.displayName || user.displayName || user.email || '工作人員'}
            sessions={sessions}
            registrations={registrations}
            rosterChanges={rosterChanges}
            loading={sessionsLoading || registrationsLoading}
            onNotify={notify}
          />
        )}

        {activeTab === 'session_manager' && isStaff && (
          <SessionManagerView
            adminUid={user.uid}
            isBootstrappedAdmin={isBootstrappedAdmin}
            settings={publicSettings}
            staffEmails={staffEmails}
            sessions={sessions}
            registrations={registrations}
            rosterChanges={rosterChanges}
            onNotify={notify}
            onStaffEmailsUpdated={setStaffEmails}
          />
        )}
      </main>

      {/* Toast Notification (Positioned safely above bottom tab bar on mobile) */}
      {toast && (
        <div className="fixed bottom-20 lg:bottom-6 left-4 right-4 sm:left-auto sm:right-6 z-50 sm:max-w-sm">
          <div
            className={`flex items-start gap-2.5 px-4 py-3 rounded-2xl border shadow-lg text-sm ${
              toast.type === 'error'
                ? 'bg-red-50 border-red-200 text-red-900'
                : 'bg-slate-900 border-slate-800 text-white'
            }`}
          >
            {toast.type === 'error' ? (
              <AlertCircle className="w-4 h-4 text-red-600 mt-0.5 shrink-0" />
            ) : (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 mt-0.5 shrink-0" />
            )}
            <span className="leading-snug flex-1">{toast.message}</span>
            <button
              type="button"
              onClick={() => setToast(null)}
              className="opacity-70 hover:opacity-100 cursor-pointer"
              aria-label="關閉提示"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Mobile Fixed Bottom Tab Bar (Thumb-Zone Anchor, height 60px) */}
      <nav
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200"
        aria-label="主要導覽"
      >
        <div
          className={`grid h-15 items-center ${
            navItems.length === 3 ? 'grid-cols-3' : 'grid-cols-2'
          }`}
        >
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`h-full flex flex-col items-center justify-center gap-0.5 transition-colors cursor-pointer ${
                  active ? item.mobileActive : 'text-slate-500'
                }`}
              >
                <span className="relative inline-flex items-center justify-center">
                  <Icon className="w-5 h-5" />
                  {typeof item.unreadBadge === 'number' && item.unreadBadge > 0 && (
                    <span className="absolute -top-1.5 -right-2.5 min-w-[17px] h-[17px] px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold font-mono tabular-nums flex items-center justify-center leading-none">
                      {item.unreadBadge > 99 ? '99+' : item.unreadBadge}
                    </span>
                  )}
                </span>
                <span className="text-[11px] font-semibold tracking-tight whitespace-nowrap">
                  {item.label}
                  {typeof item.badge === 'number' && item.badge > 0 ? ` (${item.badge})` : ''}
                </span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
