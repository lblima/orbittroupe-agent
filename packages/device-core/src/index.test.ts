import { describe, expect, it, vi } from 'vitest'
import { discover, inspect, mirrorArgs, parseBattery, parseStorage } from './index'
const list =
  'List of devices attached\nA1 device usb:1 model:Test_Phone transport_id:2\nB2 unauthorized transport_id:3\nC3 offline transport_id:4'
describe('ADB boundary', () => {
  it('identifies multiple phones and excludes remote and malformed targets', () => {
    const devices = discover(
      list +
        '\nemulator-5554 device transport_id:5\n192.0.2.1:5555 device transport_id:6\n--bad device transport_id:7',
    )
    expect(devices.map((t) => t.device.status)).toEqual(['ready', 'unauthorized', 'offline'])
    expect(() => discover(list + '\nA1 device transport_id:9')).toThrow()
    expect(() => discover('unexpected')).toThrow()
  })
  it('never probes unauthorized or offline devices', async () => {
    const read = vi.fn()
    for (const target of discover(list).slice(1)) await inspect(target, read)
    expect(read).not.toHaveBeenCalled()
  })
  it('targets a single transport, filters apps and tolerates partial failure', async () => {
    const d = await inspect(discover(list)[0], async (args) => {
      expect(args.slice(0, 3)).toEqual(['-t', '2', 'shell'])
      if (args[3] === 'pm') return 'package:com.twitter.android\npackage:private.other'
      if (args[3] === 'wm') return 'Physical size: 1080x1920\nOverride size: 720x1280'
      throw Error('probe failed')
    })
    expect(d).toMatchObject({ apps: ['X'], partial: true, resolution: '720x1280', battery: null })
    expect(JSON.stringify(d)).not.toContain('private')
  })
  it('uses battery scale and tenths of a degree', () => {
    expect(parseBattery(' level: 140\r\n scale: 200\r\n temperature: 297\r\n status: 2')).toEqual({
      battery: 70,
      temperature: 29.7,
      charging: true,
    })
    expect(parseBattery('level: 101').battery).toBeNull()
    expect(parseBattery('level: 0').battery).toBe(0)
  })
  it('reads KiB and preserves unavailable states', () => {
    expect(parseStorage('/dev/block/dm-1 100 80 20 80% /data')).toEqual({
      total: 102400,
      free: 20480,
    })
    expect(parseStorage('permission denied').free).toBeNull()
  })
  it('prevents flags and shell syntax', () => {
    for (const s of ['--help', 'a;b', 'a b', 'a\n', '$(id)', ''])
      expect(() => mirrorArgs(s)).toThrow()
    expect(mirrorArgs('A1').slice(0, 3)).toEqual(['--serial', 'A1', '--no-audio'])
  })
})
it('distinguishes USB detection from ADB readiness', async () => {
  const { registryPhones } = await import('./index')
  const devices = registryPhones(
    '+-o phone\n"USB Serial Number" = "ABC"\n"USB Product Name" = "phone"\n +-o ADB Interface@0\n+-o other\n"USB Serial Number" = "DEF"',
  )
  expect(devices).toHaveLength(1)
  expect(devices[0]).toMatchObject({ status: 'usb', model: 'phone', serial: 'ABC', battery: null })
})
