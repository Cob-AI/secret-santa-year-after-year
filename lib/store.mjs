import { site } from './config.mjs'
import { DatabaseSync } from 'node:sqlite'
import { retireBans } from './common.mjs'
import { fresh } from './exchange.mjs'
export function openStore(filename, initialize = true) {
  const db = new DatabaseSync(filename)
  db.exec('PRAGMA busy_timeout=3000')
  if (initialize) {
    db.exec(
      'CREATE TABLE IF NOT EXISTS store (id INTEGER PRIMARY KEY CHECK(id=1), json TEXT NOT NULL)',
    )
    db.prepare('INSERT OR IGNORE INTO store VALUES(1,?)').run(JSON.stringify(fresh()))
  }
  const read = db.prepare('SELECT json FROM store WHERE id=1')
  const write = db.prepare('UPDATE store SET json=? WHERE id=1')
  return {
    close: () => db.close(),
    run(operation, save = true) {
      db.exec('BEGIN IMMEDIATE')
      try {
        const original=read.get().json
        const state = JSON.parse(original)
        // Older drafts did not distinguish imports from personal entries.
        // Protect ambiguous records until the organizer reviews them.
        if (!state.imported) {
          state.imported = {}
          for (const [year, picks] of Object.entries(state.history)) {
            if (Number(year) < site.firstYear)
              state.imported[year] = Object.fromEntries(Object.keys(picks).map((id) => [id, true]))
          }
        }
        // Save this conversion even when the operation only reads.
        const converted=retireBans(state)
        if(converted) write.run(JSON.stringify(state))
        const result = operation(state)
        if (save) {
          const encoded=JSON.stringify(state)
          if(encoded!==original) write.run(encoded)
        }
        db.exec('COMMIT')
        return result
      } catch (e) {
        db.exec('ROLLBACK')
        throw e
      }
    },
  }
}
