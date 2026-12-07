import type { Metadata, Viewport } from 'next'
import './globals.css'

export const metadata:Metadata={title:'样品簿 · 商品协作空间',description:'合作伙伴的商品管理和协作价目表',appleWebApp:{capable:true,title:'样品簿'},icons:{icon:'/icon-192.png',apple:'/icon-192.png'}}
export const viewport:Viewport={themeColor:'#f7f8fa',viewportFit:'cover'}
export default function Layout({children}:{children:React.ReactNode}) {
  return <html lang="zh-CN"><body>{children}</body></html>
}
