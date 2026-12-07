import {createHash} from 'node:crypto'
import {BlobAlreadyExistsError,get,put} from '@vercel/blob'
import {NextRequest,NextResponse} from 'next/server'
import {z} from 'zod'
import {audit,editLocal} from '../../../../lib/catalog-changes'
import {authenticate,session,setSession} from '../../../../lib/vercel-auth'
import {readState,RequestError,updateState} from '../../../../lib/vercel-store'
import type {Catalog,Patch,Product,Suggestion} from '../../../../lib/model'

export const runtime='nodejs'
export const dynamic='force-dynamic'
type Context={params:Promise<{parts?:string[]}>}
const headers={'Cache-Control':'private, no-store'}
const json=(data:unknown,status=200)=>NextResponse.json(data,{status,headers})
const imageName=/^[a-f0-9]{64}\.(webp|jpg|png|gif|avif)$/
const fieldPrice=z.number().min(0).max(9999999999.99).refine(n=>Math.abs(n*100-Math.round(n*100))<0.001).nullable()
const fieldName=z.string().trim().min(1).max(120)
const hash=z.string().regex(/^[a-f0-9]{64}$/)
const image=z.string().regex(imageName).nullable()
const changes=z.object({name:fieldName.optional(),cost:fieldPrice.optional(),price:fieldPrice.optional(),notes:z.string().max(4000).optional(),image:image.optional()}).strict()
const mutation=z.discriminatedUnion('action',[
  z.object({action:z.literal('create'),name:z.string().trim().max(120),image,hash:hash.nullable(),details:changes}),
  z.object({action:z.literal('edit'),id:z.guid(),revision:z.number().int().positive(),patch:changes,suggestion:z.uuid().optional(),restore:z.number().int().safe().optional()}),
  z.object({action:z.literal('suggest'),id:z.guid(),name:z.string().trim().max(120),price:fieldPrice}),
])

function configured() {
  if(!process.env.BLOB_READ_WRITE_TOKEN) throw new RequestError(503,'共享存储尚未配置')
}
function failure(error:unknown) {
  if(error instanceof RequestError) return json({message:error.message},error.status)
  if(error instanceof z.ZodError||error instanceof SyntaxError) return json({message:'提交内容格式有误'},400)
  console.error('catalog storage request failed',error instanceof Error?error.name:'UnknownError')
  return json({message:'共享存储暂时无法访问'},503)
}
function version(etag:string|null) { return etag??'"seed-v1"' }

export async function GET(request:NextRequest,{params}:Context) {
  try {
    configured()
    const email=session(request)
    if(!email) throw new RequestError(401,'请登录共享工作区')
    const parts=(await params).parts??[]
    if(parts[0]==='image'&&parts.length===2&&imageName.test(parts[1])) {
      const result=await get('catalog/images/'+parts[1],{access:'private'})
      if(!result||result.statusCode!==200) return new Response(null,{status:404,headers})
      return new Response(result.stream,{headers:{'Content-Type':result.blob.contentType,'X-Content-Type-Options':'nosniff','Cache-Control':'private, max-age=3600'}})
    }
    if(parts.length) return json({message:'页面不存在'},404)
    const {catalog,etag}=await readState()
    const current=version(etag)
    if(request.headers.get('if-none-match')===current) return new Response(null,{status:304,headers:{...headers,ETag:current}})
    return NextResponse.json({catalog,email},{headers:{...headers,ETag:current}})
  } catch(error) { return failure(error) }
}

function apply(draft:Catalog,op:z.infer<typeof mutation>,email:string) {
  if(op.action==='create') {
    if(op.hash&&draft.products.some(p=>p.source_hash===op.hash||p.image?.startsWith(op.hash+'.'))) throw new RequestError(409,'重复图片')
    const id=crypto.randomUUID()
    const code='SP-'+id.replaceAll('-','').slice(0,12).toUpperCase()
    const row:Product={id,code,name:op.name||code,image:op.image,source_hash:op.hash,revision:1,cost:op.details.cost??null,price:op.details.price??null,notes:op.details.notes??''}
    draft.products.unshift(row)
    audit(draft,null,row,'新增商品',email)
    return
  }
  const current=draft.products.find(p=>p.id===op.id)
  if(!current) throw new RequestError(404,'商品不存在')
  if(op.action==='suggest') {
    if(!op.name&&op.price===null) throw new RequestError(400,'请填写推荐名称或推荐售价')
    const entry:Suggestion={id:crypto.randomUUID(),product_id:op.id,name:op.name||null,price:op.price,author:email,created_at:new Date().toISOString()}
    draft.suggestions.unshift(entry)
    audit(draft,null,entry,'提交推荐',email)
    return
  }
  if(current.revision!==op.revision) throw new RequestError(409,'商品已被其他成员更新，请重新打开编辑')
  let patch:Patch=op.patch
  let action='编辑商品'
  if(op.suggestion) {
    const proposal=draft.suggestions.find(s=>s.id===op.suggestion&&s.product_id===op.id)
    if(!proposal) throw new RequestError(404,'推荐不存在')
    patch={...(proposal.name!==null?{name:proposal.name}:{}),...(proposal.price!==null?{price:proposal.price}:{})}
    action='采纳推荐'
  } else if(op.restore) {
    const item=draft.history.find(h=>h.id===Math.abs(op.restore!)&&h.product_id===op.id)
    const snapshot=op.restore<0?item?.before:item?.after
    if(!snapshot||!('revision' in snapshot)) throw new RequestError(404,'历史版本不存在')
    patch=snapshot
    action='恢复历史'
  }
  editLocal(draft,current,patch,action,email)
}

export async function POST(request:NextRequest,{params}:Context) {
  try {
    configured()
    if(request.headers.get('origin')!==request.nextUrl.origin) throw new RequestError(403,'请求来源无效')
    const parts=(await params).parts??[]
    if(parts.length===1&&parts[0]==='login') {
      const input=z.object({email:z.email().max(254).transform(v=>v.toLowerCase()),password:z.string().max(512)}).parse(await request.json())
      const response=json({email:input.email})
      setSession(request,response,authenticate(input.email,input.password))
      return response
    }
    if(parts.length===1&&parts[0]==='logout') {
      const response=json({})
      setSession(request,response,'')
      return response
    }
    const email=session(request)
    if(!email) throw new RequestError(401,'请登录共享工作区')
    if(parts.length===1&&parts[0]==='image') {
      if(Number(request.headers.get('content-length'))>4*1024*1024) throw new RequestError(413,'图片超过 4 MB')
      const original=z.string().regex(/^[a-f0-9]{64}$/).parse(request.headers.get('x-source-hash'))
      const bytes=Buffer.from(await request.arrayBuffer())
      if(!bytes.length||bytes.length>4*1024*1024) throw new RequestError(413,'图片超过 4 MB')
      if(bytes.subarray(0,3).toString('hex')!=='ffd8ff') throw new RequestError(400,'图片格式无效')
      const key=createHash('sha256').update(bytes).digest('hex')+'.jpg'
      try {
        await put('catalog/images/'+key,bytes,{access:'private',contentType:'image/jpeg',addRandomSuffix:false,allowOverwrite:false})
      } catch(error) {if(!(error instanceof BlobAlreadyExistsError)) throw error}
      return json({key,hash:original})
    }
    if(parts.length) return json({message:'页面不存在'},404)
    const op=mutation.parse(await request.json())
    return json({catalog:await updateState(draft=>apply(draft,op,email)),email})
  } catch(error) {return failure(error)}
}
