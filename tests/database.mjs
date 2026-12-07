import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'

const db=new PGlite()
const rows=async(sql,params)=> (await db.query(sql,params)).rows
async function as(role,email='') {
  await db.exec('reset role; set role '+role)
  await rows('select set_config($1,$2,false)',['request.jwt.claims',JSON.stringify(email?{email,sub:'62ceb7e1-b326-44ab-ac93-c76a683b499b'}:{})])
}
try {
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    create schema auth;
    create schema storage;
    create function auth.jwt() returns jsonb language sql stable as $$ select nullif(current_setting('request.jwt.claims',true),'')::jsonb $$;
    create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;
    create table storage.buckets(id text,name text,public boolean,file_size_limit integer,allowed_mime_types text[]);
    create table storage.objects(bucket_id text,name text);
    alter table storage.objects enable row level security;
    grant usage on schema auth,storage to authenticated,anon;
    grant select,insert on storage.objects to authenticated,anon;
    create publication supabase_realtime;
  `)
  await db.exec(await readFile('supabase/schema.sql','utf8'))
  await db.exec("insert into public.members(email) values ('first@example.test')")
  const seed=JSON.parse(await readFile('lib/seed.json','utf8'))
  await as('service_role')
  for(const sample of [...seed,...seed]) {
    await rows('insert into public.products(id,code,name,image,source_hash) values ($1,$2,$3,$4,$5) on conflict(source_hash) do nothing',[sample.id,sample.code,sample.name,sample.image,sample.source_hash])
  }
  assert.equal((await rows('select count(*)::int as count from public.products'))[0].count,40)
  await as('anon')
  await assert.rejects(rows('select * from public.products'),/permission denied/)
  await as('authenticated','stranger@example.test')
  assert.equal((await rows('select * from public.products')).length,0)
  await assert.rejects(rows("select public.invite_member('stranger@example.test')"),/无访问权限/)
  await assert.rejects(rows("insert into storage.objects values ('product-images',$1)",[seed[0].image]),/row-level security/)
  await as('authenticated','first@example.test')
  await rows("select public.invite_member('SECOND@example.test')")
  await assert.rejects(rows("update public.products set price = 9"),/permission denied/)
  await rows("insert into storage.objects values ('product-images',$1)",[seed[0].image])
  await assert.rejects(rows("insert into storage.objects values ('product-images','invalid.exe')"),/row-level security/)
  const [product]=await rows("select * from public.create_product('',null,null,3.50,null,'样品')")
  assert.equal(product.name,product.code)
  assert.equal(product.cost,'3.50')
  assert.equal(product.price,null)
  await as('authenticated','second@example.test')
  assert.equal((await rows('select * from storage.objects')).length,1)
  await rows("select public.submit_suggestion($1,'测试名称',19.8)",[product.id])
  const [suggestion]=await rows('select * from public.suggestions where product_id=$1',[product.id])
  assert.equal(suggestion.author,'second@example.test')
  assert.equal((await rows('select price from public.products where id=$1',[product.id]))[0].price,null)
  await as('authenticated','first@example.test')
  const [changed]=await rows("select * from public.edit_product($1,1,'{}',$2)",[product.id,suggestion.id])
  assert.equal(changed.price,'19.80')
  assert.equal(changed.name,'测试名称')
  await as('authenticated','second@example.test')
  await assert.rejects(rows('select public.edit_product($1,1,$2)',[product.id,{price:20}]),/其他成员/)
  const [audit]=await rows("select * from public.history where product_id=$1 and action='采纳推荐'",[product.id])
  assert.equal(audit.actor,'first@example.test')
  assert.equal(audit.before.price,null)
  assert.equal(audit.after.price,19.8)
  const [restored]=await rows("select * from public.edit_product($1,2,'{}',null,$2)",[product.id,-Number(audit.id)])
  assert.equal(restored.revision,3)
  assert.equal(restored.price,null)
  assert.equal(restored.name,product.name)
  const events=await rows("select tablename from pg_publication_tables where pubname='supabase_realtime' order by tablename")
  assert.deepEqual(events.map(row=>row.tablename),['history','products','suggestions'])
  console.log('通过：迁移、40 张图片重复导入、邀请权限、私有存储策略、推荐与采纳、修订冲突及历史恢复、实时发布配置')
} finally {await db.close()}
