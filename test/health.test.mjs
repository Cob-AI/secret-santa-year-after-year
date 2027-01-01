import test from 'node:test'
import assert from 'node:assert/strict'
import {start} from './helpers.mjs'
test('a probe checks storage without exposing configuration or identities',async t=>{
 const base=await start(t)
 const response=await fetch(base+'/health')
 assert.equal(response.status,200)
 assert.deepEqual(await response.json(),{ok:true})
})
