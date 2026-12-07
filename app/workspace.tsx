'use client'

import {useEffect,useMemo,useRef,useState,type FormEvent} from 'react'
import {
  ArrowDownUp,ArrowRight,Camera,Check,ChevronDown,ChevronLeft,ChevronRight,Clock3,Download,
  FileSpreadsheet,Grid2X2,Image as ImageIcon,Images,LayoutGrid,List,LogOut,Package,Plus,
  Search,Sparkles,Table2,Tag,Upload,UserRoundPlus,Users,X,Pencil,RotateCcw,
} from 'lucide-react'
import {fields,money,type History,type Patch,type Product,type Suggestion} from '../lib/model'
import {message,useCatalog,type Config} from '../lib/use-catalog'

type Page='products'|'prices'|'history'
type Editor={kind:'new'}|{kind:'edit';product:Product}
type Source=(key:string)=>Promise<string>
const pages=[{id:'products',label:'商品管理',icon:LayoutGrid},{id:'prices',label:'商品价目表',icon:Table2},{id:'history',label:'修改记录',icon:Clock3}] as const
const stamp=(date:string)=>new Intl.DateTimeFormat('zh-CN',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Shanghai'}).format(new Date(date))
const PAGE_SIZE=16
const amount=(value:FormDataEntryValue|null)=>value==null||value===''?null:Number(value)

function Photo({image,src,name='',className=''}:{image:string|null;src:Source;name?:string;className?:string}) {
  const [resolved,setResolved]=useState<{image:string;url:string}|null>(null)
  const [expired,setExpired]=useState(false)
  useEffect(()=>{
    if(!image) return
    let alive=true
    const update=()=>void src(image).then(url=>{if(alive){setResolved({image,url});setExpired(false)}}).catch(()=>{})
    update()
    const timer=setInterval(update,45*60*1000)
    return ()=>{alive=false;clearInterval(timer)}
  },[image,src])
  const url=resolved?.image===image&&!expired?resolved?.url:null
  return <div className={'photo '+className}>{url?<img src={url} alt={name} loading="lazy" onError={()=>setExpired(true)}/>:<ImageIcon size={22} aria-label="暂无图片"/>}</div>
}

function Login({api}:{api:ReturnType<typeof useCatalog>}) {
  const [address,setAddress]=useState('')
  const [sent,setSent]=useState(false)
  const [info,setInfo]=useState('')
  const [waiting,setWaiting]=useState(false)
  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setWaiting(true)
    const data=new FormData(event.currentTarget)
    try {
      if(api.shared) {
        await api.loginShared(address.trim(),String(data.get('password')))
        return
      }
      const result=sent?await api.cloud!.auth.verifyOtp({email:address.trim(),token:String(data.get('token')).trim(),type:'email'}):
        await api.cloud!.auth.signInWithOtp({email:address.trim(),options:{emailRedirectTo:window.location.origin}})
      if(result.error) throw result.error
      setSent(true)
      setInfo(sent?'已验证邮箱':'请查看邮箱。你可以点击登录链接，也可以输入邮件中的验证码。')
    } catch(error) {setInfo(message(error))}
    finally {setWaiting(false)}
  }
  return <div className="login-shell"><section className="panel login">
    <div className="brand"><span className="logo"><Grid2X2 size={21}/></span><div><strong>样品簿</strong><small>商品协作空间</small></div></div>
    <h1>登录工作空间</h1>
    {!api.ready?<p>正在验证登录状态…</p>:api.email?<><p>邮箱 {api.email} 尚未获得访问权限。请联系工作空间成员添加邀请。</p><button className="button" onClick={()=>void api.cloud?.auth.signOut()}>切换邮箱</button></>:
      <form onSubmit={submit}><label>受邀邮箱<input required type="email" value={address} onChange={e=>{setAddress(e.target.value);setSent(false)}} autoComplete="email"/></label>
      {api.shared&&<label>访问密码<input name="password" type="password" required autoComplete="current-password"/></label>}
      {sent&&<label>邮箱验证码<input name="token" required inputMode="numeric" autoComplete="one-time-code"/></label>}
      <button type="submit" className="button primary" disabled={waiting}>{api.shared?'登录':sent?'验证并登录':'发送登录邮件'} <ArrowRight size={16}/></button></form>}
    {(info||api.error)&&<p role="status">{info||api.error}</p>}
  </section></div>
}

