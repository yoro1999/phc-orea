const types:Record<string,string>={'image/jpeg':'jpg','image/png':'png','image/gif':'gif','image/webp':'webp','image/avif':'avif'}

export async function preparePhoto(file:File) {
  if(file.size>20*1024*1024) throw Error(file.name+' 超过 20 MB')
  const data=await file.arrayBuffer()
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),b=>b.toString(16).padStart(2,'0')).join('')
  const ext=types[file.type]
  const input=ext?new Blob([data],{type:file.type}):await convert(file)
  return {file:input,hash,key:hash+'.'+(ext??'png')}
}
async function convert(file:File):Promise<Blob> {
  const url=URL.createObjectURL(file)
  try {
    const img=new Image()
    img.src=url
    await img.decode()
    const scale=Math.min(1,1600/Math.max(img.naturalWidth,img.naturalHeight))
    const canvas=document.createElement('canvas')
    canvas.width=Math.round(img.naturalWidth*scale)
    canvas.height=Math.round(img.naturalHeight*scale)
    canvas.getContext('2d')!.drawImage(img,0,0,canvas.width,canvas.height)
    return await new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(Error('无法转换图片')),'image/png'))
  } catch {
    throw Error('当前浏览器无法读取 '+file.name+'，请使用 JPG、PNG 或 WebP')
  } finally { URL.revokeObjectURL(url) }
}

export async function visionPhoto(blob:Blob,maxSize=640) {
  const bitmap=await createImageBitmap(blob)
  const ratio=Math.min(1,maxSize/Math.max(bitmap.width,bitmap.height))
  const canvas=document.createElement('canvas')
  canvas.width=Math.max(1,Math.round(bitmap.width*ratio))
  canvas.height=Math.max(1,Math.round(bitmap.height*ratio))
  canvas.getContext('2d')!.drawImage(bitmap,0,0,canvas.width,canvas.height)
  bitmap.close()
  return new Promise<Blob>((resolve,reject)=>canvas.toBlob(image=>image?resolve(image):reject(Error('无法读取照片')),'image/jpeg',0.84))
}
