import { agentUrl, matches, nonce, pairingKey, proof, validNonce } from '@orbit/shared/local-link'
import { screenSchema, commandSchema, type AgentMessage } from '@orbit/shared'
import { Monitor } from './monitor'

type Runtime = Pick<Monitor, 'command' | 'scan' | 'stop'>
export function connectAgent(
  open = () => new WebSocket(agentUrl),
  keyForSession = () => pairingKey(),
  createMonitor: (
    send: (message: AgentMessage) => void,
    video: (data: Buffer) => void,
  ) => Runtime = (send, video) => new Monitor(send, undefined, undefined, undefined, video),
) {
  let stopped = false,
    failures = 0
  let retry: NodeJS.Timeout | undefined
  let disconnect = () => {}
  function schedule() {
    if (stopped) return
    const delay = Math.min(15000, 500 * 2 ** Math.min(failures++, 5))
    retry = setTimeout(connect, delay)
  }
  function connect() {
    if (stopped) return
    let key: string
    let socket: WebSocket
    try {
      key = keyForSession()
      socket = open()
    } catch {
      schedule()
      return
    }
    const client = nonce()
    let challenge: string | undefined
    let monitor: Runtime | undefined
    let done = false
    let timeout = setTimeout(close, 6000)
    function close() {
      if (done) return
      done = true
      clearTimeout(timeout)
      monitor?.stop()
      socket.close()
      schedule()
    }
    disconnect = close
    socket.onerror = close
    socket.onclose = close
    socket.onmessage = (event) => {
      if (done) return
      const frame = event.data
      if (typeof frame !== 'string' || frame.length > 1024) return close()
      if (!challenge) {
        if (!validNonce(frame)) return close()
        challenge = frame
        socket.send(client + ':' + proof(key, 'agent', challenge, client))
        return
      }
      if (!monitor) {
        if (!matches(frame, proof(key, 'server', challenge, client))) return close()
        failures = 0
        monitor = createMonitor(
          (message) => {
            if (done) return
            if (socket.readyState !== 1 || socket.bufferedAmount > 16 * 1024 * 1024) return close()
            socket.send(JSON.stringify(message))
          },
          (data) => {
            if (
              !done &&
              socket.readyState === 1 &&
              (data.length === 32 || socket.bufferedAmount < 512 * 1024)
            )
              socket.send(new Uint8Array(data))
          },
        )
        void monitor.scan()
      } else if (frame !== 'ack') {
        try {
          const command = commandSchema.or(screenSchema).parse(JSON.parse(frame))
          void monitor.command(command)
        } catch {
          return close()
        }
      }
      clearTimeout(timeout)
      timeout = setTimeout(close, 20000)
    }
  }
  connect()
  return () => {
    stopped = true
    clearTimeout(retry)
    disconnect()
  }
}
