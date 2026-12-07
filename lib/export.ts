import { money, type Product, type Suggestion } from './model'

function save(blob:Blob,name:string) {
  const href=URL.createObjectURL(blob)
  const link=document.createElement('a')
  link.href=href
  link.download=name
  link.click()
  setTimeout(()=>URL.revokeObjectURL(href),30000)
}
const png=(canvas:HTMLCanvasElement):Promise<Blob>=>new Promise((resolve,reject)=>canvas.toBlob(value=>value?resolve(value):reject(Error('图片导出失败')),'image/png'))
async function thumbnail(src:string) {
  const response=await fetch(src)
  if(!response.ok) throw Error('部分商品图片读取失败，请刷新后再试')
  const bitmap=await createImageBitmap(await response.blob())
  const canvas=document.createElement('canvas')
  canvas.width=canvas.height=84
  const scale=Math.min(84/bitmap.width,84/bitmap.height)
  const w=bitmap.width*scale,h=bitmap.height*scale
  canvas.getContext('2d')!.drawImage(bitmap,(84-w)/2,(84-h)/2,w,h)
  bitmap.close()
  return canvas
}
export async function exportCatalog(kind:'xlsx'|'png', rows:Product[], suggestions:Suggestion[], src:(key:string)=>Promise<string>) {
  const headers=['商品图片','商品编号','商品名称','采购价 (CNY)','正式售价 (AUD)','推荐售价 (AUD)']
  const latest=(id:string)=>suggestions.find(s=>s.product_id===id&&s.price!==null)?.price??null
  const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai'}).format(new Date())
  const name='商品价目表-'+today
  if(kind==='xlsx') {
    const {Workbook}=await import('exceljs')
    const book=new Workbook()
    const sheet=book.addWorksheet('商品价目表',{views:[{state:'frozen',ySplit:1}]})
    sheet.columns=headers.map((header,i)=>({header,width:[15,26,32,18,18,18][i]}))
    sheet.getRow(1).height=28
    sheet.getRow(1).font={bold:true,color:{argb:'FFFFFFFF'}}
    sheet.getRow(1).fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF252933'}}
    sheet.autoFilter='A1:F1'
    for(const product of rows) {
      const row=sheet.addRow(['',product.code,product.name,product.cost??'待定',product.price??'待定',latest(product.id)??'待定'])
      row.height=68
      row.alignment={vertical:'middle',wrapText:true}
      for(const col of [4,5,6]) row.getCell(col).numFmt='0.00'
      if(product.image) {
        const canvas=await thumbnail(await src(product.image))
        const id=book.addImage({base64:canvas.toDataURL(),extension:'png'})
        sheet.addImage(id,{tl:{col:0.06,row:row.number-1+0.035},ext:{width:84,height:84},editAs:'oneCell'})
      }
    }
    const data=await book.xlsx.writeBuffer()
    save(new Blob([new Uint8Array(data)],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}),name+'.xlsx')
    return
  }
  const files=[]
  for(let start=0;start<rows.length;start+=60) {
    const page=rows.slice(start,start+60)
    const canvas=document.createElement('canvas')
    canvas.width=1360
    canvas.height=130+page.length*96
    const ctx=canvas.getContext('2d')!
    const x=[26,132,440,820,997,1174]
    ctx.fillStyle='#fff'
    ctx.fillRect(0,0,canvas.width,canvas.height)
    ctx.fillStyle='#252933'
    ctx.font='bold 30px sans-serif'
    ctx.fillText('商品价目表',26,50)
    ctx.font='17px sans-serif'
    ctx.fillText(today+'  ·  '+rows.length+' 件商品',26,78)
    ctx.fillStyle='#edf0f4'
    ctx.fillRect(0,92,canvas.width,38)
    ctx.fillStyle='#252933'
    ctx.font='bold 17px sans-serif'
    headers.forEach((label,i)=>ctx.fillText(label,x[i],117))
    for(const [index,p] of page.entries()) {
      const y=130+index*96
      if(index%2) {
        ctx.fillStyle='#f8f9fb'
        ctx.fillRect(0,y,canvas.width,96)
      }
      if(p.image) ctx.drawImage(await thumbnail(await src(p.image)),x[0],y+6)
      ctx.fillStyle='#252933'
      ctx.font='20px sans-serif'
      const values=[p.code,p.name,money(p.cost,'CNY'),money(p.price,'AUD'),money(latest(p.id),'AUD')]
      values.forEach((value,i)=>{
        const width=(x[i+2]??1340)-x[i+1]-12
        let label=value
        while(ctx.measureText(label).width>width && label.length>1) label=label.endsWith('…')?label.slice(0,-2)+'…':label.slice(0,-1)+'…'
        ctx.fillText(label,x[i+1],y+56)
      })
    }
    files.push(await png(canvas))
  }
  if(files.length===1) save(files[0],name+'.png')
  else {
    const {default:Zip}=await import('jszip')
    const zip=new Zip()
    files.forEach((file,index)=>zip.file(name+'-'+(index+1)+'.png',file))
    save(await zip.generateAsync({type:'blob'}),name+'.zip')
  }
}
