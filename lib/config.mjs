// Configuration is public data. Credentials never belong in this file or its inputs.
import { readFileSync } from 'node:fs'
const defaults = {
  brand:'Family Christmas', signedBrand:'Secret Santa', eventTitle:'Secret Santa',
  giftLabel:'Joke gift draw', shareTitle:'Family Christmas', publicUrl:'', operatorName:'',
  holidayName:'Canadian Thanksgiving', groupTab:'Family', shareChannel:'facebook',
  firstYear:2027, timeZone:'America/Toronto', zoneLabel:'Toronto', opening:'12-26',
  deadline:'thanksgiving', dueTime:'19:00', dayStart:'07:00', dayEnd:'20:00',
  countdown:true, partners:true, generations:false, households:false, push:false, special:null,
}
function ensure(ok,key) {
  if (!ok) throw Error('Invalid installation setting: '+key)
}
export function settings(input) {
  ensure(input && Object.getPrototypeOf(input)===Object.prototype,'settings')
  for (const k of Object.keys(input)) ensure(Object.hasOwn(defaults,k),k)
  const s={...defaults,...input}
  ensure(['facebook','group'].includes(s.shareChannel),'shareChannel')
  ensure(['Family','Group'].includes(s.groupTab),'groupTab')
  ensure(['Thanksgiving','Canadian Thanksgiving'].includes(s.holidayName),'holidayName')
  for(const k of ['brand','signedBrand','eventTitle','giftLabel','shareTitle','zoneLabel','operatorName']) {
    ensure(typeof s[k]==='string'&&s[k].length<=80&&!/[<>\x00-\x1f]/.test(s[k])&&(k==='operatorName'||s[k].trim()),k)
  }
  for(const k of ['countdown','partners','generations','push']) ensure(typeof s[k]==='boolean',k)
  ensure([false,'avoid','record'].includes(s.households),'households')
  if(s.publicUrl) {
    const u=new URL(s.publicUrl)
    ensure(u.protocol==='https:' && s.publicUrl===u.origin,'publicUrl')
  } else ensure(s.publicUrl==='','publicUrl')
  ensure(Number.isInteger(s.firstYear)&&s.firstYear>=2000&&s.firstYear<=2200,'firstYear')
  ensure(typeof s.timeZone==='string' && /^[\w+/-]+$/.test(s.timeZone),'timeZone')
  new Intl.DateTimeFormat('en',{timeZone:s.timeZone})
  for(const k of ['opening','deadline']) {
    if(k==='deadline'&&s[k]==='thanksgiving')continue
    ensure(typeof s[k]==='string'&&/^\d\d-\d\d$/.test(s[k]) && Number.isFinite(Date.parse('2027-'+s[k])) &&
      new Date('2027-'+s[k]).toISOString().slice(5,10)===s[k],k)
  }
  // Year names roll on December 26. An opening in the final six days belongs to next Christmas.
  ensure(s.deadline==='thanksgiving'||s.deadline<='12-24','deadline')
  const earliest=s.deadline==='thanksgiving'?'10-09':s.deadline
  ensure(s.opening>='12-26'||s.opening<=earliest,'opening')
  for(const k of ['dueTime','dayStart','dayEnd'])ensure(typeof s[k]==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(s[k]),k)
  const minutes = x => Number(x.slice(0,2))*60+Number(x.slice(3))
  ensure(minutes(s.dayEnd)-minutes(s.dayStart)>=(s.countdown?60:1),'dayEnd')
  if(s.special!==null){
    const {year,type}=s.special
    ensure(Number.isInteger(year)&&year>=s.firstYear &&
      Object.keys(s.special).every(key=>['type','year'].includes(key)),'special')
    ensure((type==='older-partners'&&s.partners&&s.generations&&s.households!=='avoid')||
      (type==='partners'&&s.partners&&s.households!=='avoid')||
      (type==='same-generation'&&s.generations)||
      (type==='same-household'&&s.households==='record'),'special.type')
    Object.freeze(s.special)
  }
  return Object.freeze(s)
}
export const site=settings(process.env.SANTA_SETTINGS ? JSON.parse(readFileSync(process.env.SANTA_SETTINGS,'utf8')) : {})
