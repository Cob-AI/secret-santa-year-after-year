import { readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { openStore } from './lib/store.mjs'
import { setOrganizer } from './lib/access.mjs'

const file = join(process.env.SANTA_DATA || process.env.TRIAL_STORE || 'private', 'christmas.sqlite')
if (!existsSync(file)) throw Error('Open a local preview first.')
const db = openStore(file, false)
try {
  const details = JSON.parse(
    process.stdin.isTTY
      ? execFileSync(
          'python3',
          [
            '-c',
            `
import getpass,json,sys
email=getpass.getpass('Original organizer email: ')
password=getpass.getpass('New password: ')
if password!=getpass.getpass('Repeat password: '):
    sys.exit('Passwords do not match.')
print(json.dumps(dict(email=email,pass=password)))
`,
          ],
          { stdio: ['inherit', 'pipe', 'inherit'] },
        )
      : readFileSync(0, 'utf8'),
  )
  db.run((s) => {
    if (!Object.values(s.accounts).some((a) => a.admin)) throw Error('No organizer')
    setOrganizer(s, details)
  })
  console.log('Password changed. Sign in again with the same email address.')
} catch (e) {
  console.error(
    e.status === 400 ? e.message : 'Recovery failed. Check the local preview and original login.',
  )
  process.exitCode = 1
} finally {
  db.close()
}
