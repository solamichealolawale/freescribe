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

export default defineEventHandler(async (event) => {
  const config = useRuntimeConfig(event)
  const limitSeconds = config.public.dailyLimitSeconds
  const cloudflare = event.context.cloudflare

  const form = await readMultipartFormData(event)
  const filePart = form?.find(part => part.name === 'file' && part.data?.length)
  if (!filePart) {
    throw createError({ statusCode: 400, statusMessage: 'No audio file received.' })
  }
  if (filePart.data.length > MAX_FILE_BYTES) {
    throw createError({
      statusCode: 413,
      statusMessage: 'File too large. Keep it under 12 MB (about 10 minutes of audio).',
    })
  }

  const language = form?.find(part => part.name === 'language')?.data?.toString().trim() || undefined
  const clientDuration = Number(form?.find(part => part.name === 'duration')?.data?.toString())
  const contentType = filePart.type ?? 'application/octet-stream'
  const filename = filePart.filename ?? 'audio'

  const estimatedSeconds
    = Number.isFinite(clientDuration) && clientDuration > 0 && clientDuration < 7200
      ? Math.round(clientDuration)
      : estimateSeconds(filePart.data.length, contentType, filename)

  // Quota gate — 10 free minutes per user per day.
  const kv = cloudflare?.env.QUOTA
  const id = clientId(event)
  const usedSeconds = await getUsedSeconds(kv, id)
  const remainingSeconds = limitSeconds - usedSeconds
  if (remainingSeconds <= 5) {
    throw createError({
      statusCode: 429,
      statusMessage: 'You have used your 10 free minutes for today. Come back tomorrow!',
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

  const durationSeconds = Math.round(result.durationSeconds ?? estimatedSeconds)
  const totalUsed = await addUsedSeconds(kv, id, durationSeconds)

  return {
    text: result.text,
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
