import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import { ArrowLeft, AtSign, KeyRound, Lock, Mail, Sparkles, User } from 'lucide-react';
import { VyronLogo } from '@/components/brand/VyronLogo';
import { ParticleBackground } from '@/components/ui/ParticleBackground';
import { GlassCard } from '@/components/ui/GlassCard';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { ThemeToggle } from '@/components/ui/ThemeToggle';
import { useAuth } from '@/contexts/AuthContext';
import { useToast } from '@/contexts/ToastContext';
import { api } from '@/services/api';
import {
  ensureBackendMode,
  getBackendModeSync,
  isLocalhostOrigin,
  subscribeBackendMode,
  type BackendMode,
} from '@/services/backendMode';

type AuthMode = 'login' | 'register' | 'forgot';

export const AuthPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const initialMode = (searchParams.get('mode') as AuthMode) || 'login';
  const redirectTarget = searchParams.get('redirect') || '/app';

  const [mode, setMode] = useState<AuthMode>(
    ['login', 'register', 'forgot'].includes(initialMode) ? initialMode : 'login'
  );
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [resetRequested, setResetRequested] = useState(false);
  const [devResetCodeHint, setDevResetCodeHint] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [backendMode, setBackendMode] = useState<BackendMode>(() => getBackendModeSync());

  useEffect(() => {
    ensureBackendMode().then(setBackendMode);
    return subscribeBackendMode(setBackendMode);
  }, []);

  const { login, register } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      if (mode === 'login') {
        await login(email, password);
        showToast('Welcome back to VYRON', { type: 'success' });
        navigate(redirectTarget, { replace: true });
      } else if (mode === 'register') {
        await register({ email, password, username, displayName });
        showToast('Your VYRON identity is live!', { type: 'success' });
        navigate(redirectTarget, { replace: true });
      } else if (mode === 'forgot') {
        if (!resetRequested) {
          const res = await api.forgotPassword(email);
          setResetRequested(true);
          if (res.devResetCode) setDevResetCodeHint(res.devResetCode);
          showToast('Reset code generated', { description: res.message, type: 'info' });
        } else {
          const res = await api.resetPassword({ code: resetCode, newPassword });
          showToast('Password updated', { description: res.message, type: 'success' });
          setMode('login');
          setResetRequested(false);
          setDevResetCodeHint(null);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="relative min-h-screen flex flex-col justify-between p-4 sm:p-6">
      <ParticleBackground density={28} />

      <div className="relative z-10 max-w-6xl w-full mx-auto flex items-center justify-between">
        <Link
          to="/"
          className="inline-flex items-center gap-2 text-sm font-semibold text-vyron-textMuted hover:text-vyron-text transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Home
        </Link>
        <ThemeToggle />
      </div>

      <motion.div
        initial={{ opacity: 0, y: 18 }}
        animate={{ opacity: 1, y: 0 }}
        className="relative z-10 w-full max-w-md mx-auto my-8"
      >
        <div className="flex justify-center mb-6">
          <VyronLogo size={46} showWordmark showTagline />
        </div>

        <GlassCard glow className="p-6 sm:p-8">
          {backendMode === 'browser' && !isLocalhostOrigin() && (
            <div className="mb-4 rounded-xl bg-amber-500/10 border border-amber-500/35 px-3.5 py-2.5 text-xs text-amber-200">
              <strong>Demo / Same-Browser Mode:</strong> No shared backend is connected on this
              host. Accounts and rooms created here stay only in this browser. Configure{' '}
              <code className="font-mono">VITE_API_URL</code> or Supabase env vars for multi-user
              rooms.
            </div>
          )}
          <div className="flex rounded-2xl bg-[var(--vyron-bg-secondary)] p-1 border border-vyron-border mb-6">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError(null);
              }}
              className={`flex-1 py-2 text-sm font-semibold rounded-xl transition-all cursor-pointer ${
                mode === 'login'
                  ? 'vyron-gradient-bg text-white shadow-glow'
                  : 'text-vyron-textMuted hover:text-vyron-text'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setError(null);
              }}
              className={`flex-1 py-2 text-sm font-semibold rounded-xl transition-all cursor-pointer ${
                mode === 'register'
                  ? 'vyron-gradient-bg text-white shadow-glow'
                  : 'text-vyron-textMuted hover:text-vyron-text'
              }`}
            >
              Create Account
            </button>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'register' && (
              <>
                <Input
                  label="Display Name"
                  placeholder="Aria Vance"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  leftIcon={<Sparkles className="w-4 h-4" />}
                  required
                />
                <Input
                  label="Unique Username"
                  placeholder="ariavance"
                  value={username}
                  onChange={(e) => setUsername(e.target.value.replace(/[^a-zA-Z0-9_]/g, ''))}
                  leftIcon={<AtSign className="w-4 h-4" />}
                  required
                />
              </>
            )}

            <Input
              label={mode === 'login' ? 'Email or Username' : 'Email Address'}
              type={mode === 'login' ? 'text' : 'email'}
              placeholder={mode === 'login' ? 'you@domain.com or @username' : 'you@domain.com'}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              leftIcon={<Mail className="w-4 h-4" />}
              required
            />

            {mode !== 'forgot' && (
              <Input
                label="Password"
                type="password"
                placeholder="Minimum 8 characters"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                leftIcon={<Lock className="w-4 h-4" />}
                required
              />
            )}

            {mode === 'forgot' && resetRequested && (
              <>
                {devResetCodeHint && (
                  <div className="rounded-xl bg-cyan-500/10 border border-cyan-500/30 p-3 text-xs text-cyan-300">
                    Local reset code: <strong className="font-mono">{devResetCodeHint}</strong>
                  </div>
                )}
                <Input
                  label="Reset Code"
                  placeholder="Enter 8-character code"
                  value={resetCode}
                  onChange={(e) => setResetCode(e.target.value.toUpperCase())}
                  leftIcon={<KeyRound className="w-4 h-4" />}
                  required
                />
                <Input
                  label="New Password"
                  type="password"
                  placeholder="Minimum 8 characters"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  leftIcon={<Lock className="w-4 h-4" />}
                  required
                />
              </>
            )}

            {error && (
              <div className="rounded-xl bg-rose-500/15 border border-rose-500/40 px-3.5 py-2.5 text-xs font-medium text-rose-300">
                {error}
              </div>
            )}

            <Button type="submit" loading={submitting} className="w-full" size="lg">
              {mode === 'login' && 'Enter VYRON'}
              {mode === 'register' && 'Create VYRON ID'}
              {mode === 'forgot' && (resetRequested ? 'Confirm Password Reset' : 'Send Reset Code')}
            </Button>

            <div className="flex items-center justify-between text-xs pt-1">
              {mode === 'login' ? (
                <button
                  type="button"
                  onClick={() => {
                    setMode('forgot');
                    setError(null);
                  }}
                  className="text-cyan-400 hover:underline cursor-pointer"
                >
                  Forgot password?
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setMode('login');
                    setResetRequested(false);
                    setError(null);
                  }}
                  className="text-cyan-400 hover:underline cursor-pointer inline-flex items-center gap-1"
                >
                  <User className="w-3.5 h-3.5" /> Back to Sign In
                </button>
              )}
              <span className="text-vyron-textMuted">Protected Session</span>
            </div>
          </form>
        </GlassCard>
      </motion.div>

      <div className="relative z-10 text-center text-xs text-vyron-textMuted">
        VYRON • Where Every Connection Comes Alive
      </div>
    </div>
  );
};
