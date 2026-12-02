/**
 * Security Rules Verification Suite (Phase 0 TDD Specification)
 * Verifies all "Dirty Dozen" adversarial payloads against firestore.rules.
 *
 * Designed for use with @firebase/rules-unit-testing + Firestore Emulator.
 */

export interface DirtyDozenCase {
  id: number;
  name: string;
  actor: {
    uid: string;
    email: string;
    email_verified: boolean;
  };
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  path: string;
  payload?: Record<string, unknown>;
  expectedResult: 'PERMISSION_DENIED';
  enforcedByPillar: string;
}

export const DIRTY_DOZEN_PAYLOADS: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Identity Spoofing on Registration Create',
    actor: { uid: 'coachA', email: 'coacha@example.com', email_verified: true },
    operation: 'create',
    path: '/registrations/sess1_coachB',
    payload: {
      id: 'sess1_coachB',
      sessionId: 'sess1',
      sessionDate: '2026-12-12',
      sessionTitle: 'RR 更新場次 A',
      coachUid: 'coachB',
      coachName: '冒充教練',
      coachEmail: 'coachb@example.com',
      branch: 'branch_a',
      branchLabel: '一館（A區）',
      notes: '',
      registeredByAdmin: false,
      staffEmails: [],
    },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByPillar: 'Pillar 2: Identity Integrity (coachUid == request.auth.uid)',
  },
  {
    id: 2,
    name: 'Shadow / Ghost Field Injection',
    actor: { uid: 'coachA', email: 'coacha@example.com', email_verified: true },
    operation: 'create',
    path: '/registrations/sess1_coachA',
    payload: {
      id: 'sess1_coachA',
      sessionId: 'sess1',
      sessionDate: '2026-12-12',
      sessionTitle: 'RR 更新場次 A',
      coachUid: 'coachA',
      coachName: '王大明',
      coachEmail: 'coacha@example.com',
      branch: 'branch_a',
      branchLabel: '一館（A區）',
      notes: '',
      registeredByAdmin: false,
      staffEmails: [],
      isAdmin: true,
    },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByPillar: 'Pillar 2: Validation Blueprints (hasOnly strict keys)',
  },
  {
    id: 3,
    name: 'Orphaned Capacity Bypass (Non-Atomic Registration)',
    actor: { uid: 'coachA', email: 'coacha@example.com', email_verified: true },
    operation: 'create',
    path: '/registrations/sess1_coachA',
    payload: {
      id: 'sess1_coachA',
      sessionId: 'sess1',
      sessionDate: '2026-12-12',
      sessionTitle: 'RR 更新場次 A',
      coachUid: 'coachA',
      coachName: '王大明',
      coachEmail: 'coacha@example.com',
      branch: 'branch_a',
      branchLabel: '一館（A區）',
      notes: '',
      registeredByAdmin: false,
      staffEmails: [],
    },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByPillar: 'Pillar 7: Atomicity Guarantee (getAfter bookedCount + 1)',
  },
  {
    id: 4,
    name: 'Orphaned Counter Tampering (Non-Atomic Session Update)',
    actor: { uid: 'coachA', email: 'coacha@example.com', email_verified: true },
    operation: 'update',
    path: '/rr_sessions/sess1',
    payload: {
      bookedCount: 1,
      branchACount: 1,
      branchBCount: 0,
      status: 'open',
    },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByPillar: 'Pillar 7: Atomicity Guarantee (existsAfter registration doc)',
  },
  {
    id: 5,
    name: 'Over-Capacity Booking',
    actor: { uid: 'coachA', email: 'coacha@example.com', email_verified: true },
    operation: 'update',
    path: '/rr_sessions/sess_full',
    payload: {
      bookedCount: 13,
      branchACount: 7,
      branchBCount: 6,
      status: 'full',
    },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByPillar: 'Pillar 2 & 4: Capacity Boundary (bookedCount <= capacity)',
  },
  {
    id: 6,
    name: 'Closed Session Mutation (Terminal State Locking)',
    actor: { uid: 'coachA', email: 'coacha@example.com', email_verified: true },
    operation: 'update',
    path: '/rr_sessions/sess_closed',
    payload: {
      bookedCount: 1,
      branchACount: 1,
      branchBCount: 0,
      status: 'open',
    },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByPillar: 'Pillar 4: Terminal State Locking (closed session immutable to non-admins)',
  },
  {
    id: 7,
    name: 'Privilege Escalation via Organization Settings',
    actor: { uid: 'coachA', email: 'coacha@example.com', email_verified: true },
    operation: 'update',
    path: '/settings/organization',
    payload: {
      organizationName: 'Hacked Org',
      branchALabel: 'A',
      branchBLabel: 'B',
      announcement: '',
      staffEmails: ['coacha@example.com'],
      updatedBy: 'coachA',
    },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByPillar: 'Pillar 4: Tiered Identity Logic (Admin-only settings)',
  },
  {
    id: 8,
    name: 'Email Spoofing (Unverified Admin Email)',
    actor: { uid: 'spoofUid', email: 'b5200345@gmail.com', email_verified: false },
    operation: 'list',
    path: '/registrations',
    expectedResult: 'PERMISSION_DENIED',
    enforcedByPillar: 'Phase 4 Constraint: email_verified == true mandatory',
  },
  {
    id: 9,
    name: 'PII Scraping via Blanket Registrations List',
    actor: { uid: 'coachA', email: 'coacha@example.com', email_verified: true },
    operation: 'list',
    path: '/registrations',
    expectedResult: 'PERMISSION_DENIED',
    enforcedByPillar: 'Pillar 6 & 8: PII Isolation + Secure List Queries',
  },
  {
    id: 10,
    name: 'Cross-User PII Read on /users',
    actor: { uid: 'coachA', email: 'coacha@example.com', email_verified: true },
    operation: 'get',
    path: '/users/coachB',
    expectedResult: 'PERMISSION_DENIED',
    enforcedByPillar: 'Pillar 6: PII Isolation (Owner or Admin only)',
  },
  {
    id: 11,
    name: 'Resource & ID Poisoning (Oversized ID / String)',
    actor: { uid: 'coachA', email: 'coacha@example.com', email_verified: true },
    operation: 'create',
    path: '/users/' + 'a'.repeat(300),
    payload: {
      uid: 'coachA',
      displayName: 'x'.repeat(2000),
      email: 'coacha@example.com',
      defaultBranch: 'branch_a',
    },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByPillar: 'Pillar 3: Path Variable Hardening & Mandatory .size() limits',
  },
  {
    id: 12,
    name: 'Timestamp Forgery & Immutable Field Mutation',
    actor: { uid: 'coachA', email: 'coacha@example.com', email_verified: true },
    operation: 'update',
    path: '/registrations/sess1_coachA',
    payload: {
      coachName: '王大明',
      notes: 'updated',
      branch: 'branch_b',
      updatedAt: '2020-01-01T00:00:00Z',
    },
    expectedResult: 'PERMISSION_DENIED',
    enforcedByPillar: 'Pillar 4: Action-Based affectedKeys().hasOnly & Temporal Integrity (request.time)',
  },
];
