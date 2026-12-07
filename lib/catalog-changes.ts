import type {Catalog,Patch,Product,Suggestion} from './model'

export function audit(draft:Catalog,before:Product|null,after:Product|Suggestion,action:string,actor='本机成员') {
  draft.history.unshift({id:(draft.history[0]?.id??0)+1,product_id:'product_id' in after ? after.product_id : after.id,actor,at:new Date().toISOString(),action,before,after})
}
export function editLocal(draft:Catalog, product:Product, patch:Patch, action:string,actor='本机成员') {
  const ix=draft.products.findIndex(row=>row.id===product.id)
  const current=draft.products[ix]
  if(!current||current.revision!==product.revision) throw Error('商品已被更新，请重新打开编辑')
  const updated={...current,name:patch.name??current.name,revision:current.revision+1}
  if('cost' in patch) updated.cost=patch.cost??null
  if('price' in patch) updated.price=patch.price??null
  if('image' in patch) updated.image=patch.image??null
  if('notes' in patch) updated.notes=patch.notes??''
  draft.products[ix]=updated
  audit(draft,current,updated,action,actor)
}
