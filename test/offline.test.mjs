// The local installation must work without the platform SDKs or a package download.
import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,cpSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {spawnSync} from 'node:child_process'

test('the isolated local distribution starts and serves its public view with Node alone',()=>{
  const dir=mkdtempSync(join(tmpdir(),'offline-exchange-'))
  try {
    for(const file of ['package.json','server.mjs','lib','client','public','scripts/build.mjs','scripts/archive.mjs'])
      cpSync(file,join(dir,file),{recursive:true})
    const script=`
      import {listen} from './server.mjs'
      import assert from 'node:assert/strict'
      const app=await listen(0,':memory:')
      try {
        const url='http://127.0.0.1:'+app.address().port
        const data=await (await fetch(url+'/api/view')).json()
        assert.equal(data.role,'public')
        assert.equal(data.setup,true)
        assert.equal((await fetch(url+'/app.js')).status,200)
      } finally {app.close()}
    `
    const r=spawnSync(process.execPath,['--input-type=module','-e',script],{
      env:{HOME:dir},cwd:dir,timeout:15000,encoding:'utf8',
    })
    assert.equal(r.status,0,r.stderr)
  } finally { rmSync(dir,{recursive:true,force:true}) }
})
