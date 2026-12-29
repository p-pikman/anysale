import { readConfig } from './config.mjs'
export const { owner, allowed, secret, pool, preview, messageDomain, archiveOwnerMail } = readConfig(
  process.env,
)
