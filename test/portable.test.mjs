import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

function under(config, code) {
 const dir=mkdtempSync(join(tmpdir(),'santa-case-'))
 try{
  const file=join(dir,'site.json')
  writeFileSync(file,JSON.stringify(config))
  return JSON.parse(execFileSync(process.execPath,['--input-type=module','-e',code],{env:{...process.env,SANTA_SETTINGS:file},encoding:'utf8'}))
 }finally{rmSync(dir,{recursive:true,force:true})}
}

test('a new group uses its own first season, deadline, start date, timezone and no countdown',()=>{
 const data=under({opening:'03-01',firstYear:2032,deadline:'11-10',dueTime:'12:30',countdown:false,timeZone:'Europe/Paris',zoneLabel:'Paris'},`
 import {fresh} from './lib/exchange.mjs'
 import {seasonInfo,checkDeadline} from './lib/attendance.mjs'
 import {christmasClock} from './lib/calendar.mjs'
 const s=fresh();for(const id of ['one','two','three'])s.people[id]={active:true}
 const clock=at=>({now:Date.parse(at),...christmasClock(Date.parse(at))})
 const before=seasonInfo(s,clock('2032-02-25T11:00Z'))
 const active=seasonInfo(s,clock('2032-03-02T12:00Z'))
 checkDeadline(s,clock('2032-11-10T11:29:59Z'))
 const a=s.phase
 checkDeadline(s,clock('2032-11-10T11:30:00Z'))
 console.log(JSON.stringify([s.year,before.stage,active.stage,active.dueLocal,a,s.phase]))
 `)
 assert.deepEqual(data,[2032,'before','open','2032-11-10T12:30','open','released'])
})

test('special years are opt-in and expire; household membership is independent of partners',()=>{
 const fixture=`
   import {solve,verify,specialRule} from './lib/draw.mjs'
   const s={year:2031,people:Object.fromEntries(['a','b','c','d'].map((id,i)=>[id,{active:true,household:i<2?'Lake':'Bay',generation:i%2?'older':'second'}])),history:{},choices:{}}
   const home={a:'b',b:'a',c:'d',d:'c'}, gen={a:'c',c:'a',b:'d',d:'b'}
   const summary=[verify(s,home).valid,verify(s,gen).valid,!!solve(s).picks,!!specialRule(2031),!!specialRule(2032)]
   console.log(JSON.stringify(summary))
 `
 assert.deepEqual(under({},fixture),[true,true,true,false,false])
 assert.deepEqual(under({households:'avoid'},fixture),[false,true,true,false,false])
 assert.deepEqual(under({households:'record',special:{year:2031,type:'same-household'}},fixture),[true,false,true,true,false])
 assert.deepEqual(under({generations:true,special:{year:2031,type:'same-generation'}},fixture),[false,true,true,true,false])
})

test('date extensions use the configured local minute even without a countdown',()=>{
 const data=under({deadline:'11-10',dueTime:'17:30',countdown:false,timeZone:'America/St_Johns'},`
 import {fresh} from './lib/exchange.mjs'
 import {seasonInfo,checkDeadline,nextWake} from './lib/attendance.mjs'
 import {christmasClock} from './lib/calendar.mjs'
 const s=fresh()
 for (const id of ['a','b','c']) s.people[id]={active:true}
 s.extension={mode:'date',date:'2027-11-20'}
 const clock=at=>({now:Date.parse(at),...christmasClock(Date.parse(at))})
 const prior=clock('2027-11-20T20:59:59.999Z')
 checkDeadline(s,prior)
 const info=seasonInfo(s,prior), wake=nextWake(s,prior)
 checkDeadline(s,clock('2027-11-20T21:00:00Z'))
 console.log(JSON.stringify([info.dueLocal,info.checkInMs,wake-prior.now,info.stage,s.phase]))
 `)
 assert.deepEqual(data,['2027-11-20T17:30',1,1,'open','released'])
})

test('an impossible within-group theme points to the relevant roster field only', () => {
 const code=`
   import {fresh} from './lib/exchange.mjs'
   import {earlyWarning} from './lib/attendance.mjs'
   const s=fresh(), clock={year:s.year,now:Date.parse('2027-06-01T12:00Z')}
   s.people={a:{active:true,generation:'older',household:'Oak'}, b:{active:true,generation:'second',household:'Fir'}}
   console.log(JSON.stringify(earlyWarning(s,clock)))
 `
 const options={households:'record',generations:true}
 const conflict=code.replace('console.log', "s.people.b.generation='older';s.people.b.household='Oak';s.history[2026]={a:'b'};console.log")
 for (const type of ['same-household','same-generation'])
   assert.deepEqual(under({...options,special:{year:2027,type}},conflict),['history'])
 assert.deepEqual(under({...options,special:{year:2027,type:'same-household'}},code),['household'])
 assert.deepEqual(under({...options,special:{year:2027,type:'same-generation'}},code),['group'])
})
