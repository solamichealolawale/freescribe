import nitroCloudflareBindings from 'nitro-cloudflare-dev'

export default defineNuxtConfig({
  compatibilityDate: '2026-07-18',
  devtools: { enabled: false },

  nitro: {
    preset: 'cloudflare_module',
    modules: [nitroCloudflareBindings],
  },

  runtimeConfig: {
    // 'workers-ai' (Cloudflare, default) | 'whisper-server' (self-hosted VPS) | 'mock' (local dev)
    // Override with NUXT_TRANSCRIBE_PROVIDER
    transcribeProvider: 'workers-ai',
    // Base URL of a self-hosted whisper.cpp server (only used by 'whisper-server')
    // Override with NUXT_WHISPER_SERVER_URL
    whisperServerUrl: '',
    public: {
      // Daily free allowance per user, in seconds (10 minutes)
      dailyLimitSeconds: 600,
    },
  },

  app: {
    head: {
      title: 'Freescribe — free, open transcription',
      meta: [
        { name: 'viewport', content: 'width=device-width, initial-scale=1' },
        {
          name: 'description',
          content:
            'Turn audio into text, freely. Open-source transcription with no accounts, no uploads kept, no paywall.',
        },
      ],
      link: [
        { rel: 'preconnect', href: 'https://fonts.googleapis.com' },
        { rel: 'preconnect', href: 'https://fonts.gstatic.com', crossorigin: '' },
        {
          rel: 'stylesheet',
          href: 'https://fonts.googleapis.com/css2?family=Instrument+Serif:ital@0;1&family=Albert+Sans:wght@400;500;600&display=swap',
        },
      ],
    },
  },
})
