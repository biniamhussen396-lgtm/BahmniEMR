const fs=require('fs');
const plan=JSON.parse(fs.readFileSync('/tmp/drugplan.json','utf8'));
const APPLY=process.argv.includes('--apply');
const B='http://openmrs:8080/openmrs/ws/rest/v1';
const H={'Authorization':'Basic '+Buffer.from(process.env.OM_USER+':'+process.env.OM_PASS).toString('base64'),'Content-Type':'application/json'};
const log=[];
async function api(method,path,body){const r=await fetch(B+path,{method,headers:H,body:body?JSON.stringify(body):undefined});const t=await r.text();let j;try{j=JSON.parse(t)}catch(e){j=t}
 if(!r.ok) throw new Error(method+' '+path+' -> '+r.status+' '+(j&&j.error?j.error.message:String(t).slice(0,200)));return j}
(async()=>{
 const sess=await api('GET','/session'); if(!sess.authenticated) throw new Error('not authenticated');
 console.log('auth ok as',sess.user&&sess.user.username,'| mode',APPLY?'APPLY':'DRY RUN');
 // ---- inserts
 const newC={}; let ins=0,skip=0,err=0;
 for(const x of plan.insert){
   try{
     const ex=await api('GET','/drug?q='+encodeURIComponent(x.name.split(/[+(]/)[0].replace(/[-–]+\s*$/,'').trim())+'&v=custom:(uuid,name)&includeAll=true');
     if((ex.results||[]).some(d=>d.name.trim().toLowerCase()===x.name.trim().toLowerCase())){skip++;log.push({op:'insert',name:x.name,result:'exists'});continue}
     let c=x.concept;
     if(c){ await api('GET','/concept/'+c+'?v=custom:(uuid)'); }
     if(x.dosageForm) await api('GET','/concept/'+x.dosageForm+'?v=custom:(uuid)');
     if(!c){ c=newC[x.new_concept];
       if(!c && APPLY){ const r=await api('POST','/concept',{names:[{name:x.new_concept,locale:'en',conceptNameType:'FULLY_SPECIFIED',localePreferred:true}],datatype:plan.meta.datatype_na,conceptClass:plan.meta.class_drug});
         c=newC[x.new_concept]=r.uuid; log.push({op:'concept',name:x.new_concept,uuid:c}); } }
     const body={name:x.name,concept:c||'(new)',combination:false}; if(x.dosageForm) body.dosageForm=x.dosageForm; if(x.strength) body.strength=x.strength;
     if(APPLY){ const r=await api('POST','/drug',body); log.push({op:'insert',name:x.name,uuid:r.uuid,dagu_sn:x.dagu_sn}); }
     ins++;
   }catch(e){err++;log.push({op:'insert',name:x.name,error:e.message});console.log('ERR insert',x.name,'|',e.message)}
 }
 console.log('insert: ok',ins,'already there',skip,'errors',err);
 // ---- retire
 let ret=0,already=0,rerr=0;
 for(const x of plan.retire){
   try{
     const d=await api('GET','/drug/'+x.uuid+'?v=custom:(uuid,name,retired)');
     if(d.retired){already++;continue}
     if(APPLY){ await api('DELETE','/drug/'+x.uuid+'?reason='+encodeURIComponent(plan.meta.reason)); log.push({op:'retire',name:x.name,uuid:x.uuid}); }
     ret++;
   }catch(e){rerr++;log.push({op:'retire',name:x.name,error:e.message});console.log('ERR retire',x.name,'|',e.message)}
 }
 console.log('retire: ok',ret,'already retired',already,'errors',rerr);
 fs.writeFileSync('/tmp/drug_apply_log.json',JSON.stringify(log,null,1));
})().catch(e=>{console.log('FATAL',e.message);process.exit(1)});
