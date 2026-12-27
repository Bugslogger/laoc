const {randomUUID,randomBytes,createHash,createHmac,scrypt:derive,timingSafeEqual}=require('node:crypto');
const {promisify}=require('node:util');
const {transaction}=require('../models/database');
const {issueKey,revokeKey}=require('./api-key.service');
const {fail}=require('../utils/errors');
const scrypt=promisify(derive),digest=value=>createHash('sha256').update(value).digest();
const csrf=token=>createHmac('sha256',token).update('calling-customer-csrf-v1').digest('base64url');
async function hashPassword(password){if(typeof password!=='string'||password.length<16||password.length>128)throw new TypeError('Admin password must contain 16 to 128 characters');const salt=randomBytes(16);return salt.toString('hex')+':'+(await scrypt(password,salt,32,{N:32768,r:8,p:1,maxmem:64*1024*1024})).toString('hex');}
async function passwordMatches(password,hash){try{const [salt,expected]=hash.split(':');const actual=await scrypt(password,Buffer.from(salt,'hex'),32,{N:32768,r:8,p:1,maxmem:64*1024*1024});return expected.length===64&&timingSafeEqual(actual,Buffer.from(expected,'hex'));}catch{return false;}}
async function createCustomerAdmin(pool,{email,password,tenantId,role='owner'}) {
  if(!['owner','admin','viewer'].includes(role)||!require('zod').z.email().safeParse(email).success)throw new TypeError('Valid admin email and role are required');
  const hash=await hashPassword(password);
  return transaction(pool,async db=>{tenantId=tenantId||randomUUID();await db.query("INSERT INTO tenants(id,status) VALUES($1,'active') ON CONFLICT(id) DO NOTHING",[tenantId]);const id=randomUUID();await db.query('INSERT INTO customer_admins(id,tenant_id,email,password_hash,role) VALUES($1,$2,$3,$4,$5)',[id,tenantId,email.toLowerCase(),hash,role]);return {id,tenantId,email:email.toLowerCase(),role};});
}
function createAdminService(pool){
  const publicAdmin=row=>({id:row.id,tenantId:row.tenant_id,email:row.email,role:row.role});
  function write(admin){if(!['owner','admin'].includes(admin.role))fail(403,'FORBIDDEN','Read-only customer account');}
  async function login({email,password}){
    const row=(await pool.query("SELECT a.* FROM customer_admins a JOIN tenants t ON t.id=a.tenant_id WHERE email=$1 AND a.disabled_at IS NULL AND t.status='active'",[email.toLowerCase()])).rows[0];
    const valid=await passwordMatches(password,row?.password_hash||'00000000000000000000000000000000:'+Buffer.alloc(32).toString('hex'));
    if(!row||!valid)fail(401,'UNAUTHORIZED','Invalid customer credentials');
    const token=randomBytes(32).toString('base64url');
    await transaction(pool,async db=>{await db.query('DELETE FROM customer_admin_sessions WHERE expires_at<=now() OR admin_id=$1',[row.id]);await db.query("INSERT INTO customer_admin_sessions(token_hash,admin_id,expires_at) VALUES($1,$2,now()+interval '8 hours')",[digest(token),row.id]);});
    return {token,admin:publicAdmin(row),csrfToken:csrf(token)};
  }
  async function authenticate(token){if(typeof token!=='string'||!/^[-_A-Za-z0-9]{43}$/.test(token))fail(401,'UNAUTHORIZED','Customer login required');const row=(await pool.query("SELECT a.* FROM customer_admin_sessions s JOIN customer_admins a ON a.id=s.admin_id JOIN tenants t ON t.id=a.tenant_id WHERE s.token_hash=$1 AND s.expires_at>now() AND a.disabled_at IS NULL AND t.status='active'",[digest(token)])).rows[0];if(!row)fail(401,'UNAUTHORIZED','Customer login required');return publicAdmin(row);}
  async function logout(token){await pool.query('DELETE FROM customer_admin_sessions WHERE token_hash=$1',[digest(token)]);return {loggedOut:true};}
  async function application(admin,id){const row=(await pool.query('SELECT a.id,a.name,a.created_at AS "createdAt",COALESCE(a.policy,t.policy) AS policy FROM applications a JOIN tenants t ON t.id=a.tenant_id WHERE a.tenant_id=$1 AND a.id=$2',[admin.tenantId,id])).rows[0];if(!row)fail(404,'NOT_FOUND','Application not found');return row;}
  async function list(admin){return {applications:(await pool.query('SELECT a.id,a.name,a.created_at AS "createdAt",COALESCE(a.policy,t.policy) AS policy FROM applications a JOIN tenants t ON t.id=a.tenant_id WHERE a.tenant_id=$1 ORDER BY a.created_at DESC LIMIT 100',[admin.tenantId])).rows};}
  async function create(admin,input){write(admin);const id=randomUUID();await transaction(pool,async db=>{await db.query('SELECT id FROM tenants WHERE id=$1 FOR UPDATE',[admin.tenantId]);const count=(await db.query('SELECT count(*)::int AS count FROM applications WHERE tenant_id=$1',[admin.tenantId])).rows[0].count;if(count>=100)fail(429,'QUOTA_EXCEEDED','Application limit reached');await db.query("INSERT INTO applications(id,tenant_id,name,credential_hash,policy) VALUES($1,$2,$3,'api-key-only','{}')",[id,admin.tenantId,input.name]);});return application(admin,id);}
  async function keys(admin,id){await application(admin,id);return {keys:(await pool.query('SELECT id,created_at AS "createdAt",expires_at AS "expiresAt",revoked_at AS "revokedAt" FROM application_api_keys WHERE tenant_id=$1 AND application_id=$2 ORDER BY created_at DESC LIMIT 100',[admin.tenantId,id])).rows};}
  async function issue(admin,id,{expiresInDays}){write(admin);await application(admin,id);return transaction(pool,async db=>{await db.query('SELECT id FROM applications WHERE tenant_id=$1 AND id=$2 FOR UPDATE',[admin.tenantId,id]);const active=(await db.query('SELECT count(*)::int AS count FROM application_api_keys WHERE tenant_id=$1 AND application_id=$2 AND revoked_at IS NULL AND expires_at>now()',[admin.tenantId,id])).rows[0].count;if(active>=10)fail(429,'QUOTA_EXCEEDED','Active API key limit reached');return issueKey(db,{tenantId:admin.tenantId,applicationId:id,expiresAt:new Date(Date.now()+expiresInDays*86400000)});});}
  async function revoke(admin,id,keyId){write(admin);await application(admin,id);if(!await revokeKey(pool,{tenantId:admin.tenantId,applicationId:id,keyId}))fail(404,'NOT_FOUND','Active key not found');return {revoked:true};}
  async function setPolicy(admin,id,input){write(admin);await application(admin,id);if(input.allowedPairs.some(pair=>pair[0]===pair[1]))fail(400,'INVALID_REQUEST','A pair must contain distinct users');await pool.query('UPDATE applications SET policy=$3 WHERE tenant_id=$1 AND id=$2',[admin.tenantId,id,JSON.stringify(input)]);return application(admin,id);}
  return {login,authenticate,logout,list,create,keys,issue,revoke,setPolicy,csrf};
}
module.exports={createAdminService,createCustomerAdmin,hashPassword,passwordMatches};
