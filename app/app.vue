<script setup lang="ts">
import {
  SelectContent,
  SelectIcon,
  SelectItem,
  SelectItemText,
  SelectPortal,
  SelectRoot,
  SelectTrigger,
  SelectValue,
  SelectViewport,
} from 'reka-ui'
import { useClipboard } from '@vueuse/core'
import {
  IconBrandGithub,
  IconCheck,
  IconChevronDown,
  IconClock,
  IconCoffee,
  IconCopy,
  IconDownload,
  IconFileMusic,
  IconWaveSine,
  IconX,
} from '@tabler/icons-vue'

interface TranscriptSegment {
  start: number
  end: number
  text: string
}

interface TranscribeResponse {
  text: string
  segments: TranscriptSegment[] | null
  durationSeconds: number
  detectedLanguage: string | null
  usedSeconds: number
  remainingSeconds: number
  limitSeconds: number
}

const AUDIO_EXTENSIONS = ['mp3', 'm4a', 'wav', 'ogg', 'oga', 'opus', 'aac', 'flac', 'webm']
const AUDIO_EXT_RE = new RegExp(`\\.(${AUDIO_EXTENSIONS.join('|')})$`, 'i')
const FILE_ACCEPT = ['audio/*', ...AUDIO_EXTENSIONS.map(ext => `.${ext}`)].join(',')

const LANGUAGES = [
  { value: 'auto', label: 'Auto-detect' },
  { value: 'en', label: 'English' },
  { value: 'fr', label: 'French' },
  { value: 'es', label: 'Spanish' },
  { value: 'pt', label: 'Portuguese' },
  { value: 'ar', label: 'Arabic' },
  { value: 'yo', label: 'Yoruba' },
  { value: 'ha', label: 'Hausa' },
  { value: 'sw', label: 'Swahili' },
]

const file = shallowRef<File | null>(null)
const fileDuration = ref<number | null>(null)
const language = ref('auto')
const busy = ref(false)
const dragging = ref(false)
const errorMessage = ref('')
const result = ref<TranscribeResponse | null>(null)
const showTimestamps = ref(false)
const fileInput = ref<HTMLInputElement | null>(null)

const { copy: copyToClipboard, copied } = useClipboard({ copiedDuring: 1600 })

const appConfig = useRuntimeConfig()

// Structured data — lets search engines render Freescribe as a free web app.
useHead({
  script: [
    {
      type: 'application/ld+json',
      innerHTML: JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'WebApplication',
        'name': 'Freescribe',
        'applicationCategory': 'MultimediaApplication',
        'operatingSystem': 'Any',
        'description': 'Free, open-source audio transcription. Turn voice notes and recordings into text — no account, nothing stored.',
        'url': appConfig.public.siteUrl,
        'offers': { '@type': 'Offer', 'price': '0', 'priceCurrency': 'USD' },
      }),
    },
  ],
})
// Per-visitor data with a sane default — no reason to block first paint on it.
const { data: quota, refresh: refreshQuota } = useFetch('/api/quota', { server: false, lazy: true })

const remainingSeconds = computed(() =>
  quota.value?.remainingSeconds ?? appConfig.public.dailyLimitSeconds)
const limitSeconds = computed(() =>
  quota.value?.limitSeconds ?? appConfig.public.dailyLimitSeconds)
const quotaExhausted = computed(() => remainingSeconds.value <= 5)

const hasTimestamps = computed(() => (result.value?.segments?.length ?? 0) > 0)

// The transcript as shown/copied/downloaded — plain, or one line per segment
// prefixed with its start time, when timestamps are toggled on.
const displayText = computed(() => {
  if (!result.value) return ''
  if (showTimestamps.value && result.value.segments?.length) {
    return result.value.segments
      .map(seg => `[${formatClock(seg.start)}] ${seg.text}`)
      .join('\n')
  }
  return result.value.text
})

function formatClock(totalSeconds: number): string {
  const seconds = Math.max(0, Math.round(totalSeconds))
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}

