import {BlobAlreadyExistsError,BlobPreconditionFailedError,get,put} from '@vercel/blob'
import type {Catalog,Product} from './model'
import seed from './seed.json'

const statePath='catalog/state-v1.json'
const writeOptions={access:'private',contentType:'application/json',addRandomSuffix:false} as const

export class RequestError extends Error {
  constructor(public status:number,message:string){super(message)}
}

export async function readState() {
  const result=await get(statePath,{access:'private',useCache:false})
  if(!result) return {catalog:{products:structuredClone(seed) as Product[],history:[],suggestions:[]} satisfies Catalog,etag:null}
  if(result.statusCode!==200) throw new Error('无法读取共享目录')
  const catalog=await new Response(result.stream).json() as Catalog
  return {catalog,etag:result.blob.etag}
}

export async function updateState(apply:(draft:Catalog)=>void) {
  for(let attempt=0;attempt<4;attempt++) {
    const {catalog,etag}=await readState()
    apply(catalog)
    try {
      await put(statePath,JSON.stringify(catalog),{
        ...writeOptions,allowOverwrite:etag!==null,...(etag?{ifMatch:etag}:{}),
      })
      return catalog
    } catch(error) {
      if(!(error instanceof BlobAlreadyExistsError||error instanceof BlobPreconditionFailedError)) throw error
    }
  }
  throw new RequestError(409,'其他成员正在保存，请稍后重试')
}
