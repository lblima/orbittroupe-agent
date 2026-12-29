import { Screens } from './screens'
import { screenSchema } from '@orbit/shared'
import { adb, discover, inspect, startMirror, usbFallback, type ReadAdb } from '@orbit/device-core'
import { commandSchema, type AgentMessage, type Activity, type Observation } from '@orbit/shared'
import type { ChildProcess } from 'node:child_process'

export class Monitor {
  private active = new Map<string, ChildProcess>()
  private last: Observation | null = null
  private scanning = false
  private poll?: NodeJS.Timeout
  private closed = false

  private ready = new Map<string, string>()
  private screens: Screens
  constructor(
    private send: (msg: AgentMessage) => void,
    private read: ReadAdb = adb,
    private launch = startMirror,
    private fallback = usbFallback,
    video: (data: Buffer) => void = () => {},
  ) {
    this.screens = new Screens(video, (serial, action) => {
      if (this.closed) return
      this.publish()
      this.event('Browser mirror ' + action, serial, action === 'failed' ? 'error' : 'info')
    })
  }
  private event(message: string, serial: string | null = null, level: Activity['level'] = 'info') {
    this.send({ type: 'event', value: { at: new Date().toISOString(), message, serial, level } })
  }
  private publish() {
    if (!this.last || this.closed) return
    const devices = this.last.devices.map((d) => ({
      ...d,
      mirroring: this.active.has(d.serial) || this.screens.has(d.serial),
    }))
    this.send({ type: 'state', value: { ...this.last, devices } })
  }
  async scan(manual = false) {
    if (this.scanning || this.closed) return
    this.scanning = true
    clearTimeout(this.poll)
    const started = Date.now()
    const ready = new Map<string, string>()
    let next: Observation
    try {
      const attached = discover(await this.read(['devices', '-l']))
      const devices = await Promise.all(attached.map((target) => inspect(target, this.read)))
      for (const { id, device } of attached)
        if (device.status === 'ready') ready.set(device.serial, id)
      next = {
        devices,
        problem: null,
        at: new Date().toISOString(),
        scanMs: Math.max(0, Date.now() - started),
      }
    } catch {
      next = {
        devices: await this.fallback(),
        problem: 'ADB scan failed. Check platform-tools and the local ADB server.',
        at: new Date().toISOString(),
        scanMs: null,
      }
    }
    if (this.closed) return
    const previous = this.last
    this.ready = ready
    this.last = next
    this.screens.reconcile(ready)
    this.publish()
    if (next.problem) {
      for (const d of next.devices) {
        if (!previous?.devices.some((p) => p.serial === d.serial && p.status === 'usb'))
          this.event(d.model + ' detected by macOS', d.serial)
      }
      if (manual || previous?.problem !== next.problem) this.event(next.problem, null, 'error')
    } else {
      if (!previous || previous.problem) this.event('ADB connected')
      for (const d of next.devices) {
        const before = previous?.devices.find((p) => p.serial === d.serial)
        if (before?.status !== d.status) {
          const text = {
            ready: 'connected',
            unauthorized: 'needs USB authorization',
            offline: 'offline',
            usb: 'detected via USB',
          }[d.status]
          this.event(d.model + ' ' + text, d.serial, d.status === 'ready' ? 'info' : 'warning')
        }
        if (d.partial && !before?.partial)
          this.event('Some device readings unavailable', d.serial, 'warning')
        if (!d.partial && before?.partial && d.status === 'ready')
          this.event('All readings restored', d.serial)
      }
      for (const d of previous?.devices ?? []) {
        if (!next.devices.some((p) => p.serial === d.serial))
          this.event(d.model + ' disconnected', d.serial, 'warning')
      }
      if (manual) this.event('Manual scan completed')
    }
    this.scanning = false
    this.poll = setTimeout(() => void this.scan(), 4000)
  }
  command(input: unknown) {
    if (this.closed) return
    const screen = screenSchema.safeParse(input)
    if (screen.success) {
      const serial = screen.data.serial
      return this.screens.command(
        screen.data,
        this.active.has(serial) ? undefined : this.ready.get(serial),
      )
    }
    const parsed = commandSchema.safeParse(input)
    if (!parsed.success || this.closed) return
    const cmd = parsed.data
    if (cmd.action === 'scan') return this.scan(true)
    const serial = cmd.serial
    if (
      this.active.has(serial) ||
      this.screens.has(serial) ||
      !this.last?.devices.some((d) => d.serial === serial && d.status === 'ready')
    )
      return
    const child = this.launch(serial)
    this.active.set(serial, child)
    this.publish()
    child.once('spawn', () => this.event('scrcpy started', serial))
    const end = (failed: boolean) => {
      if (!this.active.delete(serial) || this.closed) return
      this.publish()
      this.event(
        failed ? 'scrcpy failed. Check installation and USB access.' : 'Mirror stopped',
        serial,
        failed ? 'error' : 'info',
      )
    }
    child.once('error', () => end(true))
    child.once('exit', (code) => end(code !== 0))
  }
  stop() {
    this.closed = true
    this.screens.reconcile(new Map())
    clearTimeout(this.poll)
    for (const proc of this.active.values()) proc.kill()
  }
}
