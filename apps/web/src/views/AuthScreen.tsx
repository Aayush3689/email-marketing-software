import { zodResolver } from '@hookform/resolvers/zod';
import { Button, Input } from '@mail/ui';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Mail,
  Send,
  ShieldCheck,
  Users,
  Webhook,
} from 'lucide-react';
import { type FormEvent, useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { type AuthUser, api, setStoredTokens } from '../lib/api.js';
import { type AuthMode, extractResetTokenFromSearch } from '../lib/authRoute.js';

const loginSchema = z.object({
  email: z.string().trim().email('Enter a valid email address'),
  password: z.string().min(1, 'Enter your password'),
});

const registerSchema = z.object({
  email: z.string().trim().email('Enter a valid email address'),
  password: z.string().min(10, 'Password must be at least 10 characters'),
  fullName: z.string().trim().min(2, 'Enter your full name'),
  organizationName: z.string().trim().min(2, 'Enter an organization name'),
});

const forgotSchema = z.object({
  email: z.string().trim().email('Enter a valid email address'),
});

const resetSchema = z
  .object({
    token: z.string().trim().min(10, 'Enter the reset token from your email'),
    newPassword: z.string().min(10, 'New password must be at least 10 characters').max(128),
    confirmPassword: z.string().min(1, 'Confirm your new password'),
  })
  .refine((v) => v.newPassword === v.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  });

type RegisterValues = z.infer<typeof registerSchema>;

export interface AuthScreenProps {
  onAuthenticated: (user: AuthUser) => void;
  initialMode?: AuthMode;
  onModeChange?: (mode: AuthMode) => void;
}

const CONSOLE_HIGHLIGHTS = [
  {
    title: 'REST API & SMTP Relay',
    detail: 'Send via POST /v1/emails or STARTTLS (587) / Implicit TLS (465) with scoped credentials.',
    iconBg: 'bg-[#DDF3E8] text-[#0E6B53]',
    icon: Send,
  },
  {
    title: 'Fail-Closed 2048-bit DKIM',
    detail: 'Every outbound message is cryptographically signed in Rust before remote MX handoff.',
    iconBg: 'bg-[#FCE4DF] text-[#C84A39]',
    icon: ShieldCheck,
  },
  {
    title: 'Normalized Audience & Campaigns',
    detail: 'Manage contacts once across tags, segments, broadcasts, sequences, and webmail replies.',
    iconBg: 'bg-[#FFF3C4] text-[#9A6700]',
    icon: Users,
  },
  {
    title: 'Real-Time SMTP & Webhook Traces',
    detail: 'Inspect exact 250 OK handoffs, 4xx deferrals, bounces, and HMAC-SHA256 webhook events.',
    iconBg: 'bg-[#E6E4FA] text-[#534AC9]',
    icon: Webhook,
  },
] as const;