function formatSize(bytes: number): string {
  return bytes >= 1024 * 1024
    ? `${(bytes / (1024 * 1024)).toFixed(1)} MB`
    : `${Math.ceil(bytes / 1024)} KB`
}

function readDuration(audioFile: File): Promise<number | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(audioFile)
    const probe = new Audio()
    probe.preload = 'metadata'
    probe.onloadedmetadata = () => {
      URL.revokeObjectURL(url)
      resolve(Number.isFinite(probe.duration) ? probe.duration : null)
    }
    probe.onerror = () => {
      URL.revokeObjectURL(url)
      resolve(null)
    }
    probe.src = url
  })
}

async function setFile(candidate: File | undefined) {
  if (!candidate) return
  if (!candidate.type.startsWith('audio/') && !AUDIO_EXT_RE.test(candidate.name)) {
    errorMessage.value = 'That does not look like an audio file.'
    return
  }
  errorMessage.value = ''
  result.value = null
  file.value = candidate
  fileDuration.value = await readDuration(candidate)
}

function onDrop(event: DragEvent) {
  dragging.value = false
  void setFile(event.dataTransfer?.files?.[0])
}

function onPick(event: Event) {
  const target = event.target as HTMLInputElement
  void setFile(target.files?.[0] ?? undefined)
  target.value = ''
}

async function transcribe() {
  if (!file.value || busy.value) return
  busy.value = true
  errorMessage.value = ''
  try {
    const form = new FormData()
    form.append('file', file.value)
    if (language.value !== 'auto') form.append('language', language.value)
    if (fileDuration.value) form.append('duration', String(fileDuration.value))

    result.value = await $fetch<TranscribeResponse>('/api/transcribe', {
      method: 'POST',
      body: form,
    })
    // Keep the quota display truthful even after the result card is reset.
    quota.value = {
      limitSeconds: result.value.limitSeconds,
      usedSeconds: result.value.usedSeconds,
      remainingSeconds: result.value.remainingSeconds,
    }
  } catch (error) {
    const err = error as { data?: { statusMessage?: string }, statusMessage?: string }
    errorMessage.value = err.data?.statusMessage ?? err.statusMessage ?? 'Something went wrong. Please try again.'
    await refreshQuota()
  } finally {
    busy.value = false
  }
}

async function copyTranscript() {
  if (!result.value) return
  await copyToClipboard(displayText.value)
}

