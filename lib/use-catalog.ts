'use client'

import {createClient} from '@supabase/supabase-js'
import {useCallback,useEffect,useMemo,useRef,useState} from 'react'
import {audit,editLocal} from './catalog-changes'
import {changeLocal,readImage,readLocal,saveImage,storageKey} from './local'
import {empty,type Catalog,type History,type Patch,type Product,type Suggestion} from './model'
import {preparePhoto,visionPhoto} from './photos'

export type Config={url:string;key:string}|null
export const message=(error:unknown)=>typeof error==='object'&&error!==null&&'message' in error?String(error.message):'操作失败'
function checked<T>(result:{data:T;error:unknown}):T {
  if(result.error) throw result.error
  return result.data
}

export function useCatalog(config:Config,seed:Product[],shared:boolean) {
  const cloud=useMemo(()=>config?createClient(config.url,config.key):null,[config])
  const [catalog,setCatalog]=useState<Catalog>(cloud||shared?empty:{...empty,products:seed})
  const [email,setEmail]=useState<string|null>(null)
  const [member,setMember]=useState(false)
  const [ready,setReady]=useState(!cloud&&!shared)
  const [live,setLive]=useState(false)
  const [error,setError]=useState('')
  const urls=useRef(new Map<string,{value:Promise<string>;expires:number}>())
  const generation=useRef(0)
  const etag=useRef<string|null>(null)
  const identity=useRef<string|null|undefined>(undefined)

  const refresh=useCallback(async()=>{
    const ticket=++generation.current
    if(shared) {
      const response=await fetch('/api/shared',{cache:'no-store',headers:etag.current?{'If-None-Match':etag.current}:undefined})
      if(ticket!==generation.current) return
      setReady(true)
      if(response.status===401) {
        etag.current=null
        setEmail(null);setMember(false);setLive(false);setCatalog(empty)
        return
      }
      if(response.status===304) {setLive(true);setError('');return}
      const data=await response.json()
      if(ticket!==generation.current) return
      if(!response.ok) throw Error(data.message)
      etag.current=response.headers.get('etag')
      setCatalog(data.catalog);setEmail(data.email);setMember(true);setLive(true);setError('')
      return
    }
    if(!cloud) { setCatalog(readLocal(seed)); return }
    async function readAll<T>(table:'products'|'suggestions'|'history',order:string,ascending:boolean) {
      const rows:T[]=[]
      for(let start=0;;start+=500) {
        const batch=checked(await cloud!.from(table).select('*').order(order,{ascending}).range(start,start+499)) as T[]
        rows.push(...batch)
        if(batch.length<500) return rows
      }
    }
    const [products,suggestions,history]=await Promise.all([
      readAll<Product>('products','code',true),readAll<Suggestion>('suggestions','created_at',false),readAll<History>('history','id',false),
    ])
    if(ticket===generation.current) setCatalog({products,suggestions,history})
  },[cloud,seed,shared])

  useEffect(()=>{
    if(shared) {
      let inFlight=false
      let disposed=false
      const load=()=>{
        if(inFlight||document.visibilityState==='hidden') return
        inFlight=true
        void refresh().catch(error=>{
          if(disposed) return
          setReady(true);setLive(false);setError(message(error))
        }).finally(()=>{inFlight=false})
      }
      load()
      window.addEventListener('focus',load)
      document.addEventListener('visibilitychange',load)
      const poll=email?setInterval(load,4000):undefined
      return ()=>{
        disposed=true
        window.removeEventListener('focus',load)
        document.removeEventListener('visibilitychange',load)
        clearInterval(poll)
      }
    }
  },[email,refresh,shared])

  useEffect(()=>{
    if(shared) return
    if(!cloud) {
      const load=()=>void refresh().catch(e=>setError(message(e)))
      load()
      const update=(event:StorageEvent)=>{if(event.key===storageKey) load()}
      window.addEventListener('storage',update)
      return ()=>window.removeEventListener('storage',update)
    }
    const {data:{subscription}}=cloud.auth.onAuthStateChange((_event,session)=>{
      const next=session?.user.email??null
      if(identity.current===next) return
      identity.current=next
      ++generation.current
      for(const entry of urls.current.values()) void entry.value.then(url=>{if(url.startsWith('blob:')) URL.revokeObjectURL(url)}).catch(()=>{})
      urls.current.clear()
      setCatalog(empty)
      setMember(false)
      setEmail(next)
      setReady(!session)
    })
    return ()=>subscription.unsubscribe()
  },[cloud,refresh,shared])

  useEffect(()=>{
    if(!cloud||!email) return
    let stopped=false
    let timer:ReturnType<typeof setTimeout>
    let channel:ReturnType<typeof cloud.channel>|undefined
    const load=()=>void refresh().catch(e=>{if(!stopped)setError(message(e))})
    const schedule=()=>{clearTimeout(timer);timer=setTimeout(load,100)}
    void (async()=>{
      try {
        const allowed=checked(await cloud.rpc('is_member'))
        if(stopped||!allowed) return
        setMember(true)
        channel=cloud.channel('catalog-changes')
        for(const table of ['products','suggestions','history']) {
          channel.on('postgres_changes',{event:'*',schema:'public',table},schedule)
        }
        channel.subscribe(status=>{
          if(stopped) return
          setLive(status==='SUBSCRIBED')
          if(status==='SUBSCRIBED') schedule()
        })
        await refresh()
      } catch(e) { if(!stopped)setError(message(e)) }
      finally { if(!stopped)setReady(true) }
    })()
    window.addEventListener('focus',load)
    const poll=setInterval(load,30000)
    return ()=>{
      stopped=true
      ++generation.current
      if(channel) void cloud.removeChannel(channel)
      clearInterval(poll)
      clearTimeout(timer)
      window.removeEventListener('focus',load)
      setLive(false)
    }
  },[cloud,email,refresh])

  const imageUrl=useCallback(async(key:string)=>{
    if(shared) return key.endsWith('.webp')?'/sample/'+key:'/api/shared/image/'+key
    const existing=urls.current.get(key)
    if(existing && existing.expires>Date.now()) return existing.value
    const value=cloud?cloud.storage.from('product-images').createSignedUrl(key,7200).then(result=>checked(result)!.signedUrl):
      readImage(key).then(blob=>blob?URL.createObjectURL(blob):'/sample/'+key)
    urls.current.set(key,{value,expires:cloud?Date.now()+6900000:Infinity})
    try {return await value}
    catch(error) { urls.current.delete(key);throw error }
  },[cloud,shared])

  async function sharedPost<T>(endpoint:string,data:BodyInit,headers:HeadersInit):Promise<T> {
    const response=await fetch('/api/shared'+endpoint,{method:'POST',body:data,headers})
    const result=await response.json()
    if(!response.ok) throw Error(result.message??'共享操作失败')
    return result
  }
  const postJson=<T,>(endpoint:string,data:unknown)=>sharedPost<T>(endpoint,JSON.stringify(data),{'Content-Type':'application/json'})
  async function loginShared(address:string,password:string) {
    await postJson('/login',{email:address,password})
    etag.current=null
    await refresh()
  }
  async function logout() {
    if(!shared) {await cloud?.auth.signOut();return}
    await postJson('/logout',{})
    etag.current=null
    ++generation.current
    setEmail(null);setCatalog(empty);setMember(false);setLive(false)
  }
  async function mutate(data:unknown) {
    await postJson('',data)
    etag.current=null
    try {await refresh()}
    catch {setLive(false);setError('已保存，正在重新连接共享工作区')}
  }

  async function upload(file:File, checkDuplicate=false) {
    const prepared=await preparePhoto(file)
    if(checkDuplicate&&catalog.products.some(p=>p.source_hash===prepared.hash||p.image?.startsWith(prepared.hash+'.'))) throw Error('重复图片')
    if(shared) {
      const jpeg=await visionPhoto(prepared.file,1600)
      return sharedPost<{key:string;hash:string}>('/image',jpeg,{'Content-Type':'image/jpeg','X-Source-Hash':prepared.hash})
    }
    if(cloud) {
      const result=await cloud.storage.from('product-images').upload(prepared.key,prepared.file)
      if(result.error && result.error.status!==409 && String(result.error.statusCode)!=='409') throw result.error
    } else await saveImage(prepared.key,prepared.file)
    return prepared
  }

  async function create(name:string,image:string|null,hash:string|null,details:Patch={}) {
    if(shared) {
      await mutate({action:'create',name,image,hash,details})
    } else if(cloud) {
      checked(await cloud.rpc('create_product',{p_name:name,p_image:image,p_hash:hash,p_cost:details.cost??null,p_price:details.price??null,p_notes:details.notes??''}))
      await refresh()
    } else {
      const id=crypto.randomUUID()
      const code='SP-'+id.replaceAll('-','').slice(0,12).toUpperCase()
      const row={id,code,name:name.trim()||code,image,source_hash:hash,cost:details.cost??null,price:details.price??null,notes:details.notes??'',revision:1}
      setCatalog(await changeLocal(seed,draft=>{
        if(hash&&draft.products.some(p=>p.source_hash===hash)) throw Error('重复图片')
        draft.products.unshift(row)
        audit(draft,null,row,'新增商品')
      }))
    }
  }

  async function edit(p:Product,patch:Patch,option?:{suggestion:Suggestion}|{history:History}) {
    const suggestion=option&&'suggestion' in option?option.suggestion:null
    const history=option&&'history' in option?option.history:null
    if(shared) {
      await mutate({action:'edit',id:p.id,revision:p.revision,patch,suggestion:suggestion?.id,restore:history?.id})
    } else if(cloud) {
      checked(await cloud.rpc('edit_product',{p_id:p.id,p_revision:p.revision,p_patch:patch,p_suggestion:suggestion?.id,p_restore:history?.id}))
      await refresh()
    } else {
      const values=suggestion?{...(suggestion.name===null?{}:{name:suggestion.name}),...(suggestion.price===null?{}:{price:suggestion.price})}:history?history.after as Product:patch
      setCatalog(await changeLocal(seed,draft=>editLocal(draft,p,values,suggestion?'采纳推荐':history?'恢复历史':'编辑商品')))
    }
  }

  async function suggest(p:Product,name:string,price:number|null) {
    if(!name.trim()&&price===null) throw Error('请填写推荐名称或推荐售价')
    if(shared) {
      await mutate({action:'suggest',id:p.id,name,price})
    } else if(cloud) {
      checked(await cloud.rpc('submit_suggestion',{p_id:p.id,p_name:name,p_price:price}))
      await refresh()
    } else {
      const entry={id:crypto.randomUUID(),product_id:p.id,name:name.trim()||null,price,author:'本机成员',created_at:new Date().toISOString()}
      setCatalog(await changeLocal(seed,draft=>{draft.suggestions.unshift(entry);audit(draft,null,entry,'提交推荐')}))
    }
  }

  return {catalog,cloud,ready,member,email,live,error,imageUrl,upload,create,edit,suggest,refresh,shared,loginShared,logout}
}
