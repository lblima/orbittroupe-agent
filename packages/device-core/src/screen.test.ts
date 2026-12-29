import { expect, it, vi } from 'vitest'
import { dimensions, gestureArgs, jpegReader } from './screen'
import { gestureSchema } from '@orbit/shared'

it('scales normalized gestures and rejects malformed input', () => {
  const size = { width: 720, height: 1520 }
  expect(gestureArgs({ action: 'tap', at: { x: 1, y: 1 } }, size)).toEqual(['tap', '719', '1519'])
  expect(
    gestureArgs({ action: 'swipe', from: { x: 0, y: 0 }, to: { x: 1, y: 1 }, ms: 220 }, size),
  ).toEqual(['swipe', '0', '0', '719', '1519', '220'])
  for (const input of [
    { action: 'tap', at: { x: -1, y: 0 } },
    { action: 'key', key: 'power' },
    { action: 'shell' },
    { action: 'key', key: 'home', args: ['test'] },
  ])
    expect(gestureSchema.safeParse(input).success).toBe(false)
})
it('validates the first PNG and parses fragmented and coalesced MJPEG', () => {
  const png = Buffer.alloc(33)
  png.set([137, 80, 78, 71, 13, 10, 26, 10])
  png.write('IHDR', 12)
  png.writeUInt32BE(720, 16)
  png.writeUInt32BE(1520, 20)
  expect(dimensions(png)).toEqual({ width: 720, height: 1520 })
  expect(() => dimensions(Buffer.alloc(12))).toThrow()
  const onFrame = vi.fn()
  const read = jpegReader(onFrame)
  const image = Buffer.from([255, 216, 1, 2, 255, 217])
  read(image.subarray(0, 5))
  expect(onFrame).not.toHaveBeenCalled()
  read(Buffer.concat([image.subarray(5), image]))
  expect(onFrame).toHaveBeenCalledTimes(2)
  expect(onFrame).toHaveBeenLastCalledWith(image)
})
