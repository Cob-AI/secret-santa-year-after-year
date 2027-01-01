import {spawnSync} from 'node:child_process'
import {readdirSync} from 'node:fs'
const env={...process.env,SANTA_PROJECT:'prj_fictional',SANTA_SETTINGS:'examples/test.json',SANTA_PREVIEW_PROJECT:'prj_preview'}
const tests=readdirSync('test').filter(s=>s.endsWith('.test.mjs')).map(s=>'test/'+s)
for (const args of [['scripts/compile.mjs'],['--test',...tests]]) {
  const r=spawnSync(process.execPath,args,{env,stdio:'inherit'})
  if(r.status!==0)process.exit(r.status??1)
}
