export type AuthMode = 'login' | 'register' | 'forgot' | 'reset';

function normalizePath(pathname: string): string {
  const trimmed = pathname.trim().replace(/\/+$/, '').toLowerCase();
  return trimmed || '/';
}

export function resolveAuthModeFromPath(pathname: string): AuthMode {
  const normalized = normalizePath(pathname);
  if (normalized === '/register' || normalized === '/signup') {
    return 'register';
  }
  if (normalized === '/forgot-password') {
    return 'forgot';
  }
  if (normalized === '/reset-password') {
    return 'reset';
  }
  return 'login';
}

export function resolvePathForAuthMode(mode: AuthMode): string {
  if (mode === 'register') return '/register';
  if (mode === 'forgot') return '/forgot-password';
  if (mode === 'reset') return '/reset-password';
  return '/login';
}

export function resolvePostAuthRedirectPath(pathname: string): string | null {
  const normalized = normalizePath(pathname);
  if (
    normalized === '/login' ||
    normalized === '/register' ||
    normalized === '/signup' ||
    normalized === '/forgot-password' ||
    normalized === '/reset-password'
  ) {
    return '/';
  }
  return null;
}

export function extractResetTokenFromSearch(search: string): string {
  const params = new URLSearchParams(search);
  return params.get('token')?.trim() ?? '';
}
