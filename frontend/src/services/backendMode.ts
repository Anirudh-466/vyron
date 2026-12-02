import { isSupabaseConfigured } from './supabase';

export type BackendMode = 'supabase' | 'rest' | 'browser';

export function normalizeOriginUrl(raw: string | undefined): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  let withProtocol = trimmed;
  if (!/^https?:\/\//i.test(withProtocol) && !withProtocol.startsWith('/')) {
    const isLocal = /^(localhost|127\.0\.0\.1)(:|\/|$)/i.test(withProtocol);
    withProtocol = `${isLocal ? 'http' : 'https'}://${withProtocol}`;
  }
  return withProtocol.replace(/\/api\/?$/, '').replace(/\/$/, '');
}

export const API_BASE = normalizeOriginUrl(import.meta.env.VITE_API_URL as string | undefined);

let cachedMode: BackendMode | null = isSupabaseConfigured
  ? 'supabase'
  : API_BASE
  ? 'rest'
  : null;
let detectingPromise: Promise<BackendMode> | null = null;
const listeners = new Set<(mode: BackendMode) => void>();

function setCachedMode(mode: BackendMode): BackendMode {
  cachedMode = mode;
  listeners.forEach((fn) => fn(mode));
  return mode;
}

export function subscribeBackendMode(listener: (mode: BackendMode) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getBackendModeSync(): BackendMode {
  if (isSupabaseConfigured) return 'supabase';
  if (API_BASE) return 'rest';
  return cachedMode || 'rest';
}

export function isLocalhostOrigin(): boolean {
  if (typeof window === 'undefined') return true;
  return /^(localhost|127\.0\.0\.1)$/i.test(window.location.hostname);
}

type ProbeResult = 'ok' | 'static' | 'unreachable';

async function probeRestHealth(timeoutMs: number): Promise<ProbeResult> {
  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), timeoutMs);
    const res = await fetch(`${API_BASE}/api/health`, {
      signal: controller.signal,
      cache: 'no-store',
    });
    window.clearTimeout(timer);
    const ct = res.headers.get('content-type') || '';
    if (res.ok && ct.includes('application/json')) return 'ok';
    // Static hosts (e.g., Vercel without backend) immediately serve 404 or index.html
    if (res.status === 404 || (res.ok && ct.includes('text/html'))) return 'static';
    return 'unreachable';
  } catch {
    return 'unreachable';
  }
}

export async function ensureBackendMode(): Promise<BackendMode> {
  if (isSupabaseConfigured) return 'supabase';
  if (API_BASE) {
    if (cachedMode !== 'rest') setCachedMode('rest');
    return 'rest';
  }
  if (cachedMode === 'rest') return 'rest';

  if (cachedMode === 'browser') {
    const token =
      sessionStorage.getItem('vyron_auth_token') ||
      localStorage.getItem('vyron_auth_token') ||
      '';
    if (token.startsWith('local:')) return 'browser';
  }

  if (detectingPromise) return detectingPromise;

  detectingPromise = (async () => {
    // Allow longer patience on deployed origins (e.g., Render/Railway cold starts)
    // while failing fast if the host immediately returns 404 / HTML.
    const timeouts = isLocalhostOrigin() ? [2500, 2500] : [4000, 6000, 8000, 8000];
    for (let i = 0; i < timeouts.length; i++) {
      const result = await probeRestHealth(timeouts[i]);
      if (result === 'ok') {
        return setCachedMode('rest');
      }
      if (result === 'static') {
        return setCachedMode('browser');
      }
      if (i < timeouts.length - 1) {
        await new Promise((resolve) => window.setTimeout(resolve, 1000));
      }
    }

    return setCachedMode('browser');
  })().finally(() => {
    detectingPromise = null;
  });

  return detectingPromise;
}
