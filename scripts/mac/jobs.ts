import { join } from 'node:path'

export const services = ['simulator', 'agent'] as const
export function escapeXml(value: string) {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}
export function jobs(home: string, node: string) {
  const root = join(home, 'Library/Application Support/OrbitTroupe')
  return services.map((service) => {
    const label = 'app.orbittroupe.local.' + service
    const path = join(home, 'Library/LaunchAgents', label + '.plist')
    const searchPath =
      '/opt/homebrew/bin:/usr/local/bin:' +
      join(home, 'Library/Android/sdk/platform-tools') +
      ':/usr/bin:/bin'
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>${label}</string>
<key>ProgramArguments</key><array><string>${escapeXml(node)}</string><string>${escapeXml(join(root, 'runtime', service + '.cjs'))}</string></array>
<key>WorkingDirectory</key><string>${escapeXml(root)}</string>
<key>EnvironmentVariables</key><dict><key>PATH</key><string>${escapeXml(searchPath)}</string></dict>
<key>RunAtLoad</key><true/>
<key>KeepAlive</key><true/>
<key>ThrottleInterval</key><integer>10</integer>
<key>LimitLoadToSessionType</key><string>Aqua</string>
</dict></plist>`
    return { root, service, label, path, xml }
  })
}
