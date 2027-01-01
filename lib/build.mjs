import {domain,productionPath} from './production.mjs'
import {build} from '../scripts/build.mjs'
if(process.env.VERCEL_ENV==='production') {
  productionPath(process.env,new URL('https://'+domain))
} else if(process.env.VERCEL_ENV!=='preview'||!process.env.SANTA_PREVIEW_PROJECT||
          process.env.VERCEL_PROJECT_ID!==process.env.SANTA_PREVIEW_PROJECT) throw Error('No approved project')
build()
