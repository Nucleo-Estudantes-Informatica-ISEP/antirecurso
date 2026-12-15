import type { DefaultSession } from 'next-auth';
import type { JWT as DefaultJWT } from 'next-auth/jwt';
import type { AuthNeiRole } from '@/lib/auth-nei-roles';

type SessionError = 'AccessTokenExpired' | 'AuthNeiSessionEnded' | 'AuthNeiSessionUnavailable';

declare module 'next-auth' {
  interface Profile {
    sid?: string;
  }

  interface Session {
    error?: SessionError;
    user?: DefaultSession['user'] & {
      id?: string;
      roles: AuthNeiRole[];
    };
  }
}

declare module 'next-auth/jwt' {
  interface JWT extends DefaultJWT {
    accessToken?: string;
    accessTokenExpiresAt?: number;
    authNeiRoles?: AuthNeiRole[];
    error?: SessionError;
    authNeiSessionId?: string;
    refreshToken?: string;
    userEmail?: string;
    userName?: string;
  }
}
