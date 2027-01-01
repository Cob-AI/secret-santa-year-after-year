import test from 'node:test'
import assert from 'node:assert/strict'
import { settings } from '../lib/config.mjs'
test('settings validate at startup, reject unknown keys and keep the family theme out of other groups',()=>{
 const s=settings({})
 assert.equal(s.countdown,true)
 assert.equal(s.special,null)
 assert.equal(s.dayStart,'07:00')
 for(const bad of [{timeZone:'nowhere'},{opening:'11-31'},{deadline:'13-22'},{opening:'12-19',deadline:'10-05'},{deadline:'04-31'},{dueTime:'10:99'},{dayStart:'19:00',dayEnd:'19:59'},{unknown:'x'},{brand:'<script>'},{publicUrl:'javascript:wrong'},{special:{year:2030,type:'other'}}])assert.throws(()=>settings(bad))
})
