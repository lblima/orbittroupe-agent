import { it, expect } from 'vitest'
import { jobs } from './jobs'
import { execFileSync } from 'node:child_process'
it('registers independent user login items and keeps keys out of the property lists', () => {
  const plan = jobs('/Users/Test & QA', '/usr/local/bin/node')
  expect(plan.map((p) => p.service)).toEqual(['simulator', 'agent'])
  for (const job of plan) {
    expect(job.xml).toContain('/Users/Test &amp; QA/')
    expect(job.xml).not.toContain('agent.key')
    expect(job.xml).toContain('runtime/' + job.service + '.cjs')
    expect(job.xml).toContain('<key>KeepAlive</key><true/>')
    if (process.platform === 'darwin')
      execFileSync('/usr/bin/plutil', ['-lint', '-'], { input: job.xml })
  }
})
