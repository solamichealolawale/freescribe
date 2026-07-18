import type { H3Event } from 'h3'
import type { KVNamespace } from '@cloudflare/workers-types'

/**
 * Daily free-quota tracking. No accounts, so users are identified by IP.
 * Usage is stored per IP per UTC day and expires automatically.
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

export async function getUsedSeconds(kv: KVNamespace | undefined, id: string): Promise<number> {
  const key = todayKey(id)
  if (!kv) return devUsage.get(key) ?? 0
  const value = await kv.get(key)
  return value ? Number(value) || 0 : 0
}

export async function addUsedSeconds(
  kv: KVNamespace | undefined,
  id: string,
  seconds: number,
): Promise<number> {
  const key = todayKey(id)
  const used = (await getUsedSeconds(kv, id)) + Math.max(0, Math.round(seconds))
  if (kv) {
    await kv.put(key, String(used), { expirationTtl: TWO_DAYS_SECONDS })
  } else {
    devUsage.set(key, used)
  }
  return used
}
