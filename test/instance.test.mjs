import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {mkdtempSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {listen} from '../server.mjs'
import {register,client} from './helpers.mjs'

test('a shared installation cannot bootstrap on the internet and reuses the local owner', async t=>{
 const tmp=mkdtempSync(join(tmpdir(),'site-'))
 t.after(()=>rmSync(tmp,{recursive:true,force:true}))
 const db=join(tmp,'state.sqlite')
 const clock=()=>Date.parse('2027-09-01T15:00Z')
 await assert.rejects(listen(0,db,clock,{shared:true}),/local owner/)
 const setup=await listen(0,db,clock)
 const origin='http://127.0.0.1:'+setup.address().port
 const pass=randomUUID()
 await register(client(origin),'Winter',pass)
 await new Promise(resolve=>setup.close(resolve))
 const live=await listen(0,db,clock,{shared:true})
 t.after(()=>live.close())
 const url='http://127.0.0.1:'+live.address().port
 assert.equal((await fetch(url+'/api/view')).status,403)
 const {request}=await import('node:http')
 const post=(op,b)=>new Promise((resolve,reject)=>{
   const req=request(url+'/api/'+op,{method:'POST',headers:{host:'exchange.example.org',origin:'https://exchange.example.org','content-type':'application/json'}},r=>{r.resume();resolve(r)})
   req.on('error',reject)
   req.end(JSON.stringify(b))
 })
 assert.equal((await post('setup',{email:'other@example.org',pass})).statusCode,403)
 const login=await post('login',{email:'winter@example.org',pass})
 assert.equal(login.statusCode,200)
 assert.match(login.headers['set-cookie'][0],/Secure/)
})
