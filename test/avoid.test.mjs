import test from 'node:test'
import assert from 'node:assert/strict'
import { solve, verify } from '../lib/draw.mjs'

test('concentrated avoids, even all possible names, cannot make a feasible draw fail', () => {
  for (let size=3;size<=25;size++) {
    const ids=Array.from({length:size},(_,i)=>'p'+i)
    const s={year:2030,people:Object.fromEntries(ids.map(id=>[id,{active:true}])),choices:{},history:{}}
    for(const target of [ids.slice(0,1),ids.slice(0,2),ids]) {
      for(const id of ids) s.choices[id]={want:[],avoid:target.filter(p=>p!==id)}
      const {picks}=solve(s)
      assert.ok(verify(s,picks).valid)
      assert.deepEqual(Object.values(picks).sort(),ids.slice().sort())
      assert.equal(verify(s,picks).avoided,target.length)
    }
  }
})
