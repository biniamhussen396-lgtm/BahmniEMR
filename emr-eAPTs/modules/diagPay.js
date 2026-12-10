const path=require('path'); require('dotenv').config({path:path.resolve(__dirname,'../.env')})
const {Pool}=require('pg'); const fs=require('fs'); const emr=require('./emr')
const pool=new Pool({host:process.env.DAGU_DB_HOST,port:5432,database:'eapts_dev',user:'postgres',password:process.env.DAGU_DB_PASSWORD||'6h5Q4W4gPC',max:2})
;(async()=>{
  const pt=await pool.query("select id,name,rowguid,parent_payment_type_id from common.payment_type order by id")
  const byG={}; pt.rows.forEach(r=>byG[r.rowguid]=r)
  console.log('payment type 1030:', JSON.stringify(pt.rows.find(r=>r.id==1030)))
  const last=Number(JSON.parse(fs.readFileSync(require('./envFile').file('orderNumber.json'),'utf8')).orderNumber)||0
  const res=await emr.get(process.env.API+'&orderNumber='+last)
  const rows=typeof res.body==='string'?JSON.parse(res.body):res.body
  const seen={}
  for(const r of rows){ if(Number(r.orderNumber)<=last) continue; const k=(byG[r.paymentType]||{name:'NOT IN DAGU '+r.paymentType}).name+' | sponsor='+(r.sponsorName||'(none)'); seen[k]=(seen[k]||0)+1 }
  console.log('\npending order rows by payment type / sponsor:'); Object.entries(seen).forEach(([k,v])=>console.log('  ',v,k))
  await pool.end()
})().catch(e=>{console.error('ERROR',e.message);process.exit(1)})
