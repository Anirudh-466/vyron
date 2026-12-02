const VYRON_ROOM_CODE_RE = /VYR[\s_-]*RM[\s_-]*([A-Z0-9]{4,12})/i;
const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const SHORT_CODE_RE = /^[A-Z0-9]{6,8}$/i;
const UNICODE_DASH_RE = /[\u2010-\u2015\u2212\uFE58\uFE63\uFF0D]/g;

function sanitizeRoomInput(raw: string): string {
  return raw
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(UNICODE_DASH_RE, '-')
    .trim();
}

export function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
    sanitizeRoomInput(value)
  );
}

/**
 * Extracts a normalized Room ID (VYR-RM-XXXXXX), room UUID, or short code
 * from raw user input or full invite/room URLs.
 */
export function extractRoomIdentifier(raw: string): string {
  const cleaned = sanitizeRoomInput(raw);
  if (!cleaned) return '';

  const codeMatch = cleaned.match(VYRON_ROOM_CODE_RE);
  if (codeMatch) return `VYR-RM-${codeMatch[1].toUpperCase()}`;

  const uuidMatch = cleaned.match(UUID_RE);
  if (uuidMatch) return uuidMatch[0].toLowerCase();

  // Handle full URLs or relative invite paths (e.g. /join/ABC123 or /app/rooms?join=ABC123)
  const urlCandidate = cleaned.match(/https?:\/\/\S+/i)?.[0] || (cleaned.startsWith('/') ? cleaned : '');
  if (urlCandidate) {
    try {
      const parsed = new URL(urlCandidate, 'https://vyron.local');
      const queryVal =
        parsed.searchParams.get('join') ||
        parsed.searchParams.get('room') ||
        parsed.searchParams.get('code');
      if (queryVal) {
        const inner = sanitizeRoomInput(decodeURIComponent(queryVal));
        if (inner && inner !== cleaned) {
          return extractRoomIdentifier(inner);
        }
      }
      const segments = parsed.pathname.split('/').filter(Boolean);
      const last = segments[segments.length - 1];
      if (last && !['rooms', 'join', 'app'].includes(last.toLowerCase())) {
        const decoded = sanitizeRoomInput(decodeURIComponent(last));
        if (decoded && decoded !== cleaned) {
          return extractRoomIdentifier(decoded);
        }
      }
    } catch {
      // Not a parseable URL; fall through
    }
  }

  return cleaned.replace(/^["'`(<[]+|["'`>)\]]+$/g, '').trim().toUpperCase();
}

export function normalizeShortRoomCode(identifier: string): string {
  const trimmed = sanitizeRoomInput(identifier);
  const prefixedMatch = trimmed.match(/^VYR[\s_-]*RM[\s_-]*([A-Z0-9]{4,12})$/i);
  if (prefixedMatch) {
    return `VYR-RM-${prefixedMatch[1].toUpperCase()}`;
  }
  if (SHORT_CODE_RE.test(trimmed)) {
    return `VYR-RM-${trimmed.toUpperCase()}`;
  }
  return trimmed;
}
