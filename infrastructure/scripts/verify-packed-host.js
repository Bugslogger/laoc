const fs=require('node:fs'),path=require('node:path');
const {spawnSync}=require('node:child_process');
const {spawn}=require('node:child_process');
const {randomUUID}=require('node:crypto');
const {pack,npm,root}=require('./pack-sdks');
async function runAcceptance(directory){
  require('../../server/config/load-env');
  if(!process.env.CALLING_TEST_DATABASE_URL||!process.env.CALLING_TEST_REDIS_URL)throw new Error('Clean-host acceptance requires dedicated migrated test PostgreSQL/Redis URLs');
  const {Pool}=require('pg'),{createClient}=require('redis'),http=require('node:http');
  const {randomBytes}=require('node:crypto');
  const pool=new Pool({connectionString:process.env.CALLING_TEST_DATABASE_URL}),redis=createClient({url:process.env.CALLING_TEST_REDIS_URL});redis.on('error',()=>{});await redis.connect();
  const tenantId=randomUUID(),applicationId=randomUUID();let io,worker,server;
  try{
    await pool.query("INSERT INTO tenants(id,status,policy) VALUES($1,'active',$2)",[tenantId,{allowedPairs:[['inventory:employee:42','inventory:employee:77']]}]);await pool.query("INSERT INTO applications(id,tenant_id,credential_hash) VALUES($1,$2,'packed-host-fixture')",[applicationId,tenantId]);
    const credential=await require('../../server/services/api-key.service').issueKey(pool,{tenantId,applicationId,expiresAt:new Date(Date.now()+3600000)});
    const runtime=require('../../server/config/runtime').createRuntime(pool,redis,{signingKey:randomBytes(48),namespace:'packed-host:'+randomUUID()});server=http.createServer(require('../../server/app').createApp(pool,runtime));io=require('../../server/websocket').attachSignaling(server,runtime);worker=require('../../server/workers/control.worker').startControlWorker(pool,runtime);await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    return await new Promise((resolve,reject)=>{
      const child=spawn(process.execPath,['smoke.js'],{cwd:directory,env:{...process.env,CALLING_PACKED_TEST_API_URL:'http://127.0.0.1:'+server.address().port,CALLING_PACKED_TEST_API_KEY:credential.key},stdio:['ignore','pipe','pipe']});let output='',errors='';
      const timeout=setTimeout(()=>{child.kill();reject(new Error('Packed host acceptance timed out'));},30000);
      child.stdout.on('data',chunk=>{output+=chunk;});child.stderr.on('data',chunk=>{errors+=chunk;});child.on('error',reject);child.on('close',code=>{clearTimeout(timeout);if(code===0)resolve(output);else reject(new Error(errors||'Packed host acceptance failed'));});
    });
  }finally{
    await worker?.stop();if(io)await new Promise(resolve=>io.close(resolve));else if(server)await new Promise(resolve=>server.close(resolve));
    for(const table of ['calling_sessions','idempotency_keys','outbox','call_events','call_participants','calls','application_api_keys','devices','webhook_subscriptions','applications','tenants'])await pool.query(`DELETE FROM ${table} WHERE ${table==='tenants'?'id':'tenant_id'}=$1`,[tenantId]);await redis.quit();await pool.end();
  }
}
async function main(){
  const artifacts=pack(),directory=path.join(root,'.verification','c6-external-host-'+randomUUID());fs.mkdirSync(directory,{recursive:true});
  const dependencies=Object.fromEntries(artifacts.map(artifact=>[artifact.name,'file:'+artifact.path.replaceAll('\\','/')]));dependencies.react='19.3.1';
  fs.writeFileSync(path.join(directory,'package.json'),JSON.stringify({name:'unrelated-inventory-host',version:'1.0.0',private:true,dependencies},null,2));
  npm(['install','--ignore-scripts','--no-audit','--no-fund','--workspaces=false'],directory);
  const example=fs.readFileSync(path.join(root,'examples/external-host/smoke.js'),'utf8');fs.writeFileSync(path.join(directory,'smoke.js'),example);
  const result=spawnSync(process.execPath,['smoke.js'],{cwd:directory,encoding:'utf8',maxBuffer:1024*1024});if(result.status!==0)throw new Error(result.stderr||'Clean host smoke failed');
  const acceptance=await runAcceptance(directory);
  for(const artifact of artifacts){const installed=path.join(directory,'node_modules',...artifact.name.split('/'));if(fs.lstatSync(installed).isSymbolicLink()||!fs.realpathSync(installed).startsWith(directory))throw new Error('Workspace link leaked into clean installation');}
  const report={verifiedAt:new Date().toISOString(),host:'unrelated-inventory-host',directory,packages:artifacts.map(({name,version,integrity})=>({name,version,integrity})),result:result.stdout.trim(),acceptance:acceptance.trim()};fs.writeFileSync(path.join(root,'.verification/c6-packages/acceptance.json'),JSON.stringify(report,null,2)+'\n');console.log(result.stdout.trim());console.log(acceptance.trim());console.log('Clean tarball installation and public exports passed. Native runtime was not exercised.');
}
main().catch(error=>{console.error(error.message);process.exitCode=1;});
