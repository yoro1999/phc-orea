import { type Catalog, type Product } from './model'

const storageKey='catalog-v1'
export {storageKey}
const initial = (products:Product[]):Catalog => ({products,suggestions:[],history:[]})
export function readLocal(products:Product[]):Catalog {
  const saved=localStorage.getItem(storageKey)
  if(!saved) return initial(products)
  const catalog:Catalog=JSON.parse(saved)
  const ids=new Set(catalog.products.map(p=>p.id))
  const hashes=new Set(catalog.products.map(p=>p.source_hash))
  catalog.products.push(...products.filter(p=>!ids.has(p.id)&&!hashes.has(p.source_hash)))
  return catalog
}
export async function changeLocal(seed:Product[], apply:(draft:Catalog)=>void) {
  const write = () => {
    const draft=readLocal(seed)
    apply(draft)
    localStorage.setItem(storageKey,JSON.stringify(draft))
    return draft
  }
  return navigator.locks ? navigator.locks.request(storageKey,write) : write()
}
function imageStore<T>(mode:IDBTransactionMode, run:(store:IDBObjectStore)=>IDBRequest<T>):Promise<T> {
  return new Promise((resolve,reject)=>{
    const open=indexedDB.open('catalog-images',1)
    open.onupgradeneeded=()=>open.result.createObjectStore('images')
    open.onerror=()=>reject(open.error)
    open.onsuccess=()=>{
      const db=open.result
      const transaction=db.transaction('images',mode)
      const request=run(transaction.objectStore('images'))
      transaction.oncomplete=()=>{ db.close();resolve(request.result) }
      transaction.onabort=()=>{ db.close();reject(transaction.error??Error('无法保存图片')) }
    }
  })
}
type StoredImage = {bytes:ArrayBuffer;type:string}
export async function saveImage(key:string,file:Blob) {
  const bytes=await file.arrayBuffer()
  return imageStore('readwrite',store=>store.put({bytes,type:file.type},key))
}
export async function readImage(key:string) {
  const image=await imageStore<StoredImage|Blob|undefined>('readonly',store=>store.get(key))
  return !image||image instanceof Blob?image:new Blob([image.bytes],{type:image.type})
}
