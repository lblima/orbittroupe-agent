import { connectAgent } from './link'
process.umask(0o077)
const stop = connectAgent()
process.once('SIGINT', stop)
process.once('SIGTERM', stop)
