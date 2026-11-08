import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
const source = p => readFileSync(new URL(p, import.meta.url),'utf8').replace(/^import[\s\S]*?;\r?\n/gm,'').replace(/export /g,'');
const json = (body, init) => ({body,status:init?.status||200,cookies:{values:[],set(...args){this.values.push(args);}}});
function staffAuth(role='Admin',status='Active',validToken=true) {
  const profile={id:'test-staff',role,status,sector_access:[]};
  const db={auth:{getUser:async()=>({data:{user:validToken?{id:'test-staff'}:null}})},from(){return {select(){return this;},eq(){return this;},single:async()=>({data:profile})};}};
  const ctx=vm.createContext({process:{env:{}},supabaseAdmin:db,NextResponse:{json},PORTAL_ROLES:['Admin','Staff','PWD Coordinator','Solo Parent Coordinator','Senior Citizen Coordinator'],getRoleSectorAccess:()=>['pwd']});
  vm.runInContext(source('./apiAuth.js'),ctx);
  return ctx;
}
for(const role of ['Admin','Staff','PWD Coordinator','Solo Parent Coordinator','Senior Citizen Coordinator']) test('active '+role+' can access the staff portal guard',async()=>{const ctx=staffAuth(role);assert.equal((await ctx.requireStaffOrAdmin({headers:new Headers({authorization:'Bearer test'})})).ok,true);});
for(const role of ['Staff','PWD Coordinator','Solo Parent Coordinator','Senior Citizen Coordinator','Beneficiary']) test(role+' cannot pass admin-only guard',async()=>{const r=await staffAuth(role).requireAdmin({headers:new Headers({authorization:'Bearer test'})});assert.equal(r.response.status,403);});
test('inactive staff, invalid tokens and missing tokens are rejected',async()=>{
assert.equal((await staffAuth('Admin','Inactive').requireStaffOrAdmin({headers:new Headers({authorization:'Bearer test'})})).response.status,403);
assert.equal((await staffAuth('Admin','Active',false).requireStaffOrAdmin({headers:new Headers({authorization:'Bearer test'})})).response.status,401);
assert.equal((await staffAuth().requireStaffOrAdmin({headers:new Headers()})).response.status,401);
});
for(const role of ['Admin','PWD Coordinator','Solo Parent Coordinator','Senior Citizen Coordinator']) test(role+' portal session sets secure cookie and logout clears it',async()=>{
 const ctx=vm.createContext({process:{env:{NODE_ENV:'production'}},NextResponse:{json},requireStaffOrAdmin:async()=>({ok:true,profile:{id:'test',role,status:'Active'}}),createAdminSessionToken:()=> 'test-signed-token',ADMIN_SESSION_COOKIE:'admin_session',ADMIN_SESSION_MAX_AGE_SECONDS:28800,logStaffActivity:async()=>{},logActivity:async()=>{},supabaseAdmin:{},readAdminSessionToken:()=>({ok:false})});
 vm.runInContext(source('../app/api/admin/session/route.js'),ctx);
 const request={headers:new Headers(),cookies:{get:()=>undefined}};
 const login=await ctx.POST(request); assert.equal(login.status,200); assert.equal(login.body.data.role,role);
 const options=login.cookies.values[0][2];assert.equal(options.httpOnly,true);assert.equal(options.secure,true);assert.equal(options.sameSite,'lax');
 const logout=await ctx.DELETE(request);assert.equal(logout.cookies.values[0][2].maxAge,0);
});
for(const status of ['Active','Expired','Renewal Pending','Inactive']) test('beneficiary password login with resident status '+status,async()=>{
 const resident={id:'test-resident',status,password_hash:'correct',contact_number:'09171000001'};
 const db={from(table){const q=new Proxy({}, {get(_,key){if(key==='then')return resolve=>resolve({data:table==='residents'?resident:[],error:null});return ()=>q;}});return q;},rpc:async()=>({error:null})};
 const ctx=vm.createContext({process:{env:{NODE_ENV:'production'}},supabaseAdmin:db,supabase:db,NextResponse:{json},verifyPassword:async(p,h)=>p===h,createHash:()=>({update:()=>({digest:()=> 'testhash'})}),BENEFICIARY_RESIDENT_STATUSES:['Active','Expiring Soon','Expired','Renewal Pending'],createBeneficiarySessionToken:()=> 'signed-test',BENEFICIARY_SESSION_COOKIE:'beneficiary_session',BENEFICIARY_SESSION_MAX_AGE_SECONDS:28800,logBeneficiaryActivity:async()=>{},console:{error(){}}});
 vm.runInContext(source('../app/api/beneficiary/login/route.js'),ctx);
 const r=await ctx.POST({headers:new Headers(),json:async()=>({contactNumber:'09171000001',password:'correct'})});
 assert.equal(r.status,status==='Inactive'?403:200);
 if(status!=='Inactive'){assert.equal(r.body.data.id,'test-resident');assert.equal(r.cookies.values[0][2].httpOnly,true);assert.equal(r.cookies.values[0][2].secure,true);}
});
for(const [label,body] of [['missing consent',{}],['missing required fields',{hasAgreed:true}],['invalid verification method',{verificationMethod:'invalid'}]]) test('signup rejects '+label+' before database writes',async()=>{
 const db={from(){throw new Error('Unexpected database access');}};
 const ctx=vm.createContext({process:{env:{}},supabaseAdmin:db,supabase:db,NextResponse:{json},console:{error(){}},normalizeEmail:v=>String(v||'').toLowerCase()});
 vm.runInContext(source('../app/api/account-requests/route.js'),ctx);
 const r=await ctx.POST({json:async()=>body});assert.equal(r.status,400);
});
