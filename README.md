# Freescribe

**Voice to text, openly.** A free, open-source audio transcription site — no accounts, no paywalls, no audio stored. Everyone gets 10 free minutes a day.

Built because too many "free" transcription sites make you sign up, then paywall the download of text produced by a model ([Whisper](https://github.com/openai/whisper)) that is itself free and open source.

## How it works

- **Frontend + backend**: [Nuxt](https://nuxt.com) — one app, deployed to [Cloudflare Workers](https://workers.cloudflare.com/) (free plan).
- **Transcription**: OpenAI's open-source Whisper model (`whisper-large-v3-turbo`), run by [Workers AI](https://developers.cloudflare.com/workers-ai/) on Cloudflare's free daily allowance.
- **Daily limit**: 10 minutes per user per day, tracked per IP in Workers KV. No accounts needed.
- **Privacy**: audio is transcribed in memory and never written to storage.

### The swappable backend

The transcription engine sits behind one interface ([`server/utils/transcription.ts`](server/utils/transcription.ts)). Which implementation runs is a config value, so the app is never locked to any host:

| `NUXT_TRANSCRIBE_PROVIDER` | What it does | Cost |
|---|---|---|
| `workers-ai` (default) | Cloudflare Workers AI, whisper-large-v3-turbo | Free tier: ~3.5 h audio/day |
| `whisper-server` | Any self-hosted server speaking the [whisper.cpp server](https://github.com/ggml-org/whisper.cpp/tree/master/examples/server) API (`POST /inference`, multipart `file` → `{ "text": ... }`) | A ~€4/mo VPS |
| `mock` | Fake transcripts for local development | Free |

## Local development

```bash
pnpm install
pnpm dev
```

`.env` ships with `NUXT_TRANSCRIBE_PROVIDER=mock`, so it runs with zero setup and no Cloudflare account. KV quota tracking is emulated locally by miniflare.

## Deploying to Cloudflare (free)

1. Create a free Cloudflare account, then log in:

   ```bash
   npx wrangler login
   ```

2. Create the KV namespace used for quota tracking:

   ```bash
   npx wrangler kv namespace create QUOTA
   ```

   Copy the printed `id` into `kv_namespaces` in [`wrangler.jsonc`](wrangler.jsonc).

3. Build and deploy:

   ```bash
   pnpm build
   npx wrangler deploy
   ```

Your site is live at `https://freescribe.<your-subdomain>.workers.dev`. Add a custom domain in the Cloudflare dashboard if you want one.

Optional hardening: the daily quota already caps per-user transcription spend, but if you ever see request floods, add a free edge [rate-limiting rule](https://developers.cloudflare.com/waf/rate-limiting-rules/) (Security → WAF) — it throttles abusive IPs before they reach the Worker, no code changes needed.

> In production, don't set `NUXT_TRANSCRIBE_PROVIDER` at all — it defaults to `workers-ai`. The `.env` file is for local dev only and is not deployed.

## Moving to a VPS later

If the Cloudflare free tier ever stops being enough (or you just want to self-host), you don't rebuild anything:

1. Rent a small VPS (e.g. Hetzner CX22, ~€4/mo), install [whisper.cpp](https://github.com/ggml-org/whisper.cpp), download a model, and run its bundled server:

   ```bash
   whisper-server -m ggml-small.bin --host 0.0.0.0 --port 8080 --convert
   ```

   (`--convert` needs `ffmpeg` installed on the box — it lets the server accept mp3/opus/m4a uploads, not just wav. WhatsApp voice notes are opus.)

2. Point the app at it — as Worker vars or wherever the app now runs:

   ```
   NUXT_TRANSCRIBE_PROVIDER=whisper-server
   NUXT_WHISPER_SERVER_URL=https://your-server.example.com
   ```

A custom backend (Go, Python, anything) works the same way: implement `POST /inference` accepting a multipart `file` field and returning `{ "text": "..." }`, and set the two variables above.

## Known limits (by design)

- **The quota is a best-effort cap, not billing.** Workers KV has no atomic increment, so simultaneous uploads from one IP can race the counter and briefly exceed the daily allowance. Fine for a free tool; a paid product would use a Durable Object counter.
- **The 12 MB upload cap is format-blind.** ~10 minutes of compressed audio (mp3/m4a/opus) fits; uncompressed WAV hits the cap in about a minute — convert to a compressed format first.
- Usage is billed from the duration the transcription backend measures; when a backend doesn't report one, an unspoofable size-based floor applies.

## Support it

Running costs are currently $0, but if this helps you, support links live in the site footer (Buy Me a Coffee / Paystack — replace the placeholder URLs in [`app/app.vue`](app/app.vue) with your own).

## License

[MIT](LICENSE) — free for everyone, forever.
