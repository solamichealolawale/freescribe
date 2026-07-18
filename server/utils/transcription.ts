import { Buffer } from 'node:buffer'
import type { Ai } from '@cloudflare/workers-types'

/**
 * The transcription contract.
 *
 * Every backend (Cloudflare Workers AI today, a self-hosted whisper.cpp or Go
 * service on a VPS tomorrow) implements this one function. Swapping backends
 * is a config change (NUXT_TRANSCRIBE_PROVIDER), never a rewrite.
 */
export interface TranscribeInput {
  bytes: Uint8Array
  filename: string
  contentType: string
  /** ISO 639-1 code, e.g. "en", "yo". Omit for auto-detect. */
  language?: string
}

export interface TranscribeResult {
  text: string
  /** Actual audio duration in seconds when the backend reports it. */
  durationSeconds?: number
  detectedLanguage?: string
}

export interface TranscriptionProvider {
  name: string
  transcribe(input: TranscribeInput): Promise<TranscribeResult>
}

/**
 * Rough duration estimate from file size, used for quota pre-checks and as a
 * floor when a backend doesn't report duration. Bitrates differ wildly by
 * format — WhatsApp voice notes are ~16 kbps opus, MediaRecorder webm is
 * ~96-128 kbps, music mp3s ~128 kbps — so pick the assumed rate from the
 * file's type/extension.
 */
export function estimateSeconds(byteLength: number, contentType: string, filename = ''): number {
  const hint = `${contentType} ${filename}`.toLowerCase()
  let bytesPerSecond = 16_000 // ~128 kbps: mp3, m4a, aac and friends
  if (/\bwav\b|\.wav$/.test(hint)) bytesPerSecond = 176_400 // 16-bit 44.1 kHz stereo PCM
  else if (/flac/.test(hint)) bytesPerSecond = 80_000
  else if (/webm/.test(hint)) bytesPerSecond = 12_000 // browser MediaRecorder opus-in-webm
  else if (/opus|ogg|oga/.test(hint)) bytesPerSecond = 4_000 // voice-note range (~32 kbps ceiling)
  return Math.max(1, Math.round(byteLength / bytesPerSecond))
}

interface WhisperTurboOutput {
  text?: string
  segments?: Array<{ start?: number, end?: number, text?: string }>
  transcription_info?: {
    language?: string
    duration?: number
    duration_after_vad?: number
  }
}

/** Cloudflare Workers AI — @cf/openai/whisper-large-v3-turbo (free tier). */
export function workersAiProvider(ai: Ai): TranscriptionProvider {
  return {
    name: 'workers-ai',
    async transcribe({ bytes, language }) {
      const result = (await ai.run('@cf/openai/whisper-large-v3-turbo', {
        audio: Buffer.from(bytes).toString('base64'),
        ...(language ? { language } : {}),
      })) as WhisperTurboOutput

      const text = (result.text ?? result.segments?.map(s => s.text ?? '').join(' ') ?? '').trim()
      const lastSegmentEnd = result.segments?.at(-1)?.end
      return {
        text,
        durationSeconds: result.transcription_info?.duration ?? lastSegmentEnd,
        detectedLanguage: result.transcription_info?.language,
      }
    },
  }
}

/**
 * Self-hosted backend speaking the whisper.cpp server API
 * (`whisper-server` binary: POST /inference, multipart "file" field).
 * A future Go service only needs to expose this same endpoint.
 * verbose_json is requested so the backend reports real duration and
 * detected language — the quota then never has to trust client input.
 */
export function whisperServerProvider(baseUrl: string): TranscriptionProvider {
  return {
    name: 'whisper-server',
    async transcribe({ bytes, filename, contentType, language }) {
      const form = new FormData()
      form.append('file', new File([bytes as BlobPart], filename, { type: contentType }))
      form.append('response_format', 'verbose_json')
      if (language) form.append('language', language)

      const response = await fetch(`${baseUrl.replace(/\/$/, '')}/inference`, {
        method: 'POST',
        body: form,
        signal: AbortSignal.timeout(180_000),
      })
      if (!response.ok) {
        throw new Error(`whisper-server responded ${response.status}`)
      }
      const data = (await response.json()) as { text?: string, duration?: number, language?: string }
      return {
        text: (data.text ?? '').trim(),
        durationSeconds: typeof data.duration === 'number' ? data.duration : undefined,
        detectedLanguage: data.language,
      }
    },
  }
}

/** Local development without a Cloudflare account or a GPU. */
export function mockProvider(): TranscriptionProvider {
  return {
    name: 'mock',
    async transcribe({ filename }) {
      await new Promise(resolve => setTimeout(resolve, 1200))
      return {
        text: `This is a mock transcript of "${filename}". Set NUXT_TRANSCRIBE_PROVIDER=workers-ai (or whisper-server) to get real transcriptions.`,
        detectedLanguage: 'en',
      }
    },
  }
}
