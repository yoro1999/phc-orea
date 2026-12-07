import type { MetadataRoute } from 'next'
export default function manifest():MetadataRoute.Manifest {
  return {name:'样品簿 · 商品协作空间',short_name:'样品簿',id:'/',start_url:'/',scope:'/',display:'standalone',lang:'zh-CN',background_color:'#f7f8fa',theme_color:'#f7f8fa',icons:[{src:'/icon-192.png',sizes:'192x192',type:'image/png'},{src:'/icon-512.png',sizes:'512x512',type:'image/png',purpose:'any'},{src:'/maskable.png',sizes:'512x512',type:'image/png',purpose:'maskable'}]}
}
