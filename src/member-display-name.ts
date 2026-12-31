// Human member display_name editing (card #22, Hub PR #4746):
// pure validation, permission checks, old-Hub error classification, and live-refresh broadcast bus.
// Zero react-native imports so unit tests run directly under Bun.
import type { AuthMe } from './user-admin';

export const MAX_MEMBER_DISPLAY_NAME = 120;

const CONTROL_CHAR_RE = /[\p{Cc}\p{Bidi_Control}\u2028\u2029]/u;

export type DisplayNameValidation =
  | { ok: true; value: string | null }
  | { ok: false; error: 'control_chars' | 'too_long' };

/** Mirror Hub server/src/member-display-name.ts: reject control chars before trim, trim whitespace, cap at 120 chars, allow explicit clear (null). */
export function validateMemberDisplayName(raw: string): DisplayNameValidation {
  if (CONTROL_CHAR_RE.test(raw)) return { ok: false, error: 'control_chars' };
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true, value: null };
  if (trimmed.length > MAX_MEMBER_DISPLAY_NAME) return { ok: false, error: 'too_long' };
  return { ok: true, value: trimmed };
}

export function normalizeDisplayName(raw: string | null | undefined): string {
  return (raw ?? '').trim();
}

export function memberDisplayNameChanged(current: string | null | undefined, draft: string): boolean {
  const checked = validateMemberDisplayName(draft);
  if (!checked.ok) return true;
  return (checked.value ?? '') !== normalizeDisplayName(current);
}

/**
 * Mirror Hub PUT /api/networks/:id/members/:uid { display_name }:
 *   - network owner / admin can edit any member in that network;
 *   - a member can edit their own display_name in that network.
 */
export function canEditMemberDisplayName(
  me: AuthMe | null | undefined,
  networkId: string | undefined,
  targetUserId: string | undefined,
): boolean {
  if (!me?.user?.user_id || !networkId || !targetUserId) return false;
  const row = (me.networks ?? []).find(n => n.network_id === networkId);
  const role = row?.member_role;
  if (role === 'owner' || role === 'admin') return true;
  if (me.user.user_id === targetUserId && (role !== undefined || !(me.networks?.length))) return true;
  return false;
}

export type DisplayNameErrorKind = 'unsupported' | 'forbidden' | 'invalid' | 'not_found' | 'failed';

/**
 * Distinguish old Hub (pre-#4746) responses from real permission/validation errors:
 *   - Old Hub PUT /api/networks/:id/members/:uid only accepted `{ role }` and required `owner`,
 *     so sending `{ display_name }` to an old Hub returns 404/405/501, 403 `owner required`,
 *     400 with a role error, or a 200 receipt lacking `display_name`.
 */
export function classifyDisplayNameError(err: unknown): DisplayNameErrorKind {
  const status = typeof (err as { status?: unknown })?.status === 'number' ? (err as { status: number }).status : 0;
  const msg = String((err as { message?: unknown })?.message ?? err ?? '').trim();
  const lower = msg.toLowerCase();
  if (lower === 'display_name_unsupported') return 'unsupported';
  if (status === 405 || status === 501) return 'unsupported';
  if (status === 404) return lower === 'member_not_found' ? 'not_found' : 'unsupported';
  if (status === 403 && lower === 'owner required') return 'unsupported';
  if (status === 400 && (lower === 'invalid_display_name' || lower === 'invalid_member_patch')) return 'invalid';
  if (status === 400 && /\brole\b|invalid_role/i.test(lower)) return 'unsupported';
  if (status === 403) return 'forbidden';
  return 'failed';
}

export function displayNameErrorKey(kind: DisplayNameErrorKind): string {
  switch (kind) {
    case 'unsupported': return 'users.displayName.unsupported';
    case 'forbidden': return 'users.displayName.forbidden';
    case 'invalid': return 'users.displayName.invalid';
    case 'not_found': return 'users.displayName.notFound';
    default: return 'users.displayName.failed';
  }
}

export function displayNameValidationKey(error: 'control_chars' | 'too_long'): string {
  return error === 'control_chars' ? 'users.displayName.errControl' : 'users.displayName.errTooLong';
}

// ── Live refresh broadcast bus ──────────────────────────────────────────────
export type MemberDisplayNameEvent = {
  serverUrl: string;
  networkId: string;
  userId: string;
  username?: string;
  displayName: string | null;
};

type Listener = (event: MemberDisplayNameEvent) => void;
const listeners = new Set<Listener>();
let revision = 0;

export function subscribeMemberDisplayName(listener: Listener): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function memberDisplayNameVersion(): number {
  return revision;
}

export function notifyMemberDisplayNameChanged(event: MemberDisplayNameEvent): void {
  revision += 1;
  for (const listener of [...listeners]) {
    try { listener(event); } catch { /* listener failure must not block siblings */ }
  }
}
