import { execFile, spawn } from 'node:child_process'
import { promisify } from 'node:util'
import { gestureSchema, maxFrame, type Gesture } from '@orbit/shared'

const execute = promisify(execFile)
const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
export function dimensions(image: Buffer) {
  if (
    image.length < 33 ||
    !image.subarray(0, 8).equals(png) ||
    image.toString('ascii', 12, 16) !== 'IHDR'
  )
    throw Error('Invalid Android frame')
  const width = image.readUInt32BE(16),
    height = image.readUInt32BE(20)
  if (!width || !height || width * height > 16000000) throw Error('Unsupported size')
  return { width, height }
}
export function gestureArgs(input: Gesture, size: { width: number; height: number }) {
  const gesture = gestureSchema.parse(input)
  const xy = ({ x, y }: { x: number; y: number }) => [
    String(Math.round(x * (size.width - 1))),
    String(Math.round(y * (size.height - 1))),
  ]
  switch (gesture.action) {
    case 'tap':
      return ['tap', ...xy(gesture.at)]
    case 'swipe':
      return ['swipe', ...xy(gesture.from), ...xy(gesture.to), String(gesture.ms)]
    case 'key':
      return ['keyevent', { back: '4', home: '3', recent: '187' }[gesture.key]]
  }
}

// Each ffmpeg output chunk can contain part of an image or multiple JPEGs.
export function jpegReader(emit: (image: Buffer) => void) {
  let pending = Buffer.alloc(0)
  return (chunk: Buffer) => {
    const offset = Math.max(pending.length - 1, 0)
    pending = Buffer.concat([pending, chunk])
    let end = pending.indexOf(Buffer.from([255, 217]), offset)
    while (end !== -1) {
      if (pending.readUInt16BE(0) !== 0xffd8 || end + 2 > maxFrame) throw Error('Bad frame')
      emit(pending.subarray(0, end + 2))
      pending = pending.subarray(end + 2)
      end = pending.indexOf(Buffer.from([255, 217]))
    }
    if (pending.length > maxFrame) throw Error('Frame too large')
  }
}

// Bind to the ADB transport observed at open time. Never rebind across reconnects.
export function androidScreen(id: string, frame: (data: Buffer) => void, fail: () => void) {
  if (!/^\d+$/.test(id)) throw Error('Invalid USB transport')
  const target = ['-t', id]
  const cancel = new AbortController()
  const signal = cancel.signal
  let size: ReturnType<typeof dimensions> | undefined
  let sending = false,
    ended = false
  let timer: NodeJS.Timeout | undefined
  let stopVideo = () => {}
  function stop() {
    if (ended) return
    ended = true
    clearTimeout(timer)
    cancel.abort()
    stopVideo()
  }
  function error() {
    if (!ended) {
      stop()
      fail()
    }
  }
  // The first lossless frame supplies the touch geometry. Also used on devices without video support.
  async function snapshot(first = false) {
    if (ended) return
    try {
      const { stdout } = await execute('adb', [...target, 'exec-out', 'screencap', '-p'], {
        encoding: 'buffer',
        timeout: 5000,
        maxBuffer: maxFrame,
        signal,
      })
      if (ended) return
      size = dimensions(stdout)
      frame(stdout)
      if (first) video()
      else timer = setTimeout(() => void snapshot(), 100)
    } catch {
      error()
    }
  }
  function video() {
    if (ended) return
    // H.264 is piped to a local decoder. Both processes use stdout only, never a recording file.
    const source = spawn(
      'adb',
      [
        ...target,
        'exec-out',
        'screenrecord',
        '--output-format=h264',
        '--bit-rate',
        '3000000',
        '--time-limit',
        '150',
        '-',
      ],
      { stdio: ['ignore', 'pipe', 'ignore'] },
    )
    const decoder = spawn(
      'ffmpeg',
      [
        '-nostdin',
        '-loglevel',
        'error',
        '-probesize',
        '32',
        '-analyzeduration',
        '0',
        '-flags',
        'low_delay',
        '-f',
        'h264',
        '-i',
        'pipe:0',
        '-an',
        '-threads',
        '2',
        '-c:v',
        'mjpeg',
        '-q:v',
        '5',
        '-f',
        'image2pipe',
        'pipe:1',
      ],
      { stdio: ['pipe', 'pipe', 'ignore'] },
    )
    let finished = false
    const fallback = () => {
      if (finished) return
      stopVideo()
      if (!ended) void snapshot()
    }
    const read = jpegReader((image) => {
      if (ended || finished) return
      clearTimeout(timer)
      frame(image)
      timer = setTimeout(fallback, 4000)
    })
    stopVideo = () => {
      if (finished) return
      finished = true
      clearTimeout(timer)
      source.stdout.unpipe(decoder.stdin)
      source.kill()
      decoder.kill()
    }
    for (const process of [source, decoder]) {
      process.once('error', fallback)
      process.once('close', fallback)
    }
    decoder.stdin.on('error', fallback)
    source.stdout.on('error', fallback)
    decoder.stdout.on('error', fallback)
    decoder.stdout.on('data', (chunk: Buffer) => {
      try {
        read(chunk)
      } catch {
        fallback()
      }
    })
    source.stdout.pipe(decoder.stdin)
    timer = setTimeout(fallback, 3500)
  }
  void snapshot(true)
  return {
    stop,
    async input(gesture: Gesture) {
      if (ended || sending || !size) return
      sending = true
      try {
        await execute('adb', [...target, 'shell', 'input', ...gestureArgs(gesture, size)], {
          timeout: 3000,
          maxBuffer: 4096,
          signal,
        })
      } catch {
        error()
      } finally {
        sending = false
      }
    },
  }
}
