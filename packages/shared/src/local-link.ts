// Node-only local pairing. Never bundle this module into the web client.
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync, lstatSync } from 'node:fs'
import { resolve } from 'node:path'

export const port = 47322
export const origin = 'http://127.0.0.1:' + port
export const agentUrl = 'ws://127.0.0.1:' + port + '/agent'
export const nonce = () => randomBytes(32).toString('hex')
export const validNonce = (value: string) => /^[a-f0-9]{64}$/.test(value)

export function pairingKey(create = false, directory = resolve('.cache')) {
  const file = resolve(directory, 'agent.key')
  if (create) {
    mkdirSync(directory, { recursive: true, mode: 0o700 })
    try {
      writeFileSync(file, nonce(), { flag: 'wx', mode: 0o600 })
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
    }
  }
  const meta = lstatSync(file)
  if (!meta.isFile() || meta.uid !== process.getuid?.() || (meta.mode & 0o077) !== 0)
    throw Error('Unsafe agent key permissions')
  const key = readFileSync(file, 'utf8')
  if (!validNonce(key)) throw Error('Invalid local pairing key')
  return key
}
export function proof(
  key: string,
  role: 'agent' | 'server',
  serverNonce: string,
  agentNonce: string,
) {
  return createHmac('sha256', key)
    .update(['orbit-v1', role, serverNonce, agentNonce].join('/'))
    .digest('hex')
}
export function matches(value: string, expected: string) {
  return validNonce(value) && timingSafeEqual(Buffer.from(value), Buffer.from(expected))
}