export default function Workspace({config,seed,vision,shared}:{config:Config;seed:Product[];vision:boolean;shared:boolean}) {
  const api=useCatalog(config,seed,shared)
  const {products,suggestions,history}=api.catalog
  const [page,setPage]=useState<Page>('products')
  const [view,setView]=useState<'grid'|'list'>('grid')
  const [search,setSearch]=useState('')
  const [sort,setSort]=useState('default')
  const [index,setIndex]=useState(0)
  const [editor,setEditor]=useState<Editor|null>(null)
  const [inviting,setInviting]=useState(false)
  const [exports,setExports]=useState(false)
  const [busy,setBusy]=useState(false)
  const [status,setStatus]=useState<{text:string;error:boolean}|null>(null)
  const [priceCell,setPriceCell]=useState<{product:Product;field:'cost'|'price'}|null>(null)
  const [restore,setRestore]=useState<{id:number;revision:number}|null>(null)
  const bulk=useRef<HTMLInputElement>(null)
  const top=useRef<HTMLElement>(null)
  const save=useRef(false)

  useEffect(()=>{
    if('serviceWorker' in navigator&&process.env.NODE_ENV==='production') void navigator.serviceWorker.register('/sw.js').catch(()=>{})
  },[])
  useEffect(()=>{
    const sync=()=>{
      const hash=window.location.hash.slice(1)
      if(pages.some(item=>item.id===hash)) setPage(hash as Page)
      else setPage('products')
      setIndex(0);setEditor(null);setExports(false)
    }
    sync()
    window.addEventListener('hashchange',sync)
    return ()=>window.removeEventListener('hashchange',sync)
  },[])
  useEffect(()=>{
    if(editor||inviting) top.current?.scrollIntoView({block:'nearest'})
  },[editor,inviting])

  const filtered=useMemo(()=>{
    const q=search.trim().toLocaleLowerCase()
    const rows=products.filter(p=>[p.code,p.name,p.notes,...suggestions.filter(s=>s.product_id===p.id).map(s=>s.name??'')].some(value=>value.toLocaleLowerCase().includes(q)))
    if(sort==='name') rows.sort((a,b)=>a.name.localeCompare(b.name,'zh-CN'))
    if(sort==='low') rows.sort((a,b)=>(a.price??Infinity)-(b.price??Infinity))
    if(sort==='high') rows.sort((a,b)=>(b.price??-Infinity)-(a.price??-Infinity))
    if(sort==='code') rows.sort((a,b)=>a.code.localeCompare(b.code))
    return rows
  },[products,search,sort,suggestions])
  const activePage=pages.find(item=>item.id===page)!
  const priced=products.filter(p=>p.price!==null).length
  const maxPage=Math.max(0,Math.ceil(filtered.length/PAGE_SIZE)-1)
  const current=Math.min(index,maxPage)
  const visible=filtered.slice(current*PAGE_SIZE,(current+1)*PAGE_SIZE)

  async function run(task:()=>Promise<string|void>) {
    if(save.current) return
    save.current=true
    setBusy(true);setStatus(null)
    try {const result=await task();if(result)setStatus({text:result,error:false})}
    catch(error) {setStatus({text:message(error),error:true})}
    finally {save.current=false;setBusy(false)}
  }
  function navigate(id:Page) {
    window.location.hash=id
    setPage(id);setIndex(0);setEditor(null);setSearch('');setExports(false);setRestore(null);setPriceCell(null)
    window.scrollTo({top:0})
  }
  function edit(p:Product) {setEditor({kind:'edit',product:p});setInviting(false)}
  async function uploadBatch(files:File[]) {
    await run(async()=>{
      let count=0
      const problems:string[]=[]
      for(const file of files) {
        try {
          const photo=await api.upload(file,true)
          await api.create('',photo.key,photo.hash)
          count++
        } catch(error) {problems.push(file.name+'：'+message(error))}
      }
      if(problems.length) throw Error('已导入 '+count+' 张。'+problems.join('；'))
      return '已导入 '+count+' 张商品图片'
    })
  }
  function download(kind:'xlsx'|'png') {
    setExports(false)
    void run(async()=>{
      const {exportCatalog}=await import('../lib/export')
      await exportCatalog(kind,filtered,suggestions,api.imageUrl)
      return '已生成价目表'
    })
  }
  if((api.cloud||shared)&&(!api.member||!api.ready)) return <Login api={api}/>

  return <div className="workspace">
    <aside className="sidebar">
      <div className="brand"><span className="logo"><Grid2X2 size={21}/></span><div><strong>样品簿</strong><small>商品协作空间</small></div></div>
      <div className="nav-group">
        <div className="nav-title">工作台</div>
        <nav aria-label="工作台">{pages.map(({id,label,icon:Icon})=><button key={id} className={'nav-button '+(page===id?'active':'')} aria-current={page===id?'page':undefined} onClick={()=>navigate(id)}><Icon size={19}/><span>{label}</span></button>)}</nav>
      </div>
      <div className="sidebar-bottom"><div className="connection"><span className={'dot '+((api.cloud||shared)&&!api.live?'offline':'')}/>{shared?(api.live?'共享同步':'正在连接'):api.cloud?(api.live?'实时同步':'正在连接'):'本地工作区'}</div>
        <div className="profile"><div className="avatar"><Users size={18}/></div><div><strong>{api.email??'商品团队'}</strong><small>{api.cloud||shared?'协作成员':'本机使用'}</small></div>{(api.cloud||shared)&&<button title="退出登录" aria-label="退出登录" className="icon-button" onClick={()=>void run(api.logout)}><LogOut size={16}/></button>}</div>
      </div>
    </aside>
    <div className="app-body">
      <header className="topbar"><div className="breadcrumb"><span>工作空间</span><ChevronRight size={15}/><strong>{activePage.label}</strong></div>
        {api.cloud?<button className="button compact" onClick={()=>{setInviting(!inviting);setEditor(null)}}><UserRoundPlus size={16}/>邀请成员</button>:<div className="top-actions"><span className="mode"><span className="dot"/>{shared?api.live?'共享同步':'正在连接':'本地目录'}</span>{shared&&<button className="button compact" onClick={()=>void run(api.logout)}>退出登录</button>}</div>}
      </header>
      <main className="content" ref={top}>
        <div className="page-heading"><div><h1>{activePage.label}</h1><p>{page==='products'?'浏览、整理和维护团队共享的商品资料。':page==='prices'?'查看采购价、正式售价和团队的定价建议。':'查看团队的商品改动，并恢复历史版本。'}</p></div>
          <div className="heading-actions">
          {page==='products'&&<><input ref={bulk} type="file" accept="image/*,.heic,.heif" hidden multiple onChange={e=>{const items=Array.from(e.target.files??[]);e.target.value='';if(items.length)void uploadBatch(items)}}/>
            <button className="button" disabled={busy} onClick={()=>bulk.current?.click()}><Upload size={17}/>批量导入</button>
            <button className="button primary" disabled={busy} onClick={()=>{setEditor({kind:'new'});setInviting(false)}}><Plus size={19}/>新增商品</button></>}
          {page==='prices'&&<div className="dropdown"><button className="button primary" disabled={busy||!filtered.length} aria-expanded={exports} onClick={()=>setExports(!exports)}><Download size={18}/>导出价目表<ChevronDown size={15}/></button>
            {exports&&<div className="menu"><button onClick={()=>download('xlsx')}><FileSpreadsheet size={17}/>Excel (.xlsx)</button><button onClick={()=>download('png')}><ImageIcon size={17}/>图片 (.png)</button></div>}</div>}
          </div>
        </div>
        {page==='products'&&<div className="metrics">
          <Metric icon={Package} label="全部商品" value={products.length} tone="gray"/>
          <Metric icon={Tag} label="已定售价" value={priced} tone="mint"/>
          <Metric icon={Clock3} label="售价待定" value={products.length-priced} tone="sand"/>
        </div>}
        {(status||api.error)&&<div className={'notice '+(status?.error||api.error?'danger':'')} role="status"><span>{status?.text||api.error}</span>{status&&<button onClick={()=>setStatus(null)} aria-label="关闭提示"><X size={16}/></button>}</div>}
        {inviting&&<section className="panel form-panel"><div className="section-title"><h2>邀请成员</h2><button className="icon-button" aria-label="关闭邀请" onClick={()=>setInviting(false)}><X size={19}/></button></div>
          <form onSubmit={e=>{e.preventDefault();const form=new FormData(e.currentTarget);void run(async()=>{const {error}=await api.cloud!.rpc('invite_member',{address:form.get('email')});if(error)throw error;return '已允许 '+form.get('email')+' 加入。请将当前页面链接发给对方。'})}} className="inline-form">
            <label>合作伙伴邮箱<input type="email" name="email" required placeholder="partner@example.com"/></label><button disabled={busy} className="button primary">添加邀请</button>
            <button type="button" className="button" onClick={()=>void run(async()=>{await navigator.clipboard.writeText(window.location.origin);return '已复制登录链接'})}>复制登录链接</button>
          </form></section>}
        {editor&&<ProductEditor key={editor.kind==='edit'?editor.product.id+':'+editor.product.revision:'new'} {...{editor,api,busy,run,vision}} close={()=>setEditor(null)}/>}
        {page!=='history'?<>
          <section className="listing-head">
            <div className="listing-title"><h2>{page==='products'?'商品目录':'统一价目'}</h2><span>{filtered.length} 件</span></div>
            <div className="toolbar">
              <label className="search"><Search size={18}/><input aria-label="搜索商品" placeholder="搜索名称 / 编号" value={search} onChange={e=>{setSearch(e.target.value);setIndex(0)}}/>{search&&<button aria-label="清除搜索" onClick={()=>{setSearch('');setIndex(0)}}><X size={15}/></button>}</label>
              <label className="sort"><ArrowDownUp size={15}/><select aria-label="排序" value={sort} onChange={e=>{setSort(e.target.value);setIndex(0)}}><option value="default">默认排序</option><option value="code">商品编号</option><option value="name">商品名称</option><option value="low">售价从低到高</option><option value="high">售价从高到低</option></select></label>
              {page==='products'&&<div className="switch" aria-label="展示模式"><button aria-label="商品卡片" aria-pressed={view==='grid'} onClick={()=>setView('grid')}><LayoutGrid size={17}/></button><button aria-label="商品列表" aria-pressed={view==='list'} onClick={()=>setView('list')}><List size={19}/></button></div>}
            </div>
          </section>
          {!visible.length?<div className="panel blank"><Package size={27}/><strong>{search?'未找到匹配商品':'还没有商品'}</strong><span>{search?'试试其他名称或商品编号。':'通过新增商品或批量导入开始整理目录。'}</span></div>:
          page==='products'&&view==='grid'?<div className="cards">{visible.map(p=><article className="product-card" key={p.id}>
            <button className="photo-button" onClick={()=>edit(p)} aria-label={'编辑 '+p.name}><Photo image={p.image} src={api.imageUrl} name={p.name}/></button>
            <div className="card-body"><div className="product-code">{p.code}</div><div className="card-name"><h3 title={p.name}>{p.name}</h3><button className="icon-button" aria-label={'编辑商品 '+p.name} title="编辑商品" onClick={()=>edit(p)}><Pencil size={15}/></button></div>
            <div className="card-price"><span>正式售价 <small>AUD</small></span><strong className={p.price===null?'pending':''}>{p.price===null?'待定':money(p.price,'AUD')}</strong></div></div>
          </article>)}</div>:<PriceTable rows={visible} suggestions={suggestions} src={api.imageUrl} onEdit={edit} cell={priceCell} setCell={setPriceCell} busy={busy} onPrice={(product,patch)=>void run(async()=>{await api.edit(product,patch);setPriceCell(null);return '价格已保存'})}/>}
          {maxPage>0&&<div className="pagination"><span>第 {current*PAGE_SIZE+1}–{Math.min(filtered.length,(current+1)*PAGE_SIZE)} 件，共 {filtered.length} 件</span><div><button className="button icon-button" aria-label="上一页" disabled={!current} onClick={()=>setIndex(current-1)}><ChevronLeft size={18}/></button><span>{current+1} / {maxPage+1}</span><button className="button icon-button" aria-label="下一页" disabled={current===maxPage} onClick={()=>setIndex(current+1)}><ChevronRight size={18}/></button></div></div>}
        </>:<HistoryList history={history} products={products} restore={restore} setRestore={setRestore} busy={busy} onRestore={(p,h,revision)=>void run(async()=>{await api.edit({...p,revision},{},{history:h});setRestore(null);return '已恢复历史版本'})}/>}
      </main>
    </div>
  </div>
}

