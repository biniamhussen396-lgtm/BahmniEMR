const dc=require('/app/modules/daguClient'); const crypto=require('crypto');
const cfg=dc.getConfig(); const inst=(()=>{try{return require('/app/selected-institution.json')}catch(e){return null}})();
function tok(){const h=Buffer.from(JSON.stringify({alg:'HS256',typ:'JWT'})).toString('base64url');const n=Math.floor(Date.now()/1000);const p=Buffer.from(JSON.stringify({iss:'http://localhost:5000',aud:'http://localhost:3000',sub:'emr-eapts',exp:n+3600,iat:n})).toString('base64url');return h+'.'+p+'.'+crypto.createHmac('sha256',cfg.jwtSecret).update(h+'.'+p).digest('base64url')}
async function call(m,path,body){const r=await fetch(cfg.apiUrl+path,{method:m,headers:{'Content-Type':'application/json',Authorization:'Bearer '+tok()},body:body?JSON.stringify(body):undefined});const t=await r.text();let j;try{j=JSON.parse(t)}catch(e){j=t}return {status:r.status,body:j}}
module.exports={call,cfg,inst};
if(require.main===module)(async()=>{
 console.log('apiUrl',cfg.apiUrl,'institution',JSON.stringify(inst).slice(0,200));
 const sw=await fetch(cfg.apiUrl+'/swagger/v1/swagger.json').then(r=>r.json()).catch(e=>null);
 if(sw){for(const p of ['/api/Patient/Sponsor','/api/Patient/Sponsor/{id}'])console.log(p,JSON.stringify(sw.paths[p]).slice(0,1200));
   const s=sw.components.schemas;for(const k of Object.keys(s).filter(k=>/sponsor/i.test(k)))console.log('SCHEMA',k,JSON.stringify(s[k]).slice(0,1200));}
 const iu=inst&&(inst.institutionId||inst.uuid||inst.id);
 const a=await call('GET','/api/Lookup/Sponsors'+(iu?'?institutionUUID='+iu:'')); console.log('Lookup/Sponsors',a.status,JSON.stringify(a.body).slice(0,4000));
 const b=await call('GET','/api/Patient/Sponsor'); console.log('Patient/Sponsor',b.status,JSON.stringify(b.body).slice(0,4000));
})().catch(e=>console.log('ERR',e.message));
