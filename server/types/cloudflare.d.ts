import type { Ai, KVNamespace, ExecutionContext } from '@cloudflare/workers-types'

declare module 'h3' {
  interface H3EventContext {
    /** Provided by the cloudflare_module preset in production and nitro-cloudflare-dev locally. */
    cloudflare?: {
      env: {
        AI?: Ai
        QUOTA?: KVNamespace
      }
      context: ExecutionContext
    }
  }
}

export {}
