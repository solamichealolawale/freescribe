import { clientId, getUsedSeconds } from '../utils/quota'

export default defineEventHandler(async (event) => {
  const config = useRuntimeConfig(event)
  const limitSeconds = config.public.dailyLimitSeconds
  const usedSeconds = await getUsedSeconds(event.context.cloudflare?.env.QUOTA, clientId(event))

  return {
    limitSeconds,
    usedSeconds: Math.min(usedSeconds, limitSeconds),
    remainingSeconds: Math.max(0, limitSeconds - usedSeconds),
  }
})
