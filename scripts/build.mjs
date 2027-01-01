// Small ordered source units share one module scope. Generate into a dedicated output directory.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { site } from '../lib/config.mjs'

const source = file=>readFileSync(new URL('../client/'+file,import.meta.url),'utf8')
const parts = JSON.parse(source('order.json'))
const { signedBrand, special, operatorName, ...publicSettings }=site
const settings = 'const site = '+JSON.stringify(publicSettings)+'\n'
export function assets() {
  return {
    'index.html':source('index.html').replace(/%%(BRAND|GIFT_LABEL)%%/g,
      (_,label)=>(label==='BRAND'?site.brand:site.giftLabel).replaceAll('&','&amp;').replaceAll('<','&lt;')),
    'app.css':source('app.css'),
    'app.js':settings+parts.map(n=>'// client/'+n+'.js\n'+source(n+'.js')).join('\n'),
    'alerts.js':'const site = '+JSON.stringify({brand:site.brand,countdown:site.countdown})+'\n'+source('alerts.js'),
    'gift.svg':readFileSync(new URL('../public/gift.svg',import.meta.url),'utf8'),
  }
}
export function build(dir='dist') {
  mkdirSync(dir,{recursive:true})
  for (const [name,body] of Object.entries(assets()))writeFileSync(join(dir,name),body)
}
