import { androidScreen } from '@orbit/device-core'
import { screenSchema, type ScreenCommand } from '@orbit/shared'

export class Screens {
  private active = new Map<
    string,
    { session: string; id: string; control: ReturnType<typeof androidScreen> }
  >()
  constructor(
    private send: (data: Buffer) => void,
    private changed: (serial: string, action: 'started' | 'stopped' | 'failed') => void,
    private open = androidScreen,
  ) {}
  has(serial: string) {
    return this.active.has(serial)
  }
  command(raw: ScreenCommand, id?: string) {
    const { session, serial, input } = screenSchema.parse(raw)
    const current = this.active.get(serial)
    if (input === 'open') {
      if (!id || current) {
        this.send(Buffer.from(session))
        return
      }
      const control = this.open(
        id,
        (image) => {
          if (this.active.get(serial)?.session === session)
            this.send(Buffer.concat([Buffer.from(session), image]))
        },
        () => {
          if (this.active.get(serial)?.session === session) this.close(serial, true)
        },
      )
      this.active.set(serial, { session, id, control })
      this.changed(serial, 'started')
    } else if (current?.session === session) {
      if (input === 'close' || id !== current.id) this.close(serial)
      else void current.control.input(input)
    }
  }
  reconcile(ready: Map<string, string>) {
    for (const [serial, value] of this.active)
      if (ready.get(serial) !== value.id) this.close(serial)
  }
  private close(serial: string, failed = false) {
    const current = this.active.get(serial)
    if (!current) return
    this.active.delete(serial)
    current.control.stop()
    this.send(Buffer.from(current.session))
    this.changed(serial, failed ? 'failed' : 'stopped')
  }
}
