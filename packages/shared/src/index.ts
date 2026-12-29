import { z } from 'zod'

export const serialSchema = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,95}$/)
export const commandSchema = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('scan') }),
  z.strictObject({ action: z.literal('mirror'), serial: serialSchema }),
])
export type Command = z.infer<typeof commandSchema>
export const platforms = ['TikTok', 'Instagram', 'YouTube', 'X'] as const
const deviceSchema = z.strictObject({
  serial: serialSchema,
  status: z.enum(['ready', 'offline', 'unauthorized', 'usb']),
  model: z.string().max(120),
  manufacturer: z.string().max(120).nullable(),
  android: z.string().max(40).nullable(),
  resolution: z.string().max(40).nullable(),
  battery: z.number().min(0).max(100).nullable(),
  charging: z.boolean().nullable(),
  temperature: z.number().finite().nullable(),
  free: z.number().nonnegative().nullable(),
  total: z.number().positive().nullable(),
  apps: z.array(z.enum(platforms)).nullable(),
  mirroring: z.boolean(),
  partial: z.boolean(),
})
export type Device = z.infer<typeof deviceSchema>
export const observationSchema = z.strictObject({
  at: z.iso.datetime(),
  devices: z.array(deviceSchema).max(128),
  problem: z.string().max(200).nullable(),
  scanMs: z.number().nonnegative().nullable(),
})
export type Observation = z.infer<typeof observationSchema>
const eventSchema = z.strictObject({
  at: z.iso.datetime(),
  serial: serialSchema.nullable(),
  level: z.enum(['info', 'warning', 'error']),
  message: z.string().max(200),
})
export type Activity = z.infer<typeof eventSchema>
export const agentMessage = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('state'), value: observationSchema }),
  z.strictObject({ type: z.literal('event'), value: eventSchema }),
])
export type AgentMessage = z.infer<typeof agentMessage>
export const dashboardSchema = z.strictObject({
  current: observationSchema.nullable(),
  events: z.array(eventSchema),
  samples: z.array(z.strictObject({ at: z.iso.datetime(), count: z.number().int().nonnegative() })),
})
export type Dashboard = z.infer<typeof dashboardSchema>

// Only the API assigns a session. REST and the read-only dashboard socket never accept these.
export const watchSchema = z.strictObject({ action: z.literal('watch'), serial: serialSchema })
const point = z.strictObject({ x: z.number().min(0).max(1), y: z.number().min(0).max(1) })
export const gestureSchema = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('tap'), at: point }),
  z.strictObject({
    action: z.literal('swipe'),
    from: point,
    to: point,
    ms: z.int().min(100).max(1200),
  }),
  z.strictObject({ action: z.literal('key'), key: z.enum(['back', 'home', 'recent']) }),
])
export type Gesture = z.infer<typeof gestureSchema>
export const viewerSchema = z.union([
  watchSchema,
  gestureSchema,
  z.strictObject({ action: z.literal('ping') }),
])
export const screenSchema = z.strictObject({
  action: z.literal('screen'),
  serial: serialSchema,
  session: z.string().regex(/^[0-9a-f]{32}$/),
  input: z.union([z.literal('open'), z.literal('close'), gestureSchema]),
})
export type ScreenCommand = z.infer<typeof screenSchema>
export const maxFrame = 12 * 1024 * 1024
