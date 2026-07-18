import type { H3Event } from 'h3'
import type { KVNamespace } from '@cloudflare/workers-types'

/**
 * Daily free-quota tracking. No accounts, so users are identified by IP.
 * Usage is stored per IP per UTC day and expires automatically.
 *
 * Known limit: KV has no atomic increment, so concurrent requests from the
 * same IP can race the read-modify-write and briefly exceed the daily cap.
 * Acceptable for a best-effort free allowance; a paid product would use a
 * Durable Object counter instead.
 */

const TWO_DAYS_SECONDS = 172_800

/** In-memory fallback so local dev works without any Cloudflare bindings. */
const devUsage = new Map<string, number>()

const LOOPBACK = new Set(['::1', '127.0.0.1', '::ffff:127.0.0.1'])

export function clientId(event: H3Event): string {
  const ip = getRequestHeader(event, 'cf-connecting-ip')
    ?? getRequestIP(event, { xForwardedFor: true })
  // In production Cloudflare always provides cf-connecting-ip. Locally the dev
  // proxy is inconsistent about forwarding headers, so collapse loopback
  // traffic into one shared bucket.
  return ip && !LOOPBACK.has(ip) ? ip : 'local'
}

function todayKey(id: string): string {
  return `quota:${id}:${new Date().toISOString().slice(0, 10)}`
}

function warnIfUnbound(kv: KVNamespace | undefined) {
  if (!kv && !import.meta.dev) {
    console.error(JSON.stringify({
      event: 'quota_kv_missing',
      hint: 'QUOTA KV binding is not configured — quota falls back to per-isolate memory and is NOT enforced across isolates.',
    }))
  }
}

export async function getUsedSeconds(kv: KVNamespace | undefined, id: string): Promise<number> {
  warnIfUnbound(kv)
  const key = todayKey(id)
  if (!kv) return devUsage.get(key) ?? 0
  const value = await kv.get(key)
  return value ? Number(value) || 0 : 0
}

/**
 * Record usage on top of a baseline read earlier in the same request —
 * one KV read per request instead of two.
 */
export async function addUsedSeconds(
  kv: KVNamespace | undefined,
  id: string,
  seconds: number,
  baselineUsedSeconds: number,
): Promise<number> {
  const key = todayKey(id)
  const used = baselineUsedSeconds + Math.max(0, Math.round(seconds))
  if (kv) {
    await kv.put(key, String(used), { expirationTtl: TWO_DAYS_SECONDS })
  } else {
    devUsage.set(key, used)
  }
  return used
}