function Metric({icon:Icon,label,value,tone}:{icon:typeof Package;label:string;value:number;tone:string}) {
  return <div className="metric panel"><span className={'metric-icon '+tone}><Icon size={20}/></span><div><span>{label}</span><strong>{value}</strong></div></div>
}

function PriceTable({rows,suggestions,src,onEdit,cell,setCell,busy,onPrice}:{
  rows:Product[];suggestions:Suggestion[];src:Source;onEdit:(p:Product)=>void
  cell:{product:Product;field:'cost'|'price'}|null;setCell:(cell:{product:Product;field:'cost'|'price'}|null)=>void
  busy:boolean;onPrice:(p:Product,patch:Patch)=>void
}) {
  return <div className="price-wrap panel"><table className="price-table"><thead><tr><th>商品</th><th>采购价 <small>CNY</small></th><th>正式售价 <small>AUD</small></th><th>推荐售价 <small>AUD</small></th><th>操作</th></tr></thead>
  <tbody>{rows.map(p=>{const proposal=suggestions.find(s=>s.product_id===p.id&&s.price!==null);return <tr key={p.id}>
    <td><button className="table-product" onClick={()=>onEdit(p)}><Photo image={p.image} src={src} name={p.name}/><span><strong>{p.name}</strong><small>{p.code}</small></span></button></td>
    {([{name:'采购价',key:'cost',value:p.cost,currency:'CNY'},{name:'正式售价',key:'price',value:p.price,currency:'AUD'},{name:'推荐售价',key:null,value:proposal?.price??null,currency:'AUD'}] as const).map(field=>{
      const key=field.key
      const editing=key&&cell?.product.id===p.id&&cell.field===key
      return <td key={field.name} data-label={field.name+' '+field.currency}>
        {editing?<form className="cell-edit" onSubmit={event=>{
          event.preventDefault()
          onPrice(cell.product,{[key]:amount(new FormData(event.currentTarget).get('amount'))})
        }}><input name="amount" type="number" inputMode="decimal" min="0" max="9999999999.99" step="0.01" autoFocus aria-label={field.name} placeholder="待定" defaultValue={cell.product[key]??''}/>
          <div><button className="icon-button" title="保存价格" aria-label="保存价格" disabled={busy}><Check size={17}/></button>
          <button type="button" className="icon-button" title="取消编辑" aria-label="取消编辑" onClick={()=>setCell(null)}><X size={17}/></button></div></form>:
          <button aria-label={field.name+' '+money(field.value,field.currency)} className={field.value===null?'pending cell-price':'cell-price'} onClick={()=>key?setCell({product:p,field:key}):onEdit(p)}>{money(field.value,field.currency)}</button>}
      </td>
    })}
    <td><button className="button compact" onClick={()=>onEdit(p)}><Pencil size={14}/> 编辑</button></td>
  </tr>})}</tbody></table></div>
}

