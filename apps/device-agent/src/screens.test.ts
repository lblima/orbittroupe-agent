import { it, vi, expect } from 'vitest'
import { Screens } from './screens'
it('pins the USB transport, routes only matching sessions and drops late frames', () => {
  const wire = vi.fn(),
    change = vi.fn(),
    stop = vi.fn(),
    input = vi.fn()
  let emit: (data: Buffer) => void = () => {}
  const screens = new Screens(wire, change, (_id, send) => {
    emit = send
    return { stop, input }
  })
  const cmd = { action: 'screen', session: 'b'.repeat(32), serial: 'USB1' } as const
  const key = { action: 'key', key: 'back' } as const
  screens.command({ ...cmd, input: 'open' }, '15')
  screens.command({ ...cmd, session: 'c'.repeat(32), input: key }, '15')
  expect(input).not.toHaveBeenCalled()
  screens.command({ ...cmd, input: key }, '15')
  expect(input).toHaveBeenCalledWith(key)
  emit(Buffer.from('frame'))
  screens.reconcile(new Map([['USB1', '16']]))
  expect(stop).toHaveBeenCalledOnce()
  emit(Buffer.from('late'))
  expect(wire).toHaveBeenCalledTimes(2)
  expect(wire).toHaveBeenLastCalledWith(Buffer.from(cmd.session))
})
