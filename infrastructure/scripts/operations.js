require('../../server/config/load-env');
const fs=require('node:fs'),path=require('node:path');
const {randomBytes}=require('node:crypto');
const {Pool}=require('pg');
const {runtimeConfig}=require('../../server/config/runtime');
const {createRetentionService}=require('../../server/services/retention.service');
const {createWebhookService}=require('../../server/services/webhook.service');
async function main(){
  const args=process.argv.slice(2),command=args[0],value=name=>args.includes(name)?args[args.indexOf(name)+1]:undefined;
  if(command==='keyring'){
    const kind=value('--kind');if(!['token','webhook'].includes(kind))throw new Error('--kind token|webhook required');
    const root=path.resolve(__dirname,'../..'),directory=path.resolve(value('--directory')||path.join(root,'.local-secrets'));
    if(!directory.toLowerCase().startsWith((root+path.sep).toLowerCase()))throw new Error('Keep generated keys within this workspace');fs.mkdirSync(directory,{recursive:true,mode:0o700});
    const filename=path.join(directory,kind+'-keyring.json');let manifest=fs.existsSync(filename)?JSON.parse(fs.readFileSync(filename,'utf8')):{kind,active:null,keys:[]};
    if(manifest.kind!==kind||manifest.keys.length>=8)throw new Error('Check keyring purpose and retire reviewed obsolete keys before adding more');
    if(!manifest.keys.length&&value('--legacy-file')){const legacy=path.resolve(value('--legacy-file'));manifest.keys.push({id:'legacy',file:path.relative(directory,legacy),createdAt:new Date().toISOString()});}
    const id='k'+Date.now()+'_'+randomBytes(4).toString('hex'),file=kind+'-'+id+'.key';fs.writeFileSync(path.join(directory,file),randomBytes(kind==='token'?48:32),{flag:'wx',mode:0o600});manifest.active=id;manifest.keys.push({id,file,createdAt:new Date().toISOString()});const temporary=filename+'.tmp-'+randomBytes(4).toString('hex');fs.writeFileSync(temporary,JSON.stringify(manifest,null,2)+'\n',{flag:'wx',mode:0o600});fs.renameSync(temporary,filename);console.log(JSON.stringify({keyring:filename,active:id,keys:manifest.keys.length}));return;
  }
  const config=runtimeConfig();
  if(command==='drain'){
    const url=new URL(process.env.OPS_URL||'http://127.0.0.1:9100');if(url.protocol!=='https:'&&!['127.0.0.1','localhost','[::1]'].includes(url.hostname))throw new Error('HTTPS required for non-loopback operations');
    const response=await fetch(url.origin+'/ops/drain',{method:'POST',redirect:'error',headers:{authorization:'Bearer '+config.operatorSecret},signal:AbortSignal.timeout(10000)});if(response.status!==202)throw new Error('Drain request was rejected');console.log('Drain started; readiness is withdrawn and existing calls have the configured grace period.');return;
  }
  if(!process.env.DATABASE_URL)throw new Error('DATABASE_URL required');const pool=new Pool({connectionString:process.env.DATABASE_URL});
  try{
    if(command==='retention'){if(!value('--tenant')&&!args.includes('--all-tenants'))throw new Error('Choose --tenant or --all-tenants');console.log(JSON.stringify(await createRetentionService(pool,{days:Number(value('--days')||process.env.HISTORY_RETENTION_DAYS||90)}).run({tenantId:value('--tenant'),apply:args.includes('--apply')})));}
    else if(command==='erase-tenant'){const tenantId=value('--tenant');if(args.includes('--apply')&&value('--confirm-tenant')!==tenantId)throw new Error('Deletion requires matching --confirm-tenant');console.log(JSON.stringify(await createRetentionService(pool).eraseTenant({tenantId,apply:args.includes('--apply')})));}
    else if(command==='rewrap-webhooks')console.log(JSON.stringify(await createWebhookService(pool,config).rewrap({apply:args.includes('--apply'),tenantId:value('--tenant')})));
    else throw new Error('Use keyring, drain, retention, erase-tenant or rewrap-webhooks');
  }finally{await pool.end();}
}
main().catch(()=>{console.error('Operations command failed; check arguments, private configuration and database access. No secret material is logged.');process.exitCode=1;});
