import {
  Badge,
  Button,
  Card,
  Input,
} from '@mail/ui';
import { useMutation } from '@tanstack/react-query';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  LogOut,
  Moon,
  ShieldCheck,
  Sun,
  User as UserIcon,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { ApiError, type AuthUser, api } from '../lib/api.js';

export interface ProfileViewProps {
  user: AuthUser;
  onUserUpdated: (user: AuthUser) => void;
  onLogout: () => void;
  dark: boolean;
  onToggleDark: () => void;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'FC';
  if (parts.length === 1) return (parts[0] ?? 'FC').slice(0, 2).toUpperCase();
  return `${(parts[0] ?? '')[0] ?? ''}${(parts[parts.length - 1] ?? '')[0] ?? ''}`.toUpperCase();
}

export function ProfileView({
  user,
  onUserUpdated,
  onLogout,
  dark,
  onToggleDark,
}: ProfileViewProps) {
  const [fullName, setFullName] = useState(user.fullName);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);

  useEffect(() => {
    setFullName(user.fullName);
  }, [user.fullName]);

  const nameMutation = useMutation({
    mutationFn: (nextName: string) => api.updateProfile({ fullName: nextName }),
    onSuccess: (res) => {
      onUserUpdated(res.user);
      toast.success('Profile details updated');
    },
    onError: (err) => {
      toast.error(err instanceof ApiError ? err.message : 'Unable to update profile');
    },
  });

  const passwordMutation = useMutation({
    mutationFn: (payload: { currentPassword: string; newPassword: string }) =>
      api.updateProfile(payload),
    onSuccess: (res) => {
      onUserUpdated(res.user);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      toast.success('Password updated successfully');
    },
    onError: (err) => {
      toast.error(err instanceof ApiError ? err.message : 'Unable to update password');
    },
  });

  const handleSaveProfile = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = fullName.trim();
    if (trimmed.length < 2) {
      toast.error('Full name must be at least 2 characters');
      return;
    }
    nameMutation.mutate(trimmed);
  };

  const handleSavePassword = (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentPassword) {
      toast.error('Enter your current password');
      return;
    }
    if (newPassword.length < 8) {
      toast.error('New password must be at least 8 characters');
      return;
    }
    if (newPassword !== confirmPassword) {
      toast.error('New passwords do not match');
      return;
    }
    passwordMutation.mutate({ currentPassword, newPassword });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--color-text)]">
            Profile &amp; Account
          </h1>
          <p className="mt-1 text-sm text-[var(--color-text-muted)]">
            Manage your personal details, password, and workspace session preferences.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="secondary" size="sm" onClick={onToggleDark}>
            {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            {dark ? 'Light theme' : 'Dark theme'}
          </Button>
          <Button variant="secondary" size="sm" onClick={onLogout}>
            <LogOut className="h-4 w-4" />
            Sign out
          </Button>
        </div>
      </div>

      {/* Account Summary Banner */}
      <Card className="p-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-4">
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-[var(--color-brand-soft)] text-lg font-bold text-[var(--color-brand)]">
              {getInitials(user.fullName)}
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="truncate text-lg font-semibold text-[var(--color-text)]">
                  {user.fullName}
                </h2>
                {user.orgRole && (
                  <Badge tone="brand">{user.orgRole.toUpperCase()}</Badge>
                )}
                <Badge tone={user.mfaEnabled ? 'success' : 'neutral'}>
                  {user.mfaEnabled ? 'MFA Enabled' : 'Password Auth'}
                </Badge>
              </div>
              <p className="mt-0.5 truncate text-sm text-[var(--color-text-muted)]">
                {user.email}
              </p>
            </div>
          </div>
          {user.orgId && (
            <div className="rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-muted)] px-3 py-2 text-xs">
              <div className="text-[var(--color-text-muted)]">Workspace ID</div>
              <div className="mt-0.5 font-mono font-medium text-[var(--color-text)]">
                {user.orgId}
              </div>
            </div>
          )}
        </div>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Personal Information */}
        <Card className="p-6">
          <div className="mb-5">
            <div className="flex items-center gap-2">
              <UserIcon className="h-4 w-4 text-[var(--color-brand)]" />
              <h3 className="text-base font-semibold text-[var(--color-text)]">
                Personal Details
              </h3>
            </div>
            <p className="mt-1 text-sm text-[var(--color-text-muted)]">
              Update your display name shown across your workspace and team activity.
            </p>
          </div>
          <form onSubmit={handleSaveProfile} className="space-y-4">
              <div>
                <label className="mb-1.5 block text-sm font-medium text-[var(--color-text)]">
                  Full name
                </label>
                <Input
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Your full name"
                  required
                />
              </div>

              <div>
                <label className="mb-1.5 block text-sm font-medium text-[var(--color-text)]">
                  Email address
                </label>
                <Input value={user.email} disabled className="opacity-75" />
                <p className="mt-1 text-xs text-[var(--color-text-muted)]">
                  Your primary sign-in email cannot be changed here.
                </p>
              </div>

              <div className="flex items-center justify-between pt-2">
                <span className="inline-flex items-center gap-1.5 text-xs text-[var(--color-text-muted)]">
                  <CheckCircle2 className="h-3.5 w-3.5 text-[var(--color-success)]" />
                  Active account
                </span>
                <Button
                  type="submit"
                  disabled={
                    nameMutation.isPending || fullName.trim() === user.fullName.trim()
                  }
                >
                  {nameMutation.isPending ? 'Saving...' : 'Save changes'}
                </Button>
              </div>
          </form>
        </Card>

        {/* Password & Security */}
        <Card className="p-6">
          <div className="mb-5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <KeyRound className="h-4 w-4 text-[var(--color-brand)]" />
                <h3 className="text-base font-semibold text-[var(--color-text)]">
                  Password &amp; Security
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowPasswords((v) => !v)}
                className="inline-flex items-center gap-1 text-xs font-medium text-[var(--color-text-muted)] hover:text-[var(--color-text)] cursor-pointer"
              >
                {showPasswords ? (
                  <>
                    <EyeOff className="h-3.5 w-3.5" />
                    Hide
                  </>
                ) : (
                  <>
                    <Eye className="h-3.5 w-3.5" />
                    Show
                  </>
                )}
              </button>
            </div>
            <p className="mt-1 text-sm text-[var(--color-text-muted)]">
              Rotate your workspace password regularly. Minimum 8 characters.
            </p>
          </div>
          <form onSubmit={handleSavePassword} className="space-y-4">
              <div>
                <label className="mb-1.5 block text-sm font-medium text-[var(--color-text)]">
                  Current password
                </label>
                <Input
                  type={showPasswords ? 'text' : 'password'}
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  placeholder="Enter current password"
                  autoComplete="current-password"
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-sm font-medium text-[var(--color-text)]">
                    New password
                  </label>
                  <Input
                    type={showPasswords ? 'text' : 'password'}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="At least 8 characters"
                    autoComplete="new-password"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-sm font-medium text-[var(--color-text)]">
                    Confirm new password
                  </label>
                  <Input
                    type={showPasswords ? 'text' : 'password'}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Repeat new password"
                    autoComplete="new-password"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between pt-2">
                <span className="inline-flex items-center gap-1.5 text-xs text-[var(--color-text-muted)]">
                  <ShieldCheck className="h-3.5 w-3.5 text-[var(--color-brand)]" />
                  Argon2id encrypted
                </span>
                <Button
                  type="submit"
                  disabled={
                    passwordMutation.isPending || !currentPassword || !newPassword
                  }
                >
                  {passwordMutation.isPending ? 'Updating...' : 'Update password'}
                </Button>
              </div>
          </form>
        </Card>
      </div>
    </div>
  );
}
