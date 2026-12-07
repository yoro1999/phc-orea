import Workspace from './workspace'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import type { Product } from '../lib/model'

export const dynamic='force-dynamic'
export default async function Home() {
  const shared=Boolean(process.env.BLOB_READ_WRITE_TOKEN)
  const url=process.env.NEXT_PUBLIC_SUPABASE_URL
  const key=process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
  if(!shared&&Boolean(url)!==Boolean(key)) throw Error('请同时设置 Supabase URL 与 publishable key')
  const config=!shared&&url&&key?{url,key}:null
  let seed:Product[]=[]
  if(!config&&!shared) {
    try { seed=JSON.parse(await readFile(path.join(process.cwd(),'lib/seed.json'),'utf8')) }
    catch(error) { if((error as NodeJS.ErrnoException).code!=='ENOENT') throw error }
  }
  return <Workspace config={config} seed={seed} shared={shared} vision={!shared&&Boolean(process.env.CATALOG_VISION_URL&&process.env.CATALOG_VISION_MODEL)}/>
}
