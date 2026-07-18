import {
  estimateSeconds,
  mockProvider,
  whisperServerProvider,
  workersAiProvider,
  type TranscriptionProvider,
} from '../utils/transcription'
import { addUsedSeconds, clientId, getUsedSeconds } from '../utils/quota'

/** ~12 MB ≈ a bit over 10 minutes of 128 kbps audio. */
const MAX_FILE_BYTES = 12 * 1024 * 1024

/** Whisper's ISO 639-1 codes we expose in the UI. Anything else = auto-detect. */
const SUPPORTED_LANGUAGES = new Set(['en', 'fr', 'es', 'pt', 'ar', 'yo', 'ha', 'sw'])

export default defineEventHandler(async (event) => {
  const config = useRuntimeConfig(event)
  const limitSeconds = config.public.dailyLimitSeconds
  const limitMinutes = Math.round(limitSeconds / 60)
  const cloudflare = event.context.cloudflare

  // Reject oversized uploads before buffering the body.
  const contentLength = Number(getRequestHeader(event, 'content-length'))
  if (Number.isFinite(contentLength) && contentLength > MAX_FILE_BYTES + 4096) {
    throw createError({
      statusCode: 413,
      statusMessage: 'File too large. Keep it under 12 MB (about 10 minutes of compressed audio).',
    })
  }

  const form = await readMultipartFormData(event)
  const filePart = form?.find(part => part.name === 'file' && part.data?.length)
  if (!filePart) {
    throw createError({ statusCode: 400, statusMessage: 'No audio file received.' })
  }
  if (filePart.data.length > MAX_FILE_BYTES) {
    throw createError({
      statusCode: 413,
      statusMessage: 'File too large. Keep it under 12 MB (about 10 minutes of compressed audio).',
    })
  }

  const rawLanguage = form?.find(part => part.name === 'language')?.data?.toString().trim()
  const language = rawLanguage && SUPPORTED_LANGUAGES.has(rawLanguage) ? rawLanguage : undefined
  const clientDuration = Number(form?.find(part => part.name === 'duration')?.data?.toString())
  const contentType = filePart.type ?? 'application/octet-stream'
  const filename = filePart.filename ?? 'audio'

  // The size-based estimate can't be spoofed (bytes are bytes); the
  // client-reported duration is only used when it's LARGER, so it can tighten
  // the estimate but never lower it below the unspoofable floor. Both the
  // admission gate and the billing fallback use this same value, so a client
  // can't slip an oversized file past the gate with duration=1.
  const sizeEstimateSeconds = estimateSeconds(filePart.data.length, contentType, filename)
  const clientSeconds
    = Number.isFinite(clientDuration) && clientDuration > 0 && clientDuration < 7200
      ? Math.round(clientDuration)
      : 0
  const estimatedSeconds = Math.max(sizeEstimateSeconds, clientSeconds)

  // Quota gate — free minutes per user per day. KV read once, reused for the debit.
  const kv = cloudflare?.env.QUOTA
  const id = clientId(event)
  const usedSeconds = await getUsedSeconds(kv, id)
  const remainingSeconds = limitSeconds - usedSeconds
  if (remainingSeconds <= 5) {
    throw createError({
      statusCode: 429,
      statusMessage: `You have used your ${limitMinutes} free minutes for today. Come back tomorrow!`,
    })
  }
  if (estimatedSeconds > remainingSeconds + 30) {
    throw createError({
      statusCode: 429,
      statusMessage: `This file is about ${Math.ceil(estimatedSeconds / 60)} min, but you only have ${Math.ceil(remainingSeconds / 60)} min left today.`,
    })
  }

  const provider = resolveProvider()

  let result
  try {
    result = await provider.transcribe({
      bytes: filePart.data,
      filename,
      contentType,
      language,
    })
  } catch (error) {
    console.error(JSON.stringify({ event: 'transcribe_failed', provider: provider.name, message: (error as Error).message }))
    throw createError({
      statusCode: 502,
      statusMessage: 'Transcription failed. Please try again in a moment.',
    })
  }

  // Bill the backend-measured duration when available; otherwise fall back to
  // the same anti-abuse estimate the gate used.
  const durationSeconds = Math.round(result.durationSeconds ?? estimatedSeconds)
  const totalUsed = await addUsedSeconds(kv, id, durationSeconds, usedSeconds)

  return {
    text: result.text,
    segments: result.segments ?? null,
    durationSeconds,
    detectedLanguage: result.detectedLanguage ?? language ?? null,
    usedSeconds: Math.min(totalUsed, limitSeconds),
    remainingSeconds: Math.max(0, limitSeconds - totalUsed),
    limitSeconds,
  }

  function resolveProvider(): TranscriptionProvider {
    switch (config.transcribeProvider) {
      case 'whisper-server': {
        if (!config.whisperServerUrl) {
          throw createError({ statusCode: 500, statusMessage: 'NUXT_WHISPER_SERVER_URL is not configured.' })
        }
        return whisperServerProvider(config.whisperServerUrl)
      }
      case 'mock':
        return mockProvider()
      default: {
        const ai = cloudflare?.env.AI
        if (!ai) {
          throw createError({
            statusCode: 500,
            statusMessage: 'Workers AI binding unavailable. Locally, set NUXT_TRANSCRIBE_PROVIDER=mock in .env.',
          })
        }
        return workersAiProvider(ai)
      }
    }
  }
})
