const path=require('path'); require('dotenv').config({path:path.resolve(__dirname,'../.env')})
const {Pool}=require('pg')
const pool=new Pool({host:process.env.DAGU_DB_HOST||'host.docker.internal',port:+(process.env.DAGU_DB_PORT||5432),database:process.env.DAGU_DB_NAME||'eapts_dev',user:process.env.DAGU_DB_USER||'postgres',password:process.env.DAGU_DB_PASSWORD||'6h5Q4W4gPC',max:2})
const ids={prescriber:'1d55a32e-adbb-46b7-b721-20adf0ed72e0',paymentType:'f72199ee-509f-4087-88cd-c743052b3bae',patientType:'c5129e01-02b6-44e5-8386-7f5c5a7f9266',administration:'63394b68-2cbd-49af-b359-b9bba3f07e52',frequency:'1942d7a9-0039-4904-94bc-1cc87e9069cf',itemUnit:'4831ca79-8a9d-4ef8-aa44-345be34a5e29',institution:'ecc18b76-a128-470d-b16a-fbc9a8bf88e9',patient:'be786bb4-2a26-44d1-866e-0254e6fdd6bb'}
;(async()=>{
  const t=await pool.query("select table_schema s,table_name t from information_schema.columns where column_name='rowguid' and table_schema not in ('pg_catalog','information_schema')")
  for(const [k,g] of Object.entries(ids)){
    const hits=[]
    for(const r of t.rows){ try{ const q=await pool.query(`select id from "${r.s}"."${r.t}" where rowguid::text=$1 limit 1`,[g]); if(q.rows.length) hits.push(`${r.s}.${r.t}#${q.rows[0].id}`) }catch(e){} }
    console.log((hits.length?'FOUND  ':'MISSING')+' '+k.padEnd(14)+' '+g+'  '+hits.join(', '))
  }
  const pt=await pool.query("select table_schema s,table_name t from information_schema.tables where table_name ilike '%payment%type%'")
  for(const r of pt.rows){ const q=await pool.query(`select id,name,rowguid from "${r.s}"."${r.t}" limit 15`); console.log('\n'+r.s+'.'+r.t); q.rows.forEach(x=>console.log('  ',x.id,x.rowguid,x.name)) }
  await pool.end()
})().catch(e=>{console.error('ERROR',e.message);process.exit(1)})
