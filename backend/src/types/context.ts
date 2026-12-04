import type { StoreEntitlement, UserRole } from '../../../src/types/medistock.ts';
import type { Permission } from '../constants/permissions.ts';

/** Server-derived identity for a request. Never built from client-supplied ids or roles. */
export interface VerifiedContext {
  userId: string;
  userName: string;
  email: string;
  role: UserRole;
  storeId: string;
  permissions: Permission[];
  entitlementStatus: StoreEntitlement['status'] | 'NONE';
  sessionHash: string;
  csrfToken: string;
  correlationId: string;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      ctx?: VerifiedContext;
      correlationId: string;
    }
  }
}
