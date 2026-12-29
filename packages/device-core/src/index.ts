import { execFile, spawn } from 'node:child_process'
import { promisify } from 'node:util'
import { platforms, serialSchema, type Device } from '@orbit/shared'

const run = promisify(execFile)
const probes = {
  model: ['getprop', 'ro.product.model'],
  manufacturer: ['getprop', 'ro.product.manufacturer'],
  android: ['getprop', 'ro.build.version.release'],
  resolution: ['wm', 'size'],
  battery: ['dumpsys', 'battery'],
  storage: ['df', '-k', '/data'],
  packages: ['pm', 'list', 'packages'],
} as const
const packages = {
  TikTok: ['com.zhiliaoapp.musically', 'com.ss.android.ugc.trill', 'com.zhiliaoapp.musically.go'],
  Instagram: ['com.instagram.android', 'com.instagram.lite'],
  YouTube: ['com.google.android.youtube'],
  X: ['com.twitter.android'],
}
export type ReadAdb = (args: string[]) => Promise<string>
export const adb: ReadAdb = async (args) =>
  (await run('adb', args, { timeout: 4500, maxBuffer: 512 * 1024 })).stdout.trim()
function emptyDevice(serial: string, status: Device['status'], model?: string): Device {
  return {
    serial,
    status,
    model: model || 'Android device',
    manufacturer: null,
    android: null,
    resolution: null,
    battery: null,
    charging: null,
    temperature: null,
    total: null,
    free: null,
    apps: null,
    mirroring: false,
    partial: false,
  }
}
export function discover(output: string) {
  if (!output.includes('List of devices attached')) throw Error('Invalid ADB response')
  const seen = new Set<string>()
  return output.split(/\r?\n/).flatMap((line) => {
    const [serial, state, ...tags] = line.trim().split(/\s+/)
    const id = tags.find((t) => t.startsWith('transport_id:'))?.split(':')[1]
    if (
      !serialSchema.safeParse(serial).success ||
      /^(emulator-|adb-.*_adb-tls-connect)/.test(serial) ||
      !['device', 'unauthorized', 'offline'].includes(state) ||
      !id ||
      !/^\d+$/.test(id)
    )
      return []
    if (seen.has(serial)) throw Error('Ambiguous serial')
    seen.add(serial)
    const model = tags
      .find((t) => t.startsWith('model:'))
      ?.slice(6)
      .replaceAll('_', ' ')
      .slice(0, 120)
    const device = emptyDevice(
      serial,
      state === 'device' ? 'ready' : state === 'unauthorized' ? 'unauthorized' : 'offline',
      model,
    )
    return [{ id, device }]
  })
}
export function parseBattery(raw: string) {
  const field = (key: string) =>
    raw.match(new RegExp('^\\s*' + key + ':\\s*(-?\\d+)\\s*$', 'm'))?.[1]
  const level = Number(field('level')),
    scale = Number(field('scale') ?? 100),
    temp = Number(field('temperature'))
  const status = field('status')
  return {
    battery: scale > 0 && level >= 0 && level <= scale ? Math.round((level * 100) / scale) : null,
    temperature: temp >= -500 && temp <= 1200 ? temp / 10 : null,
    charging: status ? status === '2' || status === '5' : null,
  }
}
export function parseStorage(raw: string) {
  const row = raw
    .split(/\r?\n/)
    .map((line) => line.trim().split(/\s+/))
    .find((parts) => parts.at(-1) === '/data')
  const total = Number(row?.[1]) * 1024,
    free = Number(row?.[3]) * 1024
  return Number.isSafeInteger(total) && total > 0 && free >= 0 && free <= total
    ? { total, free }
    : { total: null, free: null }
}
export async function inspect(
  { id, device }: ReturnType<typeof discover>[number],
  read: ReadAdb = adb,
): Promise<Device> {
  if (device.status !== 'ready') return device
  if (!/^\d+$/.test(id)) throw Error('Invalid transport')
  const probe = async (key: keyof typeof probes) => {
    try {
      return (await read(['-t', id, 'shell', ...probes[key]])).trim()
    } catch {
      return ''
    }
  }
  const [model, manufacturer, android, screen, battery, storage, apps] = await Promise.all([
    probe('model'),
    probe('manufacturer'),
    probe('android'),
    probe('resolution'),
    probe('battery'),
    probe('storage'),
    probe('packages'),
  ])
  const installed = new Set(
    apps
      .split(/\r?\n/)
      .filter((v) => v.startsWith('package:'))
      .map((v) => v.slice(8)),
  )
  const measurements = {
    model: model.slice(0, 120) || device.model,
    manufacturer: manufacturer.slice(0, 120) || null,
    android: android.slice(0, 40) || null,
    resolution:
      [...screen.matchAll(/(?:Physical|Override) size:\s*(\d{2,5}x\d{2,5})/g)].at(-1)?.[1] ?? null,
    ...parseBattery(battery),
    ...parseStorage(storage),
    apps: installed.size
      ? platforms.filter((p) => packages[p].some((name) => installed.has(name)))
      : null,
  }
  return {
    ...device,
    ...measurements,
    partial: !model || Object.values(measurements).includes(null),
  }
}
export function mirrorArgs(serial: string) {
  return [
    '--serial',
    serialSchema.parse(serial),
    '--no-audio',
    '--no-power-on',
    '--window-title',
    'OrbitTroupe · ' + serial,
  ]
}
export function startMirror(serial: string) {
  return spawn('scrcpy', mirrorArgs(serial), { stdio: 'ignore', shell: false })
}

// The macOS registry can identify physical USB hardware even if the ADB daemon is unreachable.
export function registryPhones(raw: string): Device[] {
  return raw.split(/^\+-o /m).flatMap((block) => {
    if (!block.includes('ADB Interface@')) return []
    const field = (name: string) =>
      block.match(new RegExp('"USB ' + name + '" = "([^"]+)"'))?.[1]?.slice(0, 120)
    const serial = field('Serial Number')
    if (!serial || !serialSchema.safeParse(serial).success) return []
    return [
      {
        ...emptyDevice(serial, 'usb', field('Product Name')),
        manufacturer: field('Vendor Name') ?? null,
      },
    ]
  })
}
export async function usbFallback() {
  if (process.platform !== 'darwin') return []
  try {
    return registryPhones(
      (
        await run('/usr/sbin/ioreg', ['-r', '-c', 'IOUSBHostDevice', '-l', '-w0', '-d', '2'], {
          timeout: 1500,
        })
      ).stdout,
    )
  } catch {
    return []
  }
}
export { androidScreen } from './screen'
