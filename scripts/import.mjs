import { readdir, readFile, mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import sharp from 'sharp'
import { createClient } from '@supabase/supabase-js'

const cloud = process.argv.includes('--cloud')
const root = process.argv.slice(2).find(arg => !arg.startsWith('--')) ?? '.'
const url = process.env.NEXT_PUBLIC_SUPABASE_URL
const key = process.env.SUPABASE_SERVICE_ROLE_KEY
if (cloud && (!url || !key)) throw Error('请配置 Supabase URL 和服务端密钥')
const db = cloud ? createClient(url, key, {auth:{persistSession:false}}) : null
const names = JSON.parse(await readFile('scripts/names.json', 'utf8'))
const skip = new Set(['node_modules','public','private','.next','.git','.agents','.codex','.aws'])
async function* images(dir) {
  const entries = await readdir(dir,{withFileTypes:true})
  for (const entry of entries.sort((a,b)=>a.name.localeCompare(b.name,'en',{numeric:true}))) {
    if (entry.name.startsWith('.') || skip.has(entry.name)) continue
    const path = join(dir,entry.name)
    if (entry.isDirectory()) yield* images(path)
    if (entry.isFile() && /\.(jpe?g|png|webp|avif|gif|tiff?|heic|heif)$/i.test(entry.name)) yield [path,entry.name]
  }
}
const rows=[]
const seen=new Set()
if (!cloud) await mkdir('private/products',{recursive:true})
for await (const [path,file] of images(root)) {
  const original=await readFile(path)
  const hash=createHash('sha256').update(original).digest('hex')
  if(seen.has(hash)) continue
  seen.add(hash)
  const code='SP-'+hash.slice(0,8).toUpperCase()
  const image=hash+'.webp'
  const row={id:hash.slice(0,32).replace(/^(........)(....)(....)(....)(............)$/,'$1-$2-$3-$4-$5'),code,name:names[hash]??code,cost:null,price:null,notes:'',image,source_hash:hash,revision:1}
  if(db){
    const result=await db.from('products').select('id').eq('source_hash',hash).maybeSingle()
    if(result.error) throw result.error
    if(result.data) continue
  }
  const thumb=await sharp(original).rotate().resize({width:1200,height:1200,fit:'inside',withoutEnlargement:true}).webp({quality:84}).toBuffer()
  if(db){
    const upload=await db.storage.from('product-images').upload(image,thumb,{contentType:'image/webp'})
    if(upload.error && upload.error.status!==409 && String(upload.error.statusCode)!=='409') throw upload.error
    const insert=await db.from('products').upsert(row,{onConflict:'source_hash',ignoreDuplicates:true})
    if(insert.error) throw insert.error
  }else await writeFile(join('private/products',image),thumb)
  rows.push(row)
  console.log(code,file,row.name)
}
if(!cloud && rows.length) await writeFile('lib/seed.json',JSON.stringify(rows,null,2)+'\n')
console.log(`完成：${rows.length} 件商品`)
