import fs from 'node:fs';
import {createClient} from '@supabase/supabase-js';
import dotenv from 'dotenv';
export async function checkAccounts(accounts) {
 const env=dotenv.parse(fs.readFileSync('.env.local')); const base='http://localhost:3100'; const results=[];
 async function call(role,path,headers={},method='GET',body,expected=[200]) {
  const start=Date.now(); const r=await fetch(base+path,{headers:{...headers,...(body?{'Content-Type':'application/json'}:{})},method,...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(25000)});
  const raw=await r.text(); let payload;try{payload=JSON.parse(raw)}catch{}
  results.push({role,path:path.replace('residentId=00000000-0000-0000-0000-000000000000','residentId=OTHER').replace(/residentId=(?!OTHER)[^&]+/,'residentId=SELF'),method,status:r.status,passed:expected.includes(r.status)&&!payload?.error&&!raw.includes('NEXT_REDIRECT;'),ms:Date.now()-start,...(payload?.error?{error:String(payload.error).slice(0,240)}:{}),...(raw.includes('NEXT_REDIRECT;')?{redirect:true}:{})});
  if(expected.includes(r.status)&&r.status>=400)results.at(-1).passed=true;
  return {r,payload};
 }
 for(const a of accounts){
  let headers={}, client;
  try{
   if(a.role==='Beneficiary'){
    const login=await call(a.role,'/api/beneficiary/login',{},'POST',{contactNumber:a.identifier,password:a.password});
    if(login.r.status!==200)continue;
    headers.Cookie=login.r.headers.getSetCookie().map(c=>c.split(';')[0]).join('; ');
    const residentId=login.payload.data.id;
    for(const p of ['/beneficiary/dashboard','/beneficiary/requests','/beneficiary/history','/beneficiary/profile','/beneficiary/activity-logs','/api/beneficiary/profile','/api/beneficiary-cards/me','/api/beneficiary/id-renewal','/api/activity-logs','/api/activity','/api/assistance-requests?residentId='+encodeURIComponent(residentId)])await call(a.role,p,headers);
    await call(a.role,'/api/assistance-requests?residentId=00000000-0000-0000-0000-000000000000',headers,'GET',undefined,[403]);
    await call(a.role,'/api/users',headers,'GET',undefined,[401]);
    await call(a.role,'/api/beneficiary/logout',headers,'POST',{});
    await call(a.role,'/api/beneficiary/profile',{},'GET',undefined,[401]);
   }else{
    client=createClient(env.NEXT_PUBLIC_SUPABASE_URL,env.NEXT_PUBLIC_SUPABASE_ANON_KEY,{auth:{persistSession:false,autoRefreshToken:false}});
    const auth=await client.auth.signInWithPassword({email:a.identifier,password:a.password});
    results.push({role:a.role,path:'Supabase password sign-in',passed:!!auth.data.session,status:auth.error?.status||200,...(auth.error?{error:auth.error.message}: {})});
    if(!auth.data.session)continue;
    headers.Authorization='Bearer '+auth.data.session.access_token;
    const profile=await call(a.role,'/api/admin/profile',headers);
    if(profile.r.status!==200)continue;
    results.push({role:a.role,path:'Assigned role matches expected',passed:profile.payload.data.role===a.role,actualRole:profile.payload.data.role});
    const login=await call(a.role,'/api/admin/session',headers,'POST',{});
    if(login.r.status!==200)continue;
    headers.Cookie=login.r.headers.getSetCookie().map(c=>c.split(';')[0]).join('; ');
    for(const p of ['/admin/analytics','/admin/residents','/admin/registration','/admin/assistance/requests','/admin/reports','/api/residents?page=1&pageSize=5','/api/assistance-requests?page=1&pageSize=5','/api/admin/analytics','/api/reports','/api/activity','/api/activity-logs','/api/notifications'])await call(a.role,p,headers);
    for(const p of ['/api/users','/api/account-requests','/api/admin/renewal-requests','/api/admin/staff-activity'])await call(a.role,p,headers,'GET',undefined,a.role==='Admin'?[200]:[403]);
    await call(a.role,'/api/admin/session',headers,'DELETE');
    await client.auth.signOut({scope:'local'});
   }
  }catch(e){results.push({role:a.role,path:'Test interrupted',passed:false,error:e.message});}
  finally {if(client)await client.auth.signOut({scope:'local'}).catch(()=>{});}
 }
 fs.writeFileSync('tmp/feature-audit/authenticated-results.json',JSON.stringify({checkedAt:new Date().toISOString(),base,results},null,2));
 console.log(JSON.stringify({total:results.length,passed:results.filter(r=>r.passed).length,failures:results.filter(r=>!r.passed)},null,2));
}
