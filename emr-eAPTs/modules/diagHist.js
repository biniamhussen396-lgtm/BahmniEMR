const path=require('path'); require('dotenv').config({path:path.resolve(__dirname,'../.env')})
const {Pool}=require('pg')
const pool=new Pool({host:process.env.DAGU_DB_HOST,port:5432,database:'eapts_dev',user:'postgres',password:process.env.DAGU_DB_PASSWORD||'6h5Q4W4gPC',max:2})
;(async()=>{
  const q=async(s)=>{try{return (await pool.query(s)).rows}catch(e){return [{error:e.message}]}}
  console.log('patients created since Nov 25, by payment type / has sponsor:')
  ;(await q(`select pt.name pay, (p.sponsor_id is not null) has_sponsor, count(*) n, max(p.created_date) latest
            from du.patient p left join common.payment_type pt on pt.id=p.payment_type_id
            where p.created_date > '2026-11-25' group by 1,2 order by 1`)).forEach(r=>console.log('  ',JSON.stringify(r)))
  console.log('\nprescriptions created per day since Nov 28:')
  ;(await q(`select date(created_date) d, count(*) n from du.prescription where created_date > '2026-11-28' group by 1 order by 1`)).forEach(r=>console.log('  ',JSON.stringify(r)))
  console.log('\nsponsors in this Dagu:')
  ;(await q(`select id,name,is_active from du.sponsor order by id`)).forEach(r=>console.log('  ',JSON.stringify(r)))
  await pool.end()
})()
