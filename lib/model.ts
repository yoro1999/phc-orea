export type Product = {
  id: string
  code: string
  name: string
  cost: number | null
  price: number | null
  notes: string
  image: string | null
  source_hash: string | null
  revision: number
}
export type Patch = Partial<Pick<Product,'name'|'cost'|'price'|'notes'|'image'>>
export type Suggestion = {id:string;product_id:string;name:string|null;price:number|null;author:string;created_at:string}
export type History = {id:number;product_id:string;actor:string;at:string;action:string;before:Product|null;after:Product|Suggestion}
export type Catalog = {products:Product[];suggestions:Suggestion[];history:History[]}
export const empty:Catalog = {products:[],suggestions:[],history:[]}
export const fields = {name:'商品名称',cost:'采购价',price:'正式售价',notes:'备注',image:'商品图片'} as const
export const money = (n:number|null, currency:'CNY'|'AUD') => n == null ? '待定' : new Intl.NumberFormat('zh-CN',{style:'currency',currency,currencyDisplay:'code'}).format(n)
