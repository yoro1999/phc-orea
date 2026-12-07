import {readFile} from 'node:fs/promises'
import path from 'node:path'
import type {NextRequest} from 'next/server'
import {session} from '../../../lib/vercel-auth'

export async function GET(request:NextRequest,{params}:{params:Promise<{image:string}>}) {
  const {image}=await params
  if(process.env.NEXT_PUBLIC_SUPABASE_URL || !/^[a-f0-9]{64}\.webp$/.test(image)) return new Response(null,{status:404})
  try {
    const shared=Boolean(process.env.BLOB_READ_WRITE_TOKEN)
    if(shared&&!session(request)) return new Response(null,{status:401,headers:{'Cache-Control':'no-store'}})
    const buffer=await readFile(path.join(process.cwd(),'private/products',image))
    return new Response(new Uint8Array(buffer),{headers:{'Content-Type':'image/webp','Cache-Control':shared?'private, max-age=3600':'public, max-age=31536000, immutable'}})
  } catch { return new Response(null,{status:404}) }
}
