// User-initiated installer for the local simulation. No privileged helper.
import { homedir } from 'node:os'
import { execFileSync, spawnSync } from 'node:child_process'
import {
  cpSync,
  existsSync,
  readFileSync,
  writeFileSync,
  renameSync,
  mkdirSync,
  rmSync,
  unlinkSync,
  mkdtempSync,
} from 'node:fs'
import { join, dirname, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { jobs } from './jobs'
import { origin } from '../../packages/shared/src/local-link'

declare const REMOVE: boolean
process.umask(0o077)
const plan = jobs(homedir(), process.execPath)
const root = plan[0].root
const gui = 'gui/' + process.getuid!()
const runtime = join(root, 'runtime')
const launchctl = '/bin/launchctl'
const marker = 'orbittroupe-mac-v1'
const options = { stdio: 'ignore', timeout: 12000 } as const
function notice(message: string) {
  const path = join(root, 'Setup.txt')
  writeFileSync(path, message + '\n', { mode: 0o600 })
  execFileSync('/usr/bin/open', ['-t', path], options)
}
function loaded(label: string) {
  return spawnSync(launchctl, ['print', gui + '/' + label], options).status === 0
}
function unload() {
  for (const job of [...plan].reverse()) {
    if (loaded(job.label)) execFileSync(launchctl, ['bootout', gui + '/' + job.label], options)
  }
}
async function load() {
  // launchd may still be releasing a booted-out service when an upgrade starts.
  for (const job of plan) {
    for (let attempt = 0; ; attempt++) {
      try {
        execFileSync(launchctl, ['bootstrap', gui, job.path], options)
        break
      } catch (error) {
        if (attempt >= 7) throw error
        await delay(500)
      }
    }
  }
}
async function healthy() {
  try {
    const response = await fetch(origin + '/api/health', {
      redirect: 'error',
      signal: AbortSignal.timeout(700),
    })
    return response.ok && (await response.text()) === 'OrbitTroupe simulator v1'
  } catch {
    return false
  }
}
async function main() {
  mkdirSync(root, { recursive: true, mode: 0o700 })
  const installed = existsSync(runtime)
  if (installed && readFileSync(join(runtime, 'owner'), 'utf8') !== marker)
    throw Error('Unknown runtime')
  for (const job of plan) {
    if (
      (existsSync(job.path) || loaded(job.label)) &&
      (!installed ||
        !existsSync(job.path) ||
        !readFileSync(job.path, 'utf8').includes('<string>' + job.label + '</string>'))
    )
      throw Error('Unknown login item')
  }
  if (REMOVE) {
    if (installed) {
      unload()
      for (const job of plan) if (existsSync(job.path)) unlinkSync(job.path)
      rmSync(runtime, { recursive: true, force: true })
      rmSync(join(root, '.cache/agent.key'), { force: true })
    }
    notice('OrbitTroupe login items removed. The local database is preserved.')
    return
  }
  const resources = resolve(dirname(process.argv[1]), '../Resources/runtime')
  if (
    installed &&
    plan.every((j) => loaded(j.label)) &&
    (await healthy()) &&
    readFileSync(join(runtime, 'version'), 'utf8') ===
      readFileSync(join(resources, 'version'), 'utf8')
  ) {
    execFileSync('/usr/bin/open', [origin], options)
    return
  }
  mkdirSync(dirname(plan[0].path), { recursive: true, mode: 0o700 })
  const staging = mkdtempSync(join(root, 'setup-'))
  const backup = join(staging, 'backup')
  const previous = plan.map((job) => (existsSync(job.path) ? readFileSync(job.path) : null))
  cpSync(resources, join(staging, 'runtime'), { recursive: true })
  if (installed) unload()
  if (installed) renameSync(runtime, backup)
  try {
    renameSync(join(staging, 'runtime'), runtime)
    for (const job of plan) writeFileSync(job.path, job.xml, { mode: 0o600 })
    await load()
    for (let i = 0; i < 60; i++) {
      if ((await healthy()) && loaded(plan[1].label)) {
        rmSync(staging, { recursive: true, force: true })
        writeFileSync(
          join(root, 'Setup.txt'),
          'OrbitTroupe installed. Both login jobs registered. Open ' +
            origin +
            ' to view the dashboard.\n',
          { mode: 0o600 },
        )
        execFileSync('/usr/bin/open', [origin], options)
        return
      }
      await delay(300)
    }
    throw Error('Local server unavailable')
  } catch (error) {
    if (!existsSync(staging)) throw error
    unload()
    rmSync(runtime, { recursive: true, force: true })
    for (const [index, job] of plan.entries()) {
      const old = previous[index]
      if (old) writeFileSync(job.path, old)
      else rmSync(job.path, { force: true })
    }
    if (installed) {
      renameSync(backup, runtime)
      if (previous.every(Boolean)) await load()
    }
    rmSync(staging, { recursive: true, force: true })
    throw error
  }
}
main().catch(() => {
  notice(
    'OrbitTroupe setup failed. Check Node.js 22.14+, port 47322 and macOS login item permissions. Your device data was not removed.',
  )
  process.exitCode = 1
})