function HistoryList({history,products,restore,setRestore,busy,onRestore}:{history:History[];products:Product[];restore:{id:number;revision:number}|null;setRestore:(value:{id:number;revision:number}|null)=>void;busy:boolean;onRestore:(p:Product,h:History,revision:number)=>void}) {
  const [limit,setLimit]=useState(20)
  if(!history.length) return <div className="panel blank"><Clock3 size={28}/><strong>暂无修改记录</strong><span>编辑商品或提交推荐后，记录会出现在这里。</span></div>
  return <section className="history-list">{history.slice(0,limit).map(h=>{
    const p=products.find(item=>item.id===h.product_id)
    const after=h.after
    const keys=(Object.keys(fields) as (keyof typeof fields)[]).filter(key=>key in after&&(!h.before||h.before[key]!== (after as Product)[key]))
    const describe=(key:keyof typeof fields,value:unknown)=>value===null||value===''||value===undefined?'—':key==='cost'?money(Number(value),'CNY'):key==='price'?money(Number(value),'AUD'):key==='image'?'图片 '+String(value).slice(0,8):String(value)
    const choice=restore&&Math.abs(restore.id)===h.id?restore:null
    return <article className="panel history" key={h.id}><div className="history-head"><span className="metric-icon gray"><Clock3 size={18}/></span><div><h3>{h.action} · {p?.name??h.product_id}</h3><small>{h.actor} · {stamp(h.at)}</small></div></div>
      <dl>{keys.map(key=><div key={key}><dt>{fields[key]}</dt><dd>{h.before&&<><span>{describe(key,h.before[key])}</span><ArrowRight size={14}/></>}{describe(key,(after as Product)[key])}</dd></div>)}</dl>
      {'revision' in after&&p&&<div className="history-actions">{choice?<><span>恢复此次{choice.id<0?'修改前':'修改后'}的商品数据？</span><button disabled={busy} className="button compact primary" onClick={()=>onRestore(p,choice.id<0?{...h,id:-h.id,after:h.before!}:h,choice.revision)}>确认恢复</button><button className="button compact" onClick={()=>setRestore(null)}>取消</button></>:<>{h.before&&<button className="button compact" onClick={()=>setRestore({id:-h.id,revision:p.revision})}><RotateCcw size={14}/>恢复修改前</button>}<button className="button compact" onClick={()=>setRestore({id:h.id,revision:p.revision})}><RotateCcw size={14}/>恢复此版本</button></>}</div>}
    </article>
  })}{limit<history.length&&<button className="button" onClick={()=>setLimit(limit+20)}>加载更多记录</button>}</section>
}

