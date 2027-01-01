// Operator-only command. Restore always creates a separate, previously empty installation.
import { randomUUID } from 'node:crypto'
import { readFileSync,writeFileSync,linkSync,unlinkSync,existsSync,mkdirSync } from 'node:fs'
import {join} from 'node:path'
import {openStore} from '../lib/store.mjs'
import {intact} from '../lib/redraw.mjs'
import {site} from '../lib/config.mjs'
import {isDeepStrictEqual} from 'node:util'
process.umask(0o077)
const data=process.env.SANTA_DATA||'private', copies=process.env.SANTA_BACKUPS||'backups'
const target=join(data,'christmas.sqlite')
function validate(s) {
  if (!s || !s.people || !s.accounts || !s.history || !Number.isInteger(s.year) ||
      !['open','locked','draft','released'].includes(s.phase) ||
      Object.values(s.accounts).filter(a=>a.admin && a.proof && s.people[a.person]).length!==1 ||
      !intact(s)) throw Error('Check the state, owner and matching policy.')
}
function read(file) {
 const copy=JSON.parse(readFileSync(file,'utf8'))
 if(copy.format!=='gift-draw-1'||copy.firstYear!==site.firstYear)throw Error('Check the backup format and first season.')
 validate(copy.state)
 return copy.state
}
const [action,file]=process.argv.slice(2)
if(action==='backup'){
 if(!existsSync(target))throw Error('No installation at this path.')
 const db=openStore(target,false)
 const state=db.run(s=>s,false)
 db.close()
 validate(state)
 state.sessions={}
 state.attempts=[]
 delete state.devices
 mkdirSync(copies,{mode:0o700,recursive:true})
 const name='exchange-'+randomUUID()+'.json'
 const dest=join(copies,name)
 writeFileSync(dest,JSON.stringify({format:'gift-draw-1',firstYear:site.firstYear,state}),{flag:'wx',mode:0o600})
 if(!isDeepStrictEqual(read(dest),state))throw Error('Backup verification failed.')
 console.log(name)
}else if(action==='restore'&&/^exchange-[a-f0-9-]{36}\.json$/.test(file||'')){
 if(existsSync(target))throw Error('Choose a fresh data directory. The existing instance is untouched.')
 const state=read(join(copies,file))
 state.sessions={}
 state.attempts=[]
 delete state.devices
 mkdirSync(data,{mode:0o700,recursive:true})
 const temp=join(data,randomUUID()+'.sqlite')
 const db=openStore(temp)
 try{
   db.run(s=>{ for(const k of Object.keys(s)) delete s[k]; Object.assign(s,state) })
   if(!db.run(s=>isDeepStrictEqual(s,state),false))throw Error('Restore verification failed.')
 }finally{db.close()}
 linkSync(temp,target)
 unlinkSync(temp)
 console.log('Verified restore in new storage.')
}else throw Error('Use backup or restore <backup-filename>.')
