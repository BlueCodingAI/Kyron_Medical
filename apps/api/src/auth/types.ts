import type { UserRole } from '@scribe/shared';

/** The authenticated principal attached to a request after `requireAuth`. */
export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
  /** The refresh session this access token descends from (for revocation/audit). */
  sessionId: string;
}
