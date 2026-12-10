const path=require('path'); require('dotenv').config({path:path.resolve(__dirname,'../.env')})
const {Pool}=require('pg')
const pool=new Pool({host:process.env.DAGU_DB_HOST||'host.docker.internal',port:5432,database:'eapts_dev',user:'postgres',password:process.env.DAGU_DB_PASSWORD||'6h5Q4W4gPC',max:2})
;(async()=>{
  const t=await pool.query("select table_schema s,table_name t from information_schema.tables where table_name ilike '%prescriber%' or table_name ilike '%qualification%'")
  for(const r of t.rows){
    const c=await pool.query("select column_name from information_schema.columns where table_schema=$1 and table_name=$2 order by ordinal_position",[r.s,r.t])
    const n=await pool.query(`select count(*) from "${r.s}"."${r.t}"`)
    console.log('\n'+r.s+'.'+r.t+'  rows='+n.rows[0].count+'\n  cols: '+c.rows.map(x=>x.column_name).join(', '))
    const cols=c.rows.map(x=>x.column_name).filter(x=>!/first_name|middle_name|last_name|phone/.test(x))
    const q=await pool.query(`select ${cols.map(x=>'"'+x+'"').join(',')} from "${r.s}"."${r.t}" order by 1 desc limit 4`)
    q.rows.forEach(x=>console.log('  ',JSON.stringify(x).slice(0,300)))
  }
  await pool.end()
})().catch(e=>{console.error('ERROR',e.message);process.exit(1)})
