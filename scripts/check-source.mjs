// A small preflight for the source archive. It complements manual inspection.
import {execFileSync} from 'node:child_process'
import {readFileSync,lstatSync} from 'node:fs'
const files=execFileSync('git',['ls-files','-z'],{encoding:'utf8'}).split('\0').filter(Boolean)
if(!files.length)throw Error('No tracked release files')
for(const path of files) {
  if(lstatSync(path).isSymbolicLink() || /(^|\/)(data|private|backups|node_modules|.vercel|artifacts|dist)\/|\.env|settings\.local|\.(xlsx|sqlite|db|csv|pem|zip|log)$/.test(path)) throw Error('Unexpected release path: '+path)
  const text=readFileSync(path,'utf8')
  if(/-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY-----|vercel_blob_rw_[A-Za-z0-9_-]{16,}|gh[pousr]_[a-zA-Z0-9]{24,}|github_pat_[A-Za-z0-9_]{20,}/.test(text))throw Error('Review potential secret in '+path)
}
console.log('Inspected',files.length,'tracked files')