export function AuthScreen({
  onAuthenticated,
  initialMode = 'login',
  onModeChange,
}: AuthScreenProps) {
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [submitting, setSubmitting] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotError, setForgotError] = useState<string | null>(null);
  const [forgotSentTo, setForgotSentTo] = useState<string | null>(null);

  const [resetToken, setResetToken] = useState(() =>
    typeof window !== 'undefined' ? extractResetTokenFromSearch(window.location.search) : ''
  );
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);

  useEffect(() => {
    setMode(initialMode);
    if (initialMode === 'reset' && typeof window !== 'undefined') {
      const tokenFromUrl = extractResetTokenFromSearch(window.location.search);
      if (tokenFromUrl) {
        setResetToken(tokenFromUrl);
      }
    }
  }, [initialMode]);

  const form = useForm<RegisterValues>({
    resolver: zodResolver(mode === 'register' ? registerSchema : loginSchema),
    defaultValues: {
      email: '',
      password: '',
      fullName: '',
      organizationName: '',
    },
  });

  const switchMode = (next: AuthMode) => {
    if (next === 'forgot') {
      const typedEmail = form.getValues('email').trim();
      if (typedEmail && !forgotEmail) {
        setForgotEmail(typedEmail);
      }
      setForgotError(null);
      setForgotSentTo(null);
    }
    if (next === 'reset') {
      setResetError(null);
    }
    setMode(next);
    form.clearErrors();
    onModeChange?.(next);
  };

  const onSubmit = async (values: RegisterValues) => {
    setSubmitting(true);
    try {
      const res =
        mode === 'register'
          ? await api.register({
              email: values.email,
              password: values.password,
              fullName: values.fullName,
              organizationName: values.organizationName,
            })
          : await api.login({
              email: values.email,
              password: values.password,
            });
      setStoredTokens(res.accessToken, res.refreshToken);
      toast.success(
        mode === 'register' ? 'Workspace created and signed in' : 'Welcome back to FastConnect'
      );
      onAuthenticated(res.user);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setSubmitting(false);
    }
  };

  const handleForgotSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const parsed = forgotSchema.safeParse({ email: forgotEmail });
    if (!parsed.success) {
      setForgotError(parsed.error.issues[0]?.message ?? 'Enter a valid email address');
      return;
    }
    setForgotError(null);
    setSubmitting(true);
    try {
      const res = await api.forgotPassword({ email: parsed.data.email });
      setForgotSentTo(parsed.data.email);
      toast.success(res.message);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not request password reset');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const parsed = resetSchema.safeParse({
      token: resetToken,
      newPassword,
      confirmPassword,
    });
    if (!parsed.success) {
      setResetError(parsed.error.issues[0]?.message ?? 'Check your reset details and try again');
      return;
    }
    setResetError(null);
    setSubmitting(true);
    try {
      const res = await api.resetPassword({
        token: parsed.data.token,
        newPassword: parsed.data.newPassword,
      });
      toast.success(res.message);
      if (forgotSentTo) {
        form.setValue('email', forgotSentTo);
      }
      form.setValue('password', '');
      setResetToken('');
      setNewPassword('');
      setConfirmPassword('');
      setForgotSentTo(null);
      switchMode('login');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Could not reset password';
      setResetError(message);
      toast.error(message);
    } finally {
      setSubmitting(false);
    }
  };

  const heading =
    mode === 'register'
      ? 'Create your workspace'
      : mode === 'forgot'
        ? 'Reset your password'
        : mode === 'reset'
          ? 'Choose a new password'
          : 'Sign in to FastConnect';

  const subtitle =
    mode === 'register'
      ? 'Start with free Sandbox quotas for API, SMTP relay, and campaigns.'
      : mode === 'forgot'
        ? 'Enter your work email and we will send password reset instructions.'
        : mode === 'reset'
          ? 'Paste your reset token and set a new password for your workspace.'
          : 'Access your developer console, domains, credentials, and campaigns.';

  return (
    <div className="grid min-h-screen bg-[#FAF8F4] text-[#1E2220] lg:grid-cols-2">
      {/* Left Column: Clean SaaS Auth Form */}
      <div className="flex flex-col justify-between bg-white px-5 py-8 sm:px-10 lg:px-14 lg:py-10">
        <div className="flex items-center justify-between">
          <a href="https://fastconnect.in" className="inline-flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#0E6B53] text-white">
              <Mail className="h-4 w-4" />
            </span>
            <span className="text-lg font-bold tracking-tight text-[#1E2220]">FastConnect</span>
          </a>
          <a
            href="https://fastconnect.in"
            className="text-xs font-medium text-[#5C6460] hover:text-[#1E2220]"
          >
            fastconnect.in →
          </a>
        </div>

        <div className="mx-auto my-auto w-full max-w-md py-8">
          {(mode === 'forgot' || mode === 'reset') && (
            <button
              type="button"
              onClick={() => switchMode('login')}
              className="mb-4 inline-flex items-center gap-1.5 text-xs font-semibold text-[#5C6460] hover:text-[#1E2220] cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> Back to Sign In
            </button>
          )}

          <div className="mb-6">
            <h1 className="text-2xl font-bold tracking-tight text-[#1E2220] sm:text-3xl">
              {heading}
            </h1>
            <p className="mt-1.5 text-sm text-[#4A524D]">{subtitle}</p>
          </div>

          {(mode === 'login' || mode === 'register') && (
            <>
              {/* Clean underline tabs inspired by Kit */}
              <div className="mb-6 grid grid-cols-2 border-b border-[#E5E0D5] text-sm">
                <button
                  type="button"
                  onClick={() => switchMode('login')}
                  className={`border-b-2 pb-2.5 font-semibold transition-colors cursor-pointer ${
                    mode === 'login'
                      ? 'border-[#0E6B53] text-[#0E6B53]'
                      : 'border-transparent text-[#5C6460] hover:text-[#1E2220]'
                  }`}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => switchMode('register')}
                  className={`border-b-2 pb-2.5 font-semibold transition-colors cursor-pointer ${
                    mode === 'register'
                      ? 'border-[#0E6B53] text-[#0E6B53]'
                      : 'border-transparent text-[#5C6460] hover:text-[#1E2220]'
                  }`}
                >
                  Create Workspace
                </button>
              </div>

              <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
                {mode === 'register' && (
                  <>
                    <div>
                      <label className="mb-1.5 block text-xs font-semibold text-[#1E2220]">
                        Full Name
                      </label>
                      <Input
                        className="h-11 border-[#DCD6C8] bg-white text-[#1E2220] placeholder:text-[#8C938E] focus:border-[#0E6B53]"
                        placeholder="Jane Doe"
                        {...form.register('fullName')}
                      />
                      {form.formState.errors.fullName && (
                        <p className="mt-1 text-[11px] text-red-600">
                          {form.formState.errors.fullName.message}
                        </p>
                      )}
                    </div>
                    <div>
                      <label className="mb-1.5 block text-xs font-semibold text-[#1E2220]">
                        Organization
                      </label>
                      <Input
                        className="h-11 border-[#DCD6C8] bg-white text-[#1E2220] placeholder:text-[#8C938E] focus:border-[#0E6B53]"
                        placeholder="Acme Cloud"
                        {...form.register('organizationName')}
                      />
                      {form.formState.errors.organizationName && (
                        <p className="mt-1 text-[11px] text-red-600">
                          {form.formState.errors.organizationName.message}
                        </p>
                      )}
                    </div>
                  </>
                )}

                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-[#1E2220]">
                    Work Email
                  </label>
                  <Input
                    type="email"
                    className="h-11 border-[#DCD6C8] bg-white text-[#1E2220] placeholder:text-[#8C938E] focus:border-[#0E6B53]"
                    placeholder="ops@acme.io"
                    {...form.register('email')}
                  />
                  {form.formState.errors.email && (
                    <p className="mt-1 text-[11px] text-red-600">
                      {form.formState.errors.email.message}
                    </p>
                  )}
                </div>

                <div>
                  <div className="mb-1.5 flex items-center justify-between">
                    <label className="block text-xs font-semibold text-[#1E2220]">Password</label>
                    {mode === 'login' && (
                      <button
                        type="button"
                        onClick={() => switchMode('forgot')}
                        className="text-xs font-semibold text-[#0E6B53] hover:text-[#0A5340] hover:underline cursor-pointer"
                      >
                        Forgot password?
                      </button>
                    )}
                  </div>
                  <div className="relative">
                    <Input
                      type={showPassword ? 'text' : 'password'}
                      className="h-11 border-[#DCD6C8] bg-white pr-10 text-[#1E2220] placeholder:text-[#8C938E] focus:border-[#0E6B53]"
                      placeholder={mode === 'register' ? 'At least 10 characters' : 'Enter your password'}
                      {...form.register('password')}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-[#5C6460] hover:text-[#1E2220] cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                  {form.formState.errors.password && (
                    <p className="mt-1 text-[11px] text-red-600">
                      {form.formState.errors.password.message}
                    </p>
                  )}
                </div>

                <Button
                  type="submit"
                  className="mt-2 h-11 w-full bg-[#0E6B53] text-sm font-semibold text-white hover:bg-[#0A5340]"
                  disabled={submitting}
                >
                  {submitting ? (
                    'Working...'
                  ) : mode === 'register' ? (
                    <span className="inline-flex items-center gap-2">
                      Create Organization &amp; Sign In <ArrowRight className="h-4 w-4" />
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-2">
                      Sign In <ArrowRight className="h-4 w-4" />
                    </span>
                  )}
                </Button>
              </form>

              {mode === 'login' && (
                <p className="mt-4 text-center text-xs leading-relaxed text-[#5C6460]">
                  Already have a reset token?{' '}
                  <button
                    type="button"
                    onClick={() => switchMode('reset')}
                    className="font-semibold text-[#0E6B53] hover:text-[#0A5340] hover:underline cursor-pointer"
                  >
                    Set new password
                  </button>
                </p>
              )}
            </>
          )}

          {mode === 'forgot' && (
            <div className="space-y-4">
              {forgotSentTo ? (
                <div className="rounded-xl border border-[#0E6B53]/20 bg-[#F4FBF8] p-5">
                  <div className="flex items-start gap-3">
                    <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-[#0E6B53]" />
                    <div className="space-y-2 text-sm text-[#1E2220]">
                      <div className="font-semibold">Check your inbox</div>
                      <p className="text-xs leading-relaxed text-[#4A524D]">
                        If an active workspace exists for <strong>{forgotSentTo}</strong>, we have
                        sent a password reset link and single-use token (valid for 30 minutes).
                      </p>
                    </div>
                  </div>
                  <div className="mt-4 flex flex-col gap-2.5 sm:flex-row">
                    <Button
                      type="button"
                      onClick={() => switchMode('reset')}
                      className="h-10 flex-1 bg-[#0E6B53] text-xs font-semibold text-white hover:bg-[#0A5340]"
                    >
                      <span className="inline-flex items-center gap-1.5">
                        <KeyRound className="h-3.5 w-3.5" /> Enter Reset Token
                      </span>
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => setForgotSentTo(null)}
                      className="h-10 border border-[#DCD6C8] bg-white text-xs font-semibold text-[#1E2220] hover:bg-[#FAF8F4]"
                    >
                      Try Another Email
                    </Button>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleForgotSubmit} className="space-y-4">
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold text-[#1E2220]">
                      Work Email
                    </label>
                    <Input
                      type="email"
                      value={forgotEmail}
                      onChange={(e) => setForgotEmail(e.target.value)}
                      className="h-11 border-[#DCD6C8] bg-white text-[#1E2220] placeholder:text-[#8C938E] focus:border-[#0E6B53]"
                      placeholder="ops@acme.io"
                    />
                    {forgotError && <p className="mt-1 text-[11px] text-red-600">{forgotError}</p>}
                  </div>

                  <Button
                    type="submit"
                    className="mt-2 h-11 w-full bg-[#0E6B53] text-sm font-semibold text-white hover:bg-[#0A5340]"
                    disabled={submitting}
                  >
                    {submitting ? (
                      'Sending instructions...'
                    ) : (
                      <span className="inline-flex items-center gap-2">
                        Send Reset Instructions <ArrowRight className="h-4 w-4" />
                      </span>
                    )}
                  </Button>

                  <p className="pt-1 text-center text-xs text-[#5C6460]">
                    Already have a reset token?{' '}
                    <button
                      type="button"
                      onClick={() => switchMode('reset')}
                      className="font-semibold text-[#0E6B53] hover:text-[#0A5340] hover:underline cursor-pointer"
                    >
                      Enter token &amp; new password
                    </button>
                  </p>
                </form>
              )}
            </div>
          )}

          {mode === 'reset' && (
            <form onSubmit={handleResetSubmit} className="space-y-4">
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[#1E2220]">
                  Reset Token
                </label>
                <Input
                  type="text"
                  value={resetToken}
                  onChange={(e) => setResetToken(e.target.value)}
                  className="h-11 border-[#DCD6C8] bg-white font-mono text-xs text-[#1E2220] placeholder:font-sans placeholder:text-[#8C938E] focus:border-[#0E6B53]"
                  placeholder="Paste the token from your reset email"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[#1E2220]">
                  New Password
                </label>
                <div className="relative">
                  <Input
                    type={showNewPassword ? 'text' : 'password'}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    className="h-11 border-[#DCD6C8] bg-white pr-10 text-[#1E2220] placeholder:text-[#8C938E] focus:border-[#0E6B53]"
                    placeholder="At least 10 characters"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPassword((v) => !v)}
                    aria-label={showNewPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-[#5C6460] hover:text-[#1E2220] cursor-pointer"
                  >
                    {showNewPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold text-[#1E2220]">
                  Confirm New Password
                </label>
                <Input
                  type={showNewPassword ? 'text' : 'password'}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="h-11 border-[#DCD6C8] bg-white text-[#1E2220] placeholder:text-[#8C938E] focus:border-[#0E6B53]"
                  placeholder="Re-enter your new password"
                />
              </div>

              {resetError && <p className="text-[11px] text-red-600">{resetError}</p>}

              <Button
                type="submit"
                className="mt-2 h-11 w-full bg-[#0E6B53] text-sm font-semibold text-white hover:bg-[#0A5340]"
                disabled={submitting}
              >
                {submitting ? (
                  'Updating password...'
                ) : (
                  <span className="inline-flex items-center gap-2">
                    Update Password <ArrowRight className="h-4 w-4" />
                  </span>
                )}
              </Button>

              <p className="pt-1 text-center text-xs text-[#5C6460]">
                Need a new reset email?{' '}
                <button
                  type="button"
                  onClick={() => switchMode('forgot')}
                  className="font-semibold text-[#0E6B53] hover:text-[#0A5340] hover:underline cursor-pointer"
                >
                  Request reset link
                </button>
              </p>
            </form>
          )}
        </div>

        <div className="border-t border-[#EFEAE0] pt-4 text-center text-xs text-[#5C6460] sm:text-left">
          <span>FastConnect Developer &amp; Marketing Console</span>
        </div>
      </div>

      {/* Right Column: Editorial SaaS Showcase (Desktop) */}
      <div className="hidden flex-col justify-center border-l border-[#E7E1D3] bg-[#F4EFE2] px-10 py-12 lg:flex xl:px-16">
        <div className="mx-auto max-w-lg space-y-6">
          <div>
            <h2 className="text-2xl font-bold tracking-tight text-[#1E2220] xl:text-3xl">
              Reliable email delivery and audience control in one workspace
            </h2>
          </div>

          <div className="space-y-3">
            {CONSOLE_HIGHLIGHTS.map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.title}
                  className="flex items-start gap-3.5 rounded-xl border border-[#1E2220]/10 bg-white p-4 shadow-[0_4px_16px_rgba(30,34,32,0.04)]"
                >
                  <div
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${item.iconBg}`}
                  >
                    <Icon className="h-4 w-4" />
                  </div>
                  <div>
                    <div className="text-sm font-bold text-[#1E2220]">{item.title}</div>
                    <p className="mt-0.5 text-xs leading-relaxed text-[#4A524D]">{item.detail}</p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
