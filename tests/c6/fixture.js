require('../../server/config/load-env');
const fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const {randomBytes,randomUUID}=require('node:crypto');
const {Pool}=require('pg'),{createClient}=require('redis');
const {createRuntime}=require('../../server/config/runtime'),{createApp}=require('../../server/app');
const {createCustomerAdmin}=require('../../server/services/admin.service');
async function main(){
  if(!process.env.CALLING_TEST_DATABASE_URL||!process.env.CALLING_TEST_REDIS_URL)throw new Error('Dedicated C6 PostgreSQL/Redis services required');
  const pool=new Pool({connectionString:process.env.CALLING_TEST_DATABASE_URL}),redis=createClient({url:process.env.CALLING_TEST_REDIS_URL});redis.on('error',()=>{});await redis.connect();
  const password=randomBytes(24).toString('base64url');const owner=await createCustomerAdmin(pool,{email:randomUUID()+'@example.test',password});
  const viewer=await createCustomerAdmin(pool,{email:randomUUID()+'@example.test',password,tenantId:owner.tenantId,role:'viewer'});
  const runtime=createRuntime(pool,redis,{signingKey:randomBytes(48),origins:['http://127.0.0.1:5190'],namespace:'c6-browser:'+randomUUID()});
  const server=http.createServer(createApp(pool,runtime));await new Promise(resolve=>server.listen(5190,'127.0.0.1',resolve));
  fs.mkdirSync(path.resolve('.verification'),{recursive:true});fs.writeFileSync(path.resolve('.verification/c6-browser-fixture.json'),JSON.stringify({owner,viewer,password}),{mode:0o600});
  let stopping=false;async function stop(){if(stopping)return;stopping=true;await new Promise(resolve=>server.close(resolve));for(const table of ['application_api_keys','webhook_subscriptions','applications','tenants'])await pool.query(`DELETE FROM ${table} WHERE ${table==='tenants'?'id':'tenant_id'}=$1`,[owner.tenantId]);await redis.quit();await pool.end();}
  for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>stop().then(()=>process.exit(0)));
}
main().catch(error=>{console.error(error.message);process.exit(1);});