function downloadTranscript() {
  if (!result.value || !file.value) return
  const stem = file.value.name.replace(/\.[^.]+$/, '') || 'transcript'
  const suffix = showTimestamps.value && hasTimestamps.value ? '-timestamps' : ''
  const blob = new Blob([displayText.value], { type: 'text/plain;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `${stem}${suffix}.txt`
  link.click()
  URL.revokeObjectURL(url)
}

function reset() {
  file.value = null
  fileDuration.value = null
  result.value = null
  showTimestamps.value = false
  errorMessage.value = ''
}
</script>

<template>
  <div class="page">
    <main class="shell">
      <header class="hero">
        <p class="badge">Free · Open source · No accounts</p>
        <h1 class="title">
          Voice to text,<br><em>openly.</em>
        </h1>
        <p class="lede">
          Drop in a voice note or recording and get clean text back.
          Your audio is never stored. Everyone gets {{ Math.round(limitSeconds / 60) }} free minutes a day.
        </p>
      </header>

      <section
        class="card"
        :class="{ dragover: dragging && file }"
        @dragover.prevent="dragging = true"
        @dragleave="dragging = false"
        @drop.prevent="onDrop"
      >
        <p class="step"><em>01</em> — Audio</p>

        <div
          v-if="!file"
          class="dropzone"
          :class="{ dragging }"
          @click="fileInput?.click()"
        >
          <IconWaveSine :size="26" :stroke-width="1.5" class="dropzone-icon" />
          <p class="dropzone-title">Drop an audio file here</p>
          <p class="dropzone-hint">or click to choose — WhatsApp voice notes (.opus), mp3, m4a, wav… up to 12 MB (~10 min compressed)</p>
        </div>

        <div v-else class="filerow">
          <div class="filetile" aria-hidden="true">
            <IconFileMusic :size="20" :stroke-width="1.6" />
          </div>
          <div class="filemeta">
            <p class="filename">{{ file.name }}</p>
            <p class="filehint">
              {{ formatSize(file.size) }}<span v-if="fileDuration"> · {{ formatClock(fileDuration) }}</span>
            </p>
          </div>
          <div class="fileactions">
            <button class="btn ghost small" type="button" @click="fileInput?.click()">Change</button>
            <button class="btn ghost small iconbtn" type="button" aria-label="Remove file" title="Remove file" @click="reset">
              <IconX :size="16" :stroke-width="1.9" />
            </button>
          </div>
        </div>

        <input ref="fileInput" type="file" :accept="FILE_ACCEPT" hidden @change="onPick">

        <div class="controls">
          <SelectRoot v-model="language">
            <SelectTrigger class="select" aria-label="Spoken language">
              <SelectValue placeholder="Auto-detect" />
              <SelectIcon class="select-caret">
                <IconChevronDown :size="15" :stroke-width="1.9" />
              </SelectIcon>
            </SelectTrigger>
            <SelectPortal>
              <SelectContent class="select-content" position="popper" :side-offset="6">
                <SelectViewport class="select-viewport">
                  <SelectItem
                    v-for="option in LANGUAGES"
                    :key="option.value"
                    :value="option.value"
                    class="select-item"
                  >
                    <SelectItemText>{{ option.label }}</SelectItemText>
                  </SelectItem>
                </SelectViewport>
              </SelectContent>
            </SelectPortal>
          </SelectRoot>

          <button
            class="btn primary"
            type="button"
            :disabled="!file || busy || quotaExhausted"
            @click="transcribe"
          >
            <span v-if="busy" class="wave" aria-hidden="true"><i /><i /><i /><i /></span>
            {{ busy ? 'Transcribing…' : 'Transcribe' }}
          </button>
        </div>

        <Transition name="snap">
          <p v-if="errorMessage" class="error" role="alert">{{ errorMessage }}</p>
        </Transition>

        <div class="quota">
          <div class="quota-bar" aria-hidden="true">
            <div class="quota-fill" :style="{ transform: `scaleX(${remainingSeconds / limitSeconds})` }" />
          </div>
          <p class="quota-text">
            <template v-if="quotaExhausted">
              You've used today's free minutes — come back tomorrow.
            </template>
            <template v-else>
              {{ formatClock(remainingSeconds) }} of your {{ Math.round(limitSeconds / 60) }} free minutes left today
            </template>
          </p>
        </div>
      </section>

      <Transition name="rise">
        <section v-if="result" class="card">
          <div class="transcript-head">
            <p class="step"><em>02</em> — Transcript</p>
            <button
              v-if="hasTimestamps"
              class="tstoggle"
              type="button"
              role="switch"
              :aria-checked="showTimestamps"
              @click="showTimestamps = !showTimestamps"
            >
              <IconClock :size="14" :stroke-width="1.8" />
              Timestamps
              <span class="tstoggle-track" :class="{ on: showTimestamps }" aria-hidden="true">
                <span class="tstoggle-knob" />
              </span>
            </button>
          </div>

          <div v-if="showTimestamps && result.segments" class="transcript segmented">
            <p v-for="(seg, i) in result.segments" :key="i" class="tsline">
              <span class="tstime">{{ formatClock(seg.start) }}</span>
              <span>{{ seg.text }}</span>
            </p>
          </div>
          <p v-else class="transcript">{{ result.text }}</p>

          <div class="resultbar">
            <p class="resultmeta">
              {{ formatClock(result.durationSeconds) }}<span v-if="result.detectedLanguage"> · {{ result.detectedLanguage }}</span>
            </p>
            <div class="actions">
              <button class="btn ghost small" type="button" @click="copyTranscript">
                <span class="iconswap" aria-hidden="true">
                  <IconCopy :size="15" :stroke-width="1.8" class="iconswap-item" :class="{ shown: !copied }" />
                  <IconCheck :size="15" :stroke-width="1.8" class="iconswap-item" :class="{ shown: copied }" />
                </span>
                {{ copied ? 'Copied' : 'Copy' }}
              </button>
              <button class="btn primary small" type="button" @click="downloadTranscript">
                <IconDownload :size="15" :stroke-width="1.8" />
                Download .txt
              </button>
            </div>
          </div>
        </section>
      </Transition>

      <footer class="foot">
        <p class="foot-note">
          Free for everyone, forever. If it helps you, you can help keep it running:
        </p>
        <div class="foot-links">
          <a class="btn accent small" href="https://buymeacoffee.com/the_olusolar" target="_blank" rel="noopener">
            <IconCoffee :size="15" :stroke-width="1.8" />
            Buy me a coffee
          </a>
          <a class="btn ghost small" href="https://github.com/solamichealolawale/freescribe" target="_blank" rel="noopener">
            <IconBrandGithub :size="15" :stroke-width="1.8" />
            View on GitHub
          </a>
        </div>
        <p class="foot-fine">
          Audio is transcribed in memory and never stored. Open-source Whisper under the hood.
        </p>
      </footer>
    </main>
  </div>
</template>

<style>
* { margin: 0; padding: 0; box-sizing: border-box; }

:root {
  --bg: #f2f0ec;
  --card: #fbfaf8;
  --ink: #141310;
  --muted: #77736b;
  --line: #e6e2da;
  --pink: #f7c9dd;
  --ease-out: cubic-bezier(0.23, 1, 0.32, 1);
}

html {
  -webkit-font-smoothing: antialiased;
  -moz-osx-font-smoothing: grayscale;
}

body {
  font-family: 'Albert Sans', system-ui, sans-serif;
  color: var(--ink);
  background:
    radial-gradient(60rem 30rem at 85% -5%, rgba(247, 201, 221, 0.55), transparent 60%),
    radial-gradient(50rem 28rem at 0% 0%, rgba(214, 200, 245, 0.5), transparent 55%),
    var(--bg);
  min-height: 100vh;
}

/* Film grain — kills the airbrushed flatness. */
body::after {
  content: '';
  position: fixed;
  inset: 0;
  z-index: 9999;
  pointer-events: none;
  opacity: 0.045;
  background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160' viewBox='0 0 160 160'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.8' numOctaves='2' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='160' height='160' filter='url(%23n)'/%3E%3C/svg%3E");
}

::selection { background: var(--pink); }

.shell {
  max-width: 40rem;
  margin: 0 auto;
  padding: 5rem 1.25rem 4rem;
}

.hero { margin-bottom: 2.5rem; }

.badge {
  display: inline-block;
  font-size: 0.72rem;
  font-weight: 600;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: var(--muted);
  background: var(--card);
  border: 1px solid var(--line);
  border-radius: 999px;
  padding: 0.35rem 0.85rem;
  margin-bottom: 1.5rem;
  transform: rotate(-1.4deg);
}

.title {
  font-family: 'Instrument Serif', Georgia, serif;
  font-weight: 400;
  font-size: clamp(3rem, 9vw, 4.6rem);
  line-height: 0.98;
  letter-spacing: -0.02em;
  margin-bottom: 1.25rem;
  text-wrap: balance;
}

.title em { font-style: italic; }

.lede {
  font-size: 0.95rem;
  line-height: 1.6;
  color: var(--muted);
  max-width: 30rem;
  text-wrap: pretty;
}

.card {
  /* Concentric radius: outer = inner (1rem) + padding */
  --card-pad: 1.5rem;
  background: var(--card);
  border: 1px solid var(--line);
  border-radius: calc(1rem + var(--card-pad));
  padding: var(--card-pad);
  margin-bottom: 1.25rem;
  box-shadow:
    0 1px 2px rgba(20, 19, 16, 0.03),
    0 4px 16px rgba(20, 19, 16, 0.04);
  transition: border-color 0.15s ease;
}

/* Dropping onto the card replaces the selected file (TinyPNG-style). */
.card.dragover { border-color: var(--ink); }

.step {
  font-size: 0.7rem;
  font-weight: 600;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--muted);
  margin-bottom: 1rem;
}

.step em {
  font-family: 'Instrument Serif', Georgia, serif;
  font-style: italic;
  font-size: 0.9rem;
  letter-spacing: 0;
  color: var(--ink);
}

.dropzone {
  border: 1.5px dashed #d5d0c6;
  border-radius: 1rem;
  padding: 2.5rem 1.5rem;
  text-align: center;
  cursor: pointer;
  transition: border-color 0.15s ease, background-color 0.15s ease;
}

.dropzone.dragging {
  border-color: var(--ink);
  background: #f6f4f0;
}

/* Keep drag highlight steady while moving over the dropzone's text. */
.dropzone > * { pointer-events: none; }

.dropzone-icon { color: var(--muted); margin-bottom: 0.5rem; }

.dropzone-title {
  font-family: 'Instrument Serif', Georgia, serif;
  font-size: 1.5rem;
}

.dropzone-hint { font-size: 0.8rem; color: var(--muted); margin-top: 0.4rem; text-wrap: pretty; }

.filerow {
  display: flex;
  align-items: center;
  gap: 0.9rem;
  border: 1px solid var(--line);
  border-radius: 1rem;
  padding: 0.9rem 1rem;
}

.filetile {
  flex: none;
  display: grid;
  place-items: center;
  width: 2.6rem;
  height: 2.6rem;
  border-radius: 0.65rem;
  background: var(--bg);
  border: 1px solid var(--line);
  color: var(--muted);
}

.filemeta { flex: 1; min-width: 0; }

.fileactions { display: flex; gap: 0.5rem; flex: none; }

.iconbtn {
  padding: 0.5rem 0.7rem;
  line-height: 1;
}

.filename { font-weight: 500; font-size: 0.9rem; word-break: break-all; }
.filehint {
  font-size: 0.78rem;
  color: var(--muted);
  margin-top: 0.15rem;
  font-variant-numeric: tabular-nums;
}

.controls {
  display: flex;
  gap: 0.75rem;
  margin-top: 1.25rem;
  flex-wrap: wrap;
}

.select {
  font: inherit;
  font-size: 0.85rem;
  font-weight: 500;
  color: var(--ink);
  background: var(--card);
  border: 1px solid var(--line);
  border-radius: 999px;
  padding: 0.75rem 1.1rem;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.6rem;
  min-width: 10.5rem;
  transition: border-color 0.12s ease;
}


.select-caret {
  display: inline-flex;
  color: var(--muted);
}

/* The language menu grows out of its trigger (origin-aware), not from screen center. */
.select-content {
  z-index: 10;
  min-width: var(--reka-select-trigger-width);
  background: var(--card);
  border: 1px solid var(--line);
  border-radius: 1rem;
  box-shadow:
    0 2px 6px rgba(20, 19, 16, 0.05),
    0 12px 32px rgba(20, 19, 16, 0.1);
  transform-origin: var(--reka-select-content-transform-origin);
  animation: select-pop 0.16s cubic-bezier(0.2, 0, 0, 1);
}

@keyframes select-pop {
  from {
    opacity: 0;
    transform: scale(0.96) translateY(-3px);
  }
}

.select-viewport { padding: 0.35rem; }

.select-item {
  font-size: 0.85rem;
  padding: 0.5rem 0.85rem;
  border-radius: 0.65rem;
  cursor: pointer;
  outline: none;
  user-select: none;
}

.select-item[data-highlighted] { background: #f0ede7; }
.select-item[data-state='checked'] { font-weight: 600; }

.btn {
  font: inherit;
  font-size: 0.85rem;
  font-weight: 500;
  border-radius: 999px;
  border: 1px solid transparent;
  padding: 0.75rem 1.5rem;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.45rem;
  text-decoration: none;
  position: relative;
  transition: transform 0.1s ease-out, opacity 0.12s ease, border-color 0.12s ease;
}

/* Extend small controls to a ≥40px hit area without moving pixels. */
.btn.small::after {
  content: '';
  position: absolute;
  inset: -6px 0;
}

.btn:active:not(:disabled) { transform: scale(0.96); }
.btn:disabled { opacity: 0.4; cursor: not-allowed; }

.btn.primary { background: var(--ink); color: #fff; flex: 1; }
.btn.ghost { background: var(--card); border-color: var(--line); color: var(--ink); }
.btn.accent { background: var(--pink); color: var(--ink); }

/* Hover motion only where a real pointer exists — touch fires false hovers on tap. */
@media (hover: hover) and (pointer: fine) {
  .dropzone:hover {
    border-color: var(--ink);
    background: #f6f4f0;
  }
  .select:hover { border-color: var(--ink); }
  .btn.primary:hover:not(:disabled) { opacity: 0.85; }
  .btn.ghost:hover { border-color: var(--ink); }
  .btn.accent:hover { opacity: 0.85; }
}

.btn.small { padding: 0.5rem 1rem; font-size: 0.8rem; flex: none; }

/* Waveform "working" indicator — the audio motif instead of a generic spinner. */
.wave {
  display: inline-flex;
  align-items: center;
  gap: 2.5px;
  height: 14px;
}

.wave i {
  width: 2.5px;
  height: 14px;
  border-radius: 2px;
  background: rgba(255, 255, 255, 0.9);
  animation: wave-bar 0.9s ease-in-out infinite;
  transform: scaleY(0.3);
}

.wave i:nth-child(2) { animation-delay: 0.12s; }
.wave i:nth-child(3) { animation-delay: 0.24s; }
.wave i:nth-child(4) { animation-delay: 0.36s; }

@keyframes wave-bar {
  0%, 100% { transform: scaleY(0.3); }
  50% { transform: scaleY(1); }
}

/* Copy → Copied icon cross-fade (scale + blur, both icons stay in the DOM). */
.iconswap {
  position: relative;
  display: inline-flex;
  width: 15px;
  height: 15px;
}

.iconswap-item {
  position: absolute;
  inset: 0;
  opacity: 0;
  transform: scale(0.25);
  filter: blur(4px);
  transition: opacity 0.2s var(--ease-out), transform 0.2s var(--ease-out), filter 0.2s var(--ease-out);
}

.iconswap-item.shown {
  opacity: 1;
  transform: scale(1);
  filter: blur(0);
}

.error {
  margin-top: 1rem;
  font-size: 0.83rem;
  color: #a03b2e;
  background: #f9e9e5;
  border: 1px solid #efd4cd;
  border-radius: 1rem;
  padding: 0.7rem 1rem;
}

.quota { margin-top: 1.5rem; }

.quota-bar {
  height: 4px;
  background: var(--line);
  border-radius: 999px;
  overflow: hidden;
}

.quota-fill {
  height: 100%;
  width: 100%;
  background: var(--ink);
  border-radius: 999px;
  transform-origin: left;
  transition: transform 0.25s var(--ease-out);
}

.quota-text {
  font-size: 0.75rem;
  color: var(--muted);
  margin-top: 0.5rem;
  font-variant-numeric: tabular-nums;
}

.transcript-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
}

.transcript-head .step { margin-bottom: 0; }

.tstoggle {
  font: inherit;
  font-size: 0.78rem;
  font-weight: 500;
  color: var(--muted);
  background: none;
  border: none;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  padding: 0.25rem 0;
}

.tstoggle-track {
  width: 30px;
  height: 17px;
  border-radius: 999px;
  background: var(--line);
  padding: 2px;
  transition: background-color 0.16s var(--ease-out);
}

.tstoggle-track.on { background: var(--ink); }

.tstoggle-knob {
  display: block;
  width: 13px;
  height: 13px;
  border-radius: 50%;
  background: #fff;
  transition: transform 0.16s var(--ease-out);
}

.tstoggle-track.on .tstoggle-knob { transform: translateX(13px); }

.transcript {
  margin-top: 1rem;
  font-size: 0.95rem;
  line-height: 1.7;
  white-space: pre-wrap;
}

.transcript.segmented { white-space: normal; }

.tsline {
  display: flex;
  gap: 0.85rem;
  padding: 0.3rem 0;
}

.tsline + .tsline { border-top: 1px solid var(--line); }

.tstime {
  flex: none;
  font-size: 0.78rem;
  font-variant-numeric: tabular-nums;
  color: var(--muted);
  padding-top: 0.15rem;
  min-width: 2.8rem;
}

.resultbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  flex-wrap: wrap;
  margin-top: 1.5rem;
  padding-top: 1.25rem;
  border-top: 1px solid var(--line);
}

.resultmeta { font-size: 0.78rem; color: var(--muted); font-variant-numeric: tabular-nums; }
.actions { display: flex; gap: 0.6rem; }

.foot { margin-top: 3rem; text-align: center; }
.foot-note { font-size: 0.85rem; color: var(--muted); margin-bottom: 1rem; text-wrap: pretty; }
.foot-links { display: flex; justify-content: center; gap: 0.6rem; flex-wrap: wrap; }
.foot-fine { font-size: 0.72rem; color: var(--muted); margin-top: 1.5rem; text-wrap: pretty; }

/* Enter/exit for the transcript card: staggered rise in, soft fade out. */
.rise-enter-active {
  transition: opacity 0.3s var(--ease-out), transform 0.3s var(--ease-out);
}

.rise-enter-from {
  opacity: 0;
  transform: translateY(10px);
}

.rise-enter-active .step,
.rise-enter-active .transcript,
.rise-enter-active .resultbar {
  transition: opacity 0.28s var(--ease-out), transform 0.28s var(--ease-out);
}

.rise-enter-active .transcript { transition-delay: 0.05s; }
.rise-enter-active .resultbar { transition-delay: 0.1s; }

.rise-enter-from .step,
.rise-enter-from .transcript,
.rise-enter-from .resultbar {
  opacity: 0;
  transform: translateY(6px);
}

.rise-leave-active {
  transition: opacity 0.16s var(--ease-out), transform 0.16s var(--ease-out);
}

.rise-leave-to {
  opacity: 0;
  transform: translateY(4px);
}

/* Errors are system feedback — they snap in fast. */
.snap-enter-active {
  transition: opacity 0.18s var(--ease-out), transform 0.18s var(--ease-out);
}

.snap-enter-from {
  opacity: 0;
  transform: translateY(3px);
}

.snap-leave-active { transition: opacity 0.12s var(--ease-out); }
.snap-leave-to { opacity: 0; }

@media (max-width: 480px) {
  .shell { padding-top: 3.5rem; }
  .card { --card-pad: 1.25rem; }
}

/* Reduced motion = gentler, not zero: keep opacity fades, drop movement/scale/blur. */
@media (prefers-reduced-motion: reduce) {
  .rise-enter-from,
  .rise-enter-from .step,
  .rise-enter-from .transcript,
  .rise-enter-from .resultbar,
  .rise-leave-to,
  .snap-enter-from {
    transform: none;
  }

  .select-content { animation: none; }
  .wave i { animation: none; transform: scaleY(0.55); }
  .iconswap-item { transform: scale(1); filter: none; transition-property: opacity; }
  .btn:active:not(:disabled) { transform: none; }
  .quota-fill { transition: none; }
}
</style>
