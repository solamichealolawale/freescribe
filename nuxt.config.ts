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
      // Canonical site origin (no trailing slash). Override with NUXT_PUBLIC_SITE_URL.
      siteUrl: 'https://freescribe.app',
    },
  },

  app: {
    head: {
      htmlAttrs: { lang: 'en' },
      title: 'Freescribe — free audio-to-text transcription, no signup',
      meta: [
        { name: 'viewport', content: 'width=device-width, initial-scale=1' },
        {
          name: 'description',
          content:
            'Free, open-source audio transcription. Turn voice notes and recordings into text in your browser — no account, no upload kept, no paywall. Supports WhatsApp voice notes, mp3, m4a, wav and more.',
        },
        { name: 'keywords', content: 'free transcription, audio to text, voice note to text, whatsapp voice note transcribe, speech to text, open source, whisper' },
        { name: 'author', content: 'Sola Micheal Olawale' },
        { name: 'robots', content: 'index, follow' },
        { name: 'theme-color', content: '#f2f0ec' },
        // Open Graph
        { property: 'og:type', content: 'website' },
        { property: 'og:site_name', content: 'Freescribe' },
        { property: 'og:title', content: 'Freescribe — free audio-to-text transcription, no signup' },
        {
          property: 'og:description',
          content: 'Turn voice notes and recordings into text in your browser — free, open-source, no account, nothing stored.',
        },
        { property: 'og:image', content: '/og.png' },
        { property: 'og:image:width', content: '1200' },
        { property: 'og:image:height', content: '630' },
        // Twitter
        { name: 'twitter:card', content: 'summary_large_image' },
        { name: 'twitter:title', content: 'Freescribe — free audio-to-text transcription' },
        {
          name: 'twitter:description',
          content: 'Turn voice notes and recordings into text — free, open-source, no account, nothing stored.',
        },
        { name: 'twitter:image', content: '/og.png' },
      ],
      link: [
        { rel: 'canonical', href: 'https://freescribe.app/' },
        { rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' },
        { rel: 'icon', type: 'image/x-icon', href: '/favicon.ico' },
        { rel: 'apple-touch-icon', href: '/favicon.svg' },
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
