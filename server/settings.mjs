import { readConfig } from './config.mjs'
export const {
  stack,
  systemMail,
  owner,
  allowed,
  secret,
  pool,
  preview,
  messageDomain,
  archiveOwnerMail,
} = readConfig(process.env)
