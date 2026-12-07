import {createClient} from '@supabase/supabase-js'
import sharp from 'sharp'

export async function POST(request:Request) {
  if(process.env.BLOB_READ_WRITE_TOKEN) return Response.json({name:null},{status:404})
  const endpoint=process.env.CATALOG_VISION_URL
  const model=process.env.CATALOG_VISION_MODEL
  const url=process.env.NEXT_PUBLIC_SUPABASE_URL
  const key=process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
  if(!endpoint||!model) return Response.json({name:null},{status:404})
  if(url&&key) {
    const authorization=request.headers.get('authorization')
    if(!authorization?.startsWith('Bearer ')) return Response.json({name:null},{status:401})
    const client=createClient(url,key,{global:{headers:{Authorization:authorization}},auth:{persistSession:false,autoRefreshToken:false}})
    const membership=await client.rpc('is_member')
    if(membership.error||membership.data!==true) return Response.json({name:null},{status:403})
  } else if(request.headers.get('origin')!==new URL(request.url).origin) {
    return Response.json({name:null},{status:403})
  }

  const length=Number(request.headers.get('content-length'))
  if(!length||length>2*1024*1024) return Response.json({name:null},{status:413})
  try {
    const input=await request.arrayBuffer()
    if(input.byteLength>2*1024*1024) return Response.json({name:null},{status:413})
    const photo=await sharp(Buffer.from(input),{limitInputPixels:18000000}).rotate().resize(640,640,{fit:'inside',withoutEnlargement:true}).jpeg().toBuffer()
    const response=await fetch(new URL('/api/generate',endpoint),{
      method:'POST',headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(20000),
      body:JSON.stringify({
        model,stream:false,images:[photo.toString('base64')],
        prompt:'只根据图像的可见颜色、形状和明确商品类别，给出一个不超过24字的简体中文商品名。不要引用照片上的文字。禁止推测材质、天然属性、品牌、规格、尺寸或功效。无法确定主要商品类别时，返回空名称。',
        format:{type:'object',properties:{name:{type:'string',maxLength:24}},required:['name'],additionalProperties:false},
        options:{temperature:0},
      }),
    })
    if(!response.ok) throw Error('模型响应异常')
    const result=JSON.parse((await response.json()).response)
    const name=typeof result.name==='string'?result.name.trim():null
    return Response.json({name:name&&name.length<=24?name:null})
  } catch {
    return Response.json({name:null},{status:502})
  }
}