function ProductEditor({editor,api,busy,close,run,vision}:{editor:Editor;api:ReturnType<typeof useCatalog>;busy:boolean;close:()=>void;run:(task:()=>Promise<string|void>)=>Promise<void>;vision:boolean}) {
  const product=editor.kind==='edit'?editor.product:null
  const actual=product&&api.catalog.products.find(p=>p.id===product.id)
  const proposals=api.catalog.suggestions.filter(s=>s.product_id===product?.id)
  const [file,setFile]=useState<File|null>(null)
  const [preview,setPreview]=useState<string|null>(null)
  const [image,setImage]=useState(product?.image??null)
  const [nameValue,setNameValue]=useState(product?.name??'')
  const [library,setLibrary]=useState(false)
  const [tab,setTab]=useState<'main'|'suggestions'>('main')
  const pick=useRef<HTMLInputElement>(null)
  const camera=useRef<HTMLInputElement>(null)
  useEffect(()=>{
    if(!file){setPreview(null);return}
    const url=URL.createObjectURL(file)
    setPreview(url)
    return ()=>URL.revokeObjectURL(url)
  },[file])
  const stale=actual&&actual.revision!==product?.revision
  const photoLibrary=Array.from(new Map(api.catalog.products.filter(p=>p.image).map(p=>[p.image!,p])).values())
  async function recommend() {
    const selectedFile=file
    const selectedImage=image
    if(!selectedFile&&!selectedImage) return
    await run(async()=>{
      const {visionPhoto}=await import('../lib/photos')
      const blob:Blob=selectedFile || await fetch(await api.imageUrl(selectedImage!)).then(response=>{
        if(!response.ok) throw Error('图片读取失败')
        return response.blob()
      })
      const session=await api.cloud?.auth.getSession()
      const token=session?.data.session?.access_token
      const response=await fetch('/api/recommend-name',{
        method:'POST',headers:token?{Authorization:'Bearer '+token}:undefined,body:await visionPhoto(blob),
      })
      if(!response.ok) throw Error('暂时无法生成图片推荐名称')
      const {name}=await response.json()
      if(!name) return '未能识别商品，请手动填写或保留现有名称'
      if(product) {
        await api.suggest(product,name,null)
        setTab('suggestions')
        return '图片推荐名称已提交'
      }
      setNameValue(name)
      return '已填入图片推荐名称，可以继续编辑'
    })
  }
  function commit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form=new FormData(event.currentTarget)
    void run(async()=>{
      const uploaded=file?await api.upload(file,!product):null
      const selected=uploaded?.key??image
      const name=String(form.get('name')).trim()
      const details={cost:amount(form.get('cost')),price:amount(form.get('price')),notes:String(form.get('notes'))}
      if(product) {
        if(!name) throw Error('请填写商品名称')
        await api.edit(product,{name,...details,image:selected})
      } else await api.create(name,selected,uploaded?.hash??null,details)
      close()
      return product?'商品资料已保存':'已新增商品'
    })
  }
  return <section className="panel form-panel"><div className="section-title"><div><h2>{product?'编辑商品':'新增商品'}</h2>{product&&<small>{product.code}</small>}</div><button className="icon-button" aria-label="关闭编辑" onClick={close}><X size={20}/></button></div>
    {stale&&<div className="notice danger" role="status">其他成员已更新此商品。请关闭后重新打开，确认最新版本后再编辑。</div>}
    {product&&<div className="editor-tabs"><button aria-pressed={tab==='main'} onClick={()=>setTab('main')}>正式资料</button><button aria-pressed={tab==='suggestions'} onClick={()=>setTab('suggestions')}>定价与名称推荐 · {proposals.length}</button></div>}
    {tab==='main'?<form onSubmit={commit} className="editor-form">
      <div className="editor-media">{preview?<div className="photo edit-photo"><img src={preview} alt="图片预览"/></div>:<Photo image={image} src={api.imageUrl} className="edit-photo" name={product?.name}/>}
        <div className="media-actions"><input ref={pick} hidden type="file" accept="image/*,.heic,.heif" onChange={e=>{if(e.target.files?.[0])setFile(e.target.files[0]);e.target.value=''}}/><input ref={camera} hidden type="file" accept="image/*" capture="environment" onChange={e=>{if(e.target.files?.[0])setFile(e.target.files[0]);e.target.value=''}}/>
        <button type="button" className="button compact" onClick={()=>pick.current?.click()}><Upload size={15}/>选照片</button><button type="button" className="button compact" onClick={()=>camera.current?.click()}><Camera size={15}/>拍照</button><button type="button" className="button compact" onClick={()=>setLibrary(!library)}><Images size={15}/>复用图片</button>{(image||file)&&<button type="button" className="button compact" onClick={()=>{setImage(null);setFile(null)}}>移除图片</button>}</div>
        {library&&<div className="photo-library" aria-label="已有图片">{photoLibrary.length?photoLibrary.map(p=><button type="button" key={p.id} aria-label={'使用 '+p.name+' 的图片'} onClick={()=>{setImage(p.image);setFile(null);setLibrary(false)}}><Photo image={p.image} src={api.imageUrl} name={p.name}/></button>):<p>暂无可复用图片</p>}</div>}
      </div>
      <div className="editor-fields"><label>商品名称<input name="name" maxLength={120} required={!!product} value={nameValue} onChange={e=>setNameValue(e.target.value)} placeholder="留空时使用商品编号"/></label>
        {vision&&(file||image)&&<button type="button" className="button compact justify-self-start" disabled={busy} onClick={()=>void recommend()}><Sparkles size={15}/>根据图片推荐名称</button>}
        <div className="two-cols"><PriceInput label="采购价 CNY" name="cost" value={product?.cost??null}/><PriceInput label="正式售价 AUD" name="price" value={product?.price??null}/></div><label>备注<textarea name="notes" maxLength={4000} rows={2} defaultValue={product?.notes}/></label>
        <div className="form-actions"><button type="button" className="button" onClick={close}>取消</button><button className="button primary" disabled={busy||!!stale}><Check size={16}/>保存商品</button></div>
      </div></form>:product&&<div className="suggestions">
      <form className="inline-form" onSubmit={e=>{e.preventDefault();const form=e.currentTarget;const data=new FormData(form);void run(async()=>{await api.suggest(product,String(data.get('name')),amount(data.get('price')));form.reset();return '已提交推荐'})}}>
        <label>推荐名称<input name="name" maxLength={120} placeholder="选填"/></label><PriceInput label="推荐售价 AUD" name="price" value={null}/><button className="button primary" disabled={busy}>提交推荐</button>
      </form>
      {proposals.length?proposals.map(s=><article className="suggestion" key={s.id}><div><strong>{s.name??'名称未填写'} · {money(s.price,'AUD')}</strong><small>{s.author} · {stamp(s.created_at)}</small></div><button className="button compact" disabled={busy||!!stale} onClick={()=>void run(async()=>{await api.edit(product,{},{suggestion:s});close();return '已采纳推荐'})}>采纳推荐</button></article>):<p className="muted">还没有推荐。</p>}</div>}
  </section>
}
function PriceInput({label,name,value}:{label:string;name:string;value:number|null}) {
  return <label>{label}<input type="number" name={name} min="0" max="9999999999.99" step="0.01" inputMode="decimal" defaultValue={value??''} placeholder="待定"/></label>
}
