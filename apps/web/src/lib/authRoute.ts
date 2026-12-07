export type AuthMode = 'login' | 'register';

function normalizePath(pathname: string): string {
  const trimmed = pathname.trim().replace(/\/+$/, '').toLowerCase();
  return trimmed || '/';
}

export function resolveAuthModeFromPath(pathname: string): AuthMode {
  const normalized = normalizePath(pathname);
  if (normalized === '/register' || normalized === '/signup') {
    return 'register';
  }
  return 'login';
}

export function resolvePathForAuthMode(mode: AuthMode): string {
  return mode === 'register' ? '/register' : '/login';
}

export function resolvePostAuthRedirectPath(pathname: string): string | null {
  const normalized = normalizePath(pathname);
  if (normalized === '/login' || normalized === '/register' || normalized === '/signup') {
    return '/';
  }
  return null;
}
