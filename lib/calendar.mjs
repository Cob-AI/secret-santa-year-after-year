import { site } from './config.mjs'

const day = 86400000
const advance = (date, n = 1) => new Date(Date.parse(date + 'T00:00Z') + day * n).toISOString().slice(0, 10)

// All comparisons use the installation's timezone, independent of the host and browser.
export function makeCalendar(config) {
  const format = new Intl.DateTimeFormat('sv-SE', {
    timeZone: config.timeZone, hourCycle: 'h23', year: 'numeric', month:'2-digit',
    day:'2-digit', hour:'2-digit', minute:'2-digit',
  })
  const localMinute = ms => format.format(ms).replace(' ', 'T')
  function localTime(text) {
    if (typeof text !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(text)) return NaN
    const naive = Date.parse(text+'Z')
    if (!Number.isFinite(naive)) return NaN
    // Sample both sides of any DST change, including non-integral offsets.
    const candidates = new Set()
    for (const probe of [naive-day, naive, naive+day]) {
      const offset = Date.parse(localMinute(probe)+'Z') - probe
      if (localMinute(naive-offset)===text) candidates.add(naive-offset)
    }
    return candidates.size===1 ? [...candidates][0] : NaN
  }
  // For automatic jobs move a missing or ambiguous minute forward.
  function boundary(text) {
    let ms=localTime(text)
    for (let i=1;!Number.isFinite(ms) && i<=1440;i++) {
      const next=new Date(Date.parse(text+'Z')+i*60000).toISOString().slice(0,16)
      ms=localTime(next)
    }
    if(!Number.isFinite(ms))throw Error('Date has no local boundary')
    return ms
  }
  function christmasClock(now) {
    const date=localMinute(now).slice(0,10)
    const year=Number(date.slice(0,4)) + Number(date.slice(5)>='12-26')
    return {year,changesInMs:boundary(year+'-12-26T00:00')-now}
  }
  const opens = year => boundary((year-Number(config.opening>='12-26'))+'-'+config.opening+'T00:00')
  function replyDate(year) {
    if(config.deadline!=='thanksgiving') return year+'-'+config.deadline
    const first = new Date(Date.UTC(year,9,1)).getUTCDay()
    return year+'-10-'+String(9+((8-first)%7)).padStart(2,'0')
  }
  const afterDate = date => boundary(advance(date)+'T00:00')
  function nextStart(ms,duration=config.countdown?3600000:0) {
    const today=localMinute(ms).slice(0,10)
    for(let i=0;i<3;i++) {
      const date=advance(today,i)
      const open=boundary(date+'T'+config.dayStart)
      const end=boundary(date+'T'+config.dayEnd)
      const start=Math.max(ms,open)
      if(start+duration<=end) return start
    }
    throw Error('No available time in the draw window')
  }
  return {opens,christmasClock,localTime,localMinute,replyDate,afterDate,nextStart,boundary}
}
export const {opens,christmasClock,localTime,localMinute,replyDate,afterDate,nextStart,boundary}=makeCalendar(site)
