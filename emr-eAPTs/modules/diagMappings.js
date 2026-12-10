const path=require('path'); require('dotenv').config({path:path.resolve(__dirname,'../.env')})
const fs=require('fs'); const {Pool}=require('pg'); const emr=require('./emr'); const mapping=require('./mapping')
const pool=new Pool({host:process.env.DAGU_DB_HOST,port:5432,database:'eapts_dev',user:'postgres',password:process.env.DAGU_DB_PASSWORD||'6h5Q4W4gPC',max:2})
;(async()=>{
  const t=await pool.query("select table_schema s,table_name t from information_schema.columns where column_name='emr_rowguid'")
  const tables={}
  for(const r of t.rows){const q=await pool.query(`select emr_rowguid::text g from "${r.s}"."${r.t}"`);tables[r.s+'.'+r.t]=new Set(q.rows.map(x=>String(x.g).toLowerCase()));console.log('mapping table',r.s+'.'+r.t,'rows='+q.rows.length)}
  const find=re=>Object.keys(tables).find(k=>re.test(k))
  const T={payment:find(/payment/),patientType:find(/patient_type/),frequency:find(/frequency/),administration:find(/administration/),diagnosis:find(/diagnosis/)}
  console.log('using',JSON.stringify(T))
  const last=Number(JSON.parse(fs.readFileSync(path.resolve(__dirname,'../orderNumber.json'),'utf8')).orderNumber)||0
  const res=await emr.get(process.env.API+'&orderNumber='+last)
  const rows=typeof res.body==='string'?JSON.parse(res.body):res.body
  const groups={}; for(const r of rows) if(Number(r.orderNumber)>last)(groups[r.rowGuid]=groups[r.rowGuid]||[]).push(r)
  const items=await mapping.mappingRequest(groups)
  const missing={}; const add=(k,g)=>{const key=k+' '+g;missing[key]=(missing[key]||0)+1}
  const has=(k,g)=>!g||(T[k]&&tables[T[k]].has(String(g).toLowerCase()))
  let bad=0
  for(const it of items){let ok=true
    if(!has('payment',it.patient.paymentTypeId)){add('payment',it.patient.paymentTypeId);ok=false}
    if(!has('patientType',it.patient.patientTypeId)){add('patientType',it.patient.patientTypeId);ok=false}
    for(const d of it.prescriptionDetails||[]){if(!has('frequency',d.frequencyTypeId)){add('frequency',d.frequencyTypeId);ok=false};if(!has('administration',d.administrationId)){add('administration',d.administrationId);ok=false}}
    for(const d of it.prescriptionDiagnosis||[]) if(!has('diagnosis',d.diagnosisTypeId)){add('diagnosis',d.diagnosisTypeId);ok=false}
    if(!ok)bad++}
  console.log('\npending prescriptions:',items.length,'| with an unmapped value:',bad)
  Object.entries(missing).sort((a,b)=>b[1]-a[1]).forEach(([k,v])=>console.log('  MISSING x'+v,k))
  await pool.end()
})().catch(e=>{console.error('ERROR',e.message);process.exit(1)})
