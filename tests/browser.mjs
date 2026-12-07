import assert from 'node:assert/strict'
import {readFile,mkdir} from 'node:fs/promises'
import {chromium,webkit} from 'playwright'
import JSZip from 'jszip'

const browser=process.env.TEST_ENGINE==='webkit'?await webkit.launch():await chromium.launch({executablePath:process.env.CHROMIUM_PATH,args:['--no-sandbox']})
const base=process.env.TEST_URL??'http://127.0.0.1:3000'
const evidence=process.env.TEST_EVIDENCE??'/tmp/catalog-evidence'
await mkdir(evidence,{recursive:true})
const seed=JSON.parse(await readFile('lib/seed.json','utf8'))
assert.equal(seed.length,40)
const problems=[]
const testPage=async context=>{
  const page=await context.newPage()
  page.on('pageerror',error=>problems.push(error.message))
  page.on('response',response=>{if(response.status()>=400)problems.push(response.status()+' '+response.url())})
  await page.goto(base)
  await page.getByRole('heading',{name:'商品目录'}).waitFor()
  return page
}
const find=page=>page.getByRole('textbox',{name:'搜索商品'})
const edit=page=>page.getByRole('button',{name:'编辑商品 '+seed[0].name,exact:true})
const layout=async(page,name)=>{
  await page.locator('.photo img').first().waitFor()
  await page.evaluate(async()=>{await Promise.all([...document.querySelectorAll('.photo img')].map(img=>{img.loading='eager';return img.decode()}))})
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true)
  await page.screenshot({path:evidence+'/'+name+'.png',fullPage:true})
}
try {
  for(const [name,width,height] of [['desktop',1440,900],['tablet',768,1024],['mobile',390,844],['narrow',320,740]]) {
    const context=await browser.newContext({viewport:{width,height},reducedMotion:'reduce'})
    const page=await testPage(context)
    await layout(page,name)
    await page.getByRole('button',{name:'商品价目表',exact:true}).click()
    await page.locator('table').waitFor()
    await layout(page,name+'-prices')
    await find(page).fill(seed[0].code)
    await page.getByRole('button',{name:'采购价 待定',exact:true}).click()
    await page.getByRole('spinbutton',{name:'采购价'}).fill('8.50')
    await page.getByRole('button',{name:'保存价格'}).click()
    await page.getByRole('button',{name:/采购价 CNY.*8\.50/}).waitFor()
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true)

    await context.close()
  }
  const context=await browser.newContext({acceptDownloads:true})
  const a=await testPage(context),b=await testPage(context)
  await find(a).fill(seed[0].code)
  await find(b).fill(seed[0].code)
  await edit(a).click()
  await edit(b).click()
  await a.locator('input[name=price]').fill('19.80')
  await a.getByRole('button',{name:'保存商品'}).click()
  await a.getByText('商品资料已保存').waitFor()
  await b.getByText('其他成员已更新此商品。',{exact:false}).waitFor()
  assert.equal(await b.getByRole('button',{name:'保存商品'}).isDisabled(),true)
  await a.reload()
  await find(a).fill(seed[0].code)
  await a.getByText('AUD 19.80',{exact:true}).waitFor()
  await edit(a).click()
  await a.getByRole('button',{name:'定价与名称推荐'}).click()
  await a.locator('input[name=name]').fill('样品名称验证')
  await a.locator('input[name=price]').fill('23.65')
  await a.getByRole('button',{name:'提交推荐'}).click()
  await a.getByText('已提交推荐').waitFor()
  await a.getByRole('button',{name:'采纳推荐'}).click()
  await a.getByText('已采纳推荐').waitFor()
  await a.getByRole('heading',{name:'样品名称验证'}).waitFor()
  await a.getByRole('button',{name:'修改记录',exact:true}).click()
  await a.getByRole('button',{name:'恢复修改前',exact:true}).first().click()
  await a.getByRole('button',{name:'确认恢复'}).click()
  await a.getByText('已恢复历史版本').waitFor()
  await a.getByRole('button',{name:'商品价目表',exact:true}).click()
  await find(a).fill(seed[0].code)
  for(const kind of ['xlsx','png']) {
    await a.getByRole('button',{name:'导出价目表'}).click()
    const pending=a.waitForEvent('download')
    await a.getByRole('button',{name:kind==='xlsx'?'Excel (.xlsx)':'图片 (.png)',exact:true}).click()
    const download=await pending
    assert(download.suggestedFilename().endsWith('.'+kind))
    const data=await readFile(await download.path())
    if(kind==='xlsx') {
      const zip=await JSZip.loadAsync(data)
      assert(zip.file('xl/media/image1.png'))
      const strings=await zip.file('xl/sharedStrings.xml').async('string')
      assert(strings.includes(seed[0].code))
      assert(strings.includes(seed[0].name))
      const sheet=await zip.file('xl/worksheets/sheet1.xml').async('string')
      assert(sheet.includes('19.8'))
      assert(sheet.includes('23.65'))
    } else assert.equal(data.subarray(1,4).toString(),'PNG')
    await a.getByText('已生成价目表').waitFor()
  }
  await a.getByRole('button',{name:'商品管理',exact:true}).click()
  if(process.env.TEST_SOURCE) {
    await a.locator('input[type=file][multiple]').setInputFiles(process.env.TEST_SOURCE)
    await a.getByText('重复图片',{exact:false}).waitFor()
  }
  const samplePath='private/products/'+seed[0].image
  await a.locator('input[type=file][multiple]').setInputFiles(samplePath)
  await a.getByText('已导入 1 张商品图片').waitFor()
  await a.locator('input[type=file][multiple]').setInputFiles(samplePath)
  await a.getByText('重复图片',{exact:false}).waitFor()
  await a.getByRole('button',{name:'新增商品'}).click()
  await a.getByRole('button',{name:'复用图片'}).click()
  await a.locator('.photo-library button').first().click()
  await a.locator('input[name=name]').fill('图片复用验证')
  await a.getByRole('button',{name:'保存商品'}).click()
  await a.getByRole('heading',{name:'图片复用验证'}).waitFor()
  const manifest=await a.request.get(base+'/manifest.webmanifest')
  assert.equal((await manifest.json()).display,'standalone')
  await a.evaluate(async()=>{await navigator.serviceWorker.ready})
  assert.deepEqual(problems,[])
  console.log('通过：四档视口、商品导入与重复检测、复用、双页面同步、并发保护、持久化、推荐与恢复、含图 Excel/PNG、PWA manifest')
} finally {await browser.close()}
