import type { Timestamp } from 'firebase/firestore';

export type BranchId = 'branch_a' | 'branch_b';
export type SessionStatus = 'open' | 'full' | 'closed';
export type RosterChangeEventType = 'booked' | 'cancelled' | 'switched' | 'updated';

/**
 * Verbatim schema limits & patterns synchronized with firebase-blueprint.json
 */
export const BLUEPRINT_LIMITS = {
  idMaxLength: 128,
  organizationNameMaxLength: 80,
  branchLabelMaxLength: 40,
  announcementMaxLength: 500,
  displayNameMaxLength: 60,
  coachNameMaxLength: 60,
  emailMaxLength: 120,
  sessionTitleMaxLength: 100,
  locationMaxLength: 100,
  sessionNotesMaxLength: 400,
  regNotesMaxLength: 300,
  changeDetailMaxLength: 200,
  maxStaffCount: 10,
  minCapacity: 1,
  maxCapacity: 200,
} as const;

export const BLUEPRINT_PATTERNS = {
  id: /^[a-zA-Z0-9_-]+$/,
  date: /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/,
  time: /^[0-9]{2}:[0-9]{2}$/,
  timeRange: /^[0-9]{2}:[0-9]{2}-[0-9]{2}:[0-9]{2}$/,
} as const;

export const BOOTSTRAPPED_ADMIN_EMAIL = 'b5200345@gmail.com';

export interface PublicSetting {
  organizationName: string;
  branchALabel: string;
  branchBLabel: string;
  announcement: string;
  staffUids: string[];
  updatedBy: string;
  updatedAt?: Timestamp | null;
}

export interface StaffAccessSetting {
  staffEmails: string[];
  updatedBy: string;
  updatedAt?: Timestamp | null;
}

export interface UserProfile {
  uid: string;
  displayName: string;
  email: string;
  defaultBranch: BranchId;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface RRSession {
  id: string;
  title: string;
  sessionDate: string; // YYYY-MM-DD
  startTime: string;   // HH:mm
  endTime: string;     // HH:mm
  location: string;
  capacity: number;
  bookedCount: number;
  branchACount: number;
  branchBCount: number;
  status: SessionStatus;
  isPublished: boolean;
  notes: string;
  staffUids: string[];
  createdBy: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface Registration {
  id: string;
  sessionId: string;
  sessionDate: string;
  sessionTitle: string;
  coachUid: string;
  coachName: string;
  coachEmail: string;
  branch: BranchId;
  branchLabel: string;
  notes: string;
  registeredByAdmin: boolean;
  staffUids: string[];
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface RosterChange {
  id: string;
  eventType: RosterChangeEventType;
  sessionId: string;
  sessionDate: string;
  sessionTime: string;
  previousSessionId: string;
  previousSessionDate: string;
  previousSessionTime: string;
  coachUid: string;
  coachName: string;
  detail: string;
  isRead: boolean;
  readByUid: string;
  readByName: string;
  staffUids: string[];
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export const DEFAULT_PUBLIC_SETTING: PublicSetting = {
  organizationName: '年度 RR 更新',
  branchALabel: '教練',
  branchBLabel: '教練',
  announcement: '',
  staffUids: [],
  updatedBy: '',
};

export interface PresetSessionDef {
  id: string;
  title: string;
  sessionDate: string;
  startTime: string;
  endTime: string;
  capacity: number;
}

export const PRESET_ANNUAL_RR_SESSIONS: PresetSessionDef[] = [
  {
    id: 'rr_20261208',
    title: '年度RR更新',
    sessionDate: '2026-12-08',
    startTime: '19:00',
    endTime: '22:00',
    capacity: 2,
  },
  {
    id: 'rr_20261225',
    title: '年度RR更新',
    sessionDate: '2026-12-25',
    startTime: '13:00',
    endTime: '17:00',
    capacity: 6,
  },
  {
    id: 'rr_20270105',
    title: '年度RR更新',
    sessionDate: '2027-01-05',
    startTime: '19:00',
    endTime: '22:00',
    capacity: 6,
  },
  {
    id: 'rr_20270123',
    title: '年度RR更新',
    sessionDate: '2027-01-23',
    startTime: '13:00',
    endTime: '17:00',
    capacity: 6,
  },
  {
    id: 'rr_20270214',
    title: '年度RR更新',
    sessionDate: '2027-02-14',
    startTime: '13:00',
    endTime: '17:00',
    capacity: 6,
  },
  {
    id: 'rr_20270304',
    title: '年度RR更新',
    sessionDate: '2027-03-04',
    startTime: '19:00',
    endTime: '22:00',
    capacity: 6,
  },
  {
    id: 'rr_20270307',
    title: '年度RR更新',
    sessionDate: '2027-03-07',
    startTime: '13:00',
    endTime: '17:00',
    capacity: 6,
  },
];

export function clampString(value: string, maxLength: number): string {
  return value.trim().slice(0, maxLength);
}

export function formatWeekdayShortZh(dateStr: string): string {
  if (!BLUEPRINT_PATTERNS.date.test(dateStr)) return '';
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  const days = ['日', '一', '二', '三', '四', '五', '六'];
  return days[dt.getDay()] || '';
}

export function formatDateSlash(dateStr: string): string {
  return dateStr.replace(/-/g, '/');
}

export function formatTimestampZh(ts?: Timestamp | null): string {
  if (!ts || typeof ts.toDate !== 'function') return '剛剛';
  const d = ts.toDate();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
