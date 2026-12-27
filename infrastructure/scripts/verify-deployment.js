const fs=require('node:fs'),path=require('node:path'),https=require('node:https');
const {spawn}=require('node:child_process'),{randomBytes}=require('node:crypto');
const {prepare}=require('./deploy-config');
function run(args,{capture=false}={}){return new Promise((resolve,reject)=>{const child=spawn('docker',args,{stdio:['ignore','pipe','pipe']});let output='',errors='';child.stdout.on('data',chunk=>{if(capture)output+=chunk;});child.stderr.on('data',chunk=>{errors+=chunk;});child.on('error',reject);child.on('close',code=>code===0?resolve(output):reject(new Error('Docker command failed: '+errors.slice(-2500))));});}
function get(url){return new Promise((resolve,reject)=>{https.get(url,{rejectUnauthorized:false,lookup(host,options,callback){callback(null,options?.all?[{address:'127.0.0.1',family:4}]:'127.0.0.1',4);}},response=>{response.resume();resolve(response.statusCode);}).on('error',reject);});}
async function main(){
  const suffix=randomBytes(5).toString('hex'),project='calling-c7-'+suffix,directory=path.resolve('.local-secrets/c7-fixture-'+suffix);
  const {origin}=prepare({directory,hostname:'localhost',fixture:true,httpsPort:58443,httpPort:58080,prometheusPort:59090});
  const prefix=['compose','-p',project,'--env-file',path.join(directory,'compose.env'),'-f',path.resolve('infrastructure/docker/compose.yaml')];
  let started=false;
  try{
    await run([...prefix,'config','--quiet']);console.log('Isolated Linux deployment configuration validated.');await run([...prefix,'build','api']);started=true;await run([...prefix,'--profile','monitoring','up','-d','--wait','--wait-timeout','180']);
    await run([...prefix,'exec','-T','proxy','nginx','-t']);let live=0;for(let attempt=0;attempt<30;attempt++){try{live=await get(origin+'/health/live');if(live===200)break;}catch{}await new Promise(resolve=>setTimeout(resolve,200));}const metricsBlocked=await get(origin+'/metrics'),opsBlocked=await get(origin+'/ops/state'),consoleStatus=await get(origin+'/admin/');if(live!==200||metricsBlocked!==404||opsBlocked!==404||consoleStatus!==200)throw new Error('TLS proxy route checks failed');
    const uid=(await run([...prefix,'exec','-T','api','node','-e','process.stdout.write(String(process.getuid()))'],{capture:true})).trim();if(uid==='0')throw new Error('API is running as root');
    await run([...prefix,'exec','-T','api','node','-e',"const fs=require('fs');fetch('http://127.0.0.1:9100/metrics',{headers:{authorization:'Bearer '+fs.readFileSync('/run/secrets/metrics_key','utf8').trim()}}).then(async r=>{const t=await r.text();if(r.status!==200||!t.includes('calling_postgres_up 1')||!t.includes('calling_redis_up 1'))process.exit(1)}).catch(()=>process.exit(1))"]);
    await run([...prefix,'exec','-T','prometheus','promtool','check','config','/etc/prometheus/prometheus.yml']);
    await run([...prefix,'exec','-T','api','node','-e',"require('pg').Pool;const fs=require('fs');const {Client}=require('pg');const c=new Client({connectionString:fs.readFileSync('/run/secrets/database_url','utf8')});c.connect().then(()=>c.query('CREATE TABLE forbidden_test(id int)')).then(()=>process.exit(1)).catch(e=>{if(e.code!=='42501')process.exitCode=1}).finally(()=>c.end())"]);
    const report={verifiedAt:new Date().toISOString(),platform:'Linux containers on Docker Desktop',nodeBase:'node:24-bookworm-slim pinned by digest',project,httpsLoopback:true,certificate:'explicit one-day self-signed loopback fixture; public trust not verified',apiUid:Number(uid),applicationRoleDdlDenied:true,metricsAuthenticated:true,proxyOperationalRoutesBlocked:true,prometheusConfigValid:true,bareMetalLinuxVerified:false,publicTurnVerified:false};fs.mkdirSync(path.resolve('.verification/c7'),{recursive:true});fs.writeFileSync(path.resolve('.verification/c7/deployment.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
  }catch(error){
    const logs=await run([...prefix,'logs','--no-color','api','proxy'],{capture:true}).catch(()=>'');fs.mkdirSync(path.resolve('.verification/c7'),{recursive:true});fs.writeFileSync(path.resolve('.verification/c7/deployment-debug.txt'),logs);throw new Error(error.message+'\nStartup diagnostics: '+logs.slice(-2500));
  }finally{if(started){if(!/^calling-c7-[a-f0-9]{10}$/.test(project))throw new Error('Unexpected cleanup project');await run([...prefix,'--profile','monitoring','down','--volumes','--remove-orphans']);}}
}
main().catch(error=>{console.error(error.message);process.exitCode=1;});
