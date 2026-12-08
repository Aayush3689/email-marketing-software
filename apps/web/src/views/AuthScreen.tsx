import { zodResolver } from '@hookform/resolvers/zod';
import { Button, Input } from '@mail/ui';
import { ArrowRight, Eye, EyeOff, Mail, Send, ShieldCheck, Users, Webhook } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { type AuthUser, api, setStoredTokens } from '../lib/api.js';
import type { AuthMode } from '../lib/authRoute.js';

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

  useEffect(() => {
    setMode(initialMode);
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
          <div className="mb-6">
            <h1 className="text-2xl font-bold tracking-tight text-[#1E2220] sm:text-3xl">
              {mode === 'register' ? 'Create your workspace' : 'Sign in to FastConnect'}
            </h1>
            <p className="mt-1.5 text-sm text-[#4A524D]">
              {mode === 'register'
                ? 'Start with free Sandbox quotas for API, SMTP relay, and campaigns.'
                : 'Access your developer console, domains, credentials, and campaigns.'}
            </p>
          </div>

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
              <label className="mb-1.5 block text-xs font-semibold text-[#1E2220]">
                Password
              </label>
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
              Forgot your password? Self-service password reset is not enabled yet — contact your
              organization administrator for credential recovery.
            </p>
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
            <p className="mt-2 text-sm leading-relaxed text-[#3F4743]">
              Built on a TypeScript control plane, PostgreSQL event logs, Dovecot webmail, and a
              memory-safe Rust MTA.
            </p>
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
