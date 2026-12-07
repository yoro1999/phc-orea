import {createHmac,timingSafeEqual} from 'node:crypto'
import type {NextRequest,NextResponse} from 'next/server'
import {RequestError} from './vercel-store'

const cookie='catalog_member'
const duration=60*60*24*7

function sign(value:string) {
  return createHmac('sha256',process.env.BLOB_READ_WRITE_TOKEN!).update(value).digest('base64url')
}
function equal(a:string,b:string) {
  const left=Buffer.from(a),right=Buffer.from(b)
  return left.length===right.length && timingSafeEqual(left,right)
}
function members():Map<string,string> {
  try {
    const decoded:unknown=JSON.parse(process.env.CATALOG_MEMBERS_JSON??'null')
    if(!decoded||typeof decoded!=='object'||Array.isArray(decoded)) throw Error()
    const entries=Object.entries(decoded)
    if(!entries.length||entries.some(([name,password])=>!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(name)||name!==name.toLowerCase()||typeof password!=='string'||password.length<16)) throw Error()
    return new Map(entries)
  } catch {
    throw new RequestError(503,'共享工作区未配置成员账号')
  }
}
export function authenticate(email:string,password:string) {
  const expected=members().get(email)
  if(!expected||!equal(sign(password),sign(expected))) throw new RequestError(401,'邮箱或访问密码有误')
  const payload=Buffer.from(JSON.stringify({email,expires:Date.now()+duration*1000})).toString('base64url')
  return payload+'.'+sign(payload+'.'+expected)
}
export function session(request:NextRequest) {
  const allowed=members()
  const [payload,signature]=request.cookies.get(cookie)?.value.split('.')??[]
  if(!payload||!signature||payload.length>700) return null
  try {
    const {email,expires}=JSON.parse(Buffer.from(payload,'base64url').toString('utf8'))
    const password=allowed.get(email)
    return password&&typeof expires==='number'&&expires>Date.now()&&equal(signature,sign(payload+'.'+password))?email as string:null
  } catch {return null}
}
export function setSession(request:NextRequest,response:NextResponse,value:string) {
  response.cookies.set(cookie,value,{httpOnly:true,secure:request.nextUrl.protocol==='https:',sameSite:'strict',path:'/',maxAge:value?duration:0})
}
