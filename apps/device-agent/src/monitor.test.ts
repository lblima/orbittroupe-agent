import { it, vi, expect } from 'vitest'
import { EventEmitter } from 'node:events'
import type { ChildProcess } from 'node:child_process'
import type { AgentMessage } from '@orbit/shared'
import { Monitor } from './monitor'
it('tracks transitions, deduplicates launches and releases locks on failure', async () => {
  const events: AgentMessage[] = []
  const child = new EventEmitter() as ChildProcess
  const launch = vi.fn(() => child)
  let output = 'List of devices attached\nT1 device transport_id:1\nT2 unauthorized transport_id:2'
  const monitor = new Monitor(
    (msg) => events.push(msg),
    async (args) => (args[0] === 'devices' ? output : ''),
    launch,
  )
  await monitor.scan()
  for (const serial of ['unknown', 'T2', '--unsafe', 'T1', 'T1'])
    monitor.command({ action: 'mirror', serial })
  expect(launch).toHaveBeenCalledTimes(1)
  child.emit('error', Error('sensitive'))
  monitor.command({ action: 'mirror', serial: 'T1' })
  expect(launch).toHaveBeenCalledTimes(2)
  child.emit('exit', 0)
  output = 'List of devices attached'
  await monitor.scan()
  await monitor.scan()
  expect(
    events.filter((e) => e.type === 'event' && e.value.message.endsWith('disconnected')),
  ).toHaveLength(2)
  expect(JSON.stringify(events)).not.toContain('sensitive')
  monitor.stop()
})
it('coalesces overlapping scans and reports failures without raw output', async () => {
  const send = vi.fn(),
    read = vi.fn(async () => {
      throw Error('secret')
    })
  const monitor = new Monitor(send, read, undefined, async () => [])
  await Promise.all([monitor.scan(), monitor.scan()])
  expect(read).toHaveBeenCalledTimes(1)
  expect(JSON.stringify(send.mock.calls)).not.toContain('secret')
  monitor.stop()
})
