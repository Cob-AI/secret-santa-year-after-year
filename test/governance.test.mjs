import { test } from 'node:test'
import assert from 'node:assert/strict'
import { start, client, register } from './helpers.mjs'
import { listen } from '../server.mjs'
import { randomUUID } from 'node:crypto'
import { fresh, act, personal } from '../lib/exchange.mjs'
import { manageAttendance } from '../lib/attendance.mjs'
import { rosterVersion } from '../lib/directory.mjs'

test('owner configures distinct thresholds, majority means two of three, settings freeze during a vote',async t=>{
 const server=await listen(0,':memory:',()=>Date.parse('2027-09-09T12:00:00-04:00'))
 t.after(()=>server.close())
 const [host,b,c,d]=Array.from({length:4},()=>client('http://127.0.0.1:'+server.address().port))
 await register(host,'Zero')
 const invoke=async (who,op,props,status=200)=>who(op,{year:2027,version:(await who('view')).management?.version,...props},status)
 for(const [who,name] of [[b,'One'],[c,'Two'],[d,'Three']]){
  const email=name+'@example.org'
  await host('person',{name,email,year:2027})
  await who('join',{email,pass:randomUUID()})
  if(who!==d)await invoke(host,'setAdmin',{person:(await who('view')).id,enabled:true})
 }
 for(const who of [host,b,c,d])await who('participate',{year:2027,active:true})
 const update={kind:'early',rule:'majority'}
 await invoke(b,'setVoteRule',update,403)
 await invoke(d,'setVoteRule',update,403)
 assert.deepEqual((await host('view')).voteRules,{early:'all',full:'all'})
 await invoke(host,'setVoteRule',update)
 assert.deepEqual((await b('view')).voteRules,{early:'majority',full:'all'})
 await invoke(b,'setWindow',{mode:'start'})
 const vote=(await host('view')).management.earlyVote
 assert.equal(vote.required,2)
 await invoke(host,'setVoteRule',{kind:'full',rule:'majority'},400)
 await invoke(c,'setWindow',{mode:'declineEarly',proposalId:vote.id})
 assert.equal((await c('view')).management.earlyVote.myNo,true)
 assert.equal((await host('view')).season.stage,'open')
 await invoke(host,'setWindow',{mode:'approveEarly',proposalId:vote.id})
 assert.equal((await host('view')).season.stage,'countdown')
 await invoke(host,'setVoteRule',update,400)
})

test('a full redraw also needs its own majority and never counts silence as yes',()=>{
 const s=fresh()
 for(const id of ['a','b','c','d','e']){
  s.people[id]={name:id,active:true}
  s.accounts[id]={person:id,id,admin:id==='a',manager:['c','d'].includes(id)}
 }
 manageAttendance(s,s.accounts.a,'setVoteRule',{kind:'full',rule:'majority',version:rosterVersion(s)},{year:2027,now:Date.parse('2027-09-09T12:00:00Z')})
 s.phase='released'
 s.history[2027]={a:'b',b:'c',c:'d',d:'e',e:'a'}
 s.history[2026]={a:'c'}
 act(s,s.accounts.b,'withdraw',{year:2027})
 const vote=(id,approve)=>act(s,s.accounts[id],'fullVote',{year:2027,redrawId:s.redraw.id,approve})
 vote('a',true)
 assert.equal(s.phase,'locked')
 vote('d',false)
 assert.ok(personal(s,s.accounts.d).redraw.admin.myNo)
 assert.equal(s.phase,'locked')
 vote('c',true)
 assert.equal(s.redraw.kind,'full')
 assert.equal(s.phase,'released')
})
