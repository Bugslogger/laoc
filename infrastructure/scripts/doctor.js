require('../../server/config/load-env');
const fs=require('node:fs'),path=require('node:path');
const {runtimeConfig}=require('../../server/config/runtime');
async function doctor({publicUrl=process.env.PUBLIC_BASE_URL,reviewFile=process.env.RELEASE_REVIEW_FILE}={}){
  const checks=[];const check=(name,passed,detail)=>checks.push({name,passed:!!passed,detail});let config;
  try{config=runtimeConfig();check('configuration',true,'Configuration parsed without disclosing secret values');}catch{check('configuration',false,'Resolve private key, origin, TURN and production settings');}
  const [major,minor]=process.versions.node.split('.').map(Number);check('node-engine',major===24||major===22&&minor>=13,'Production baseline is Node 22.13+ or 24 within the declared range');
  check('production-mode',process.env.NODE_ENV==='production','Development execution is not production acceptance');
  check('private-operations-auth',config?.metricsSecret?.length>=32&&config?.operatorSecret?.length>=32,'Separate metrics/operator tokens are required');
  check('retention-policy',Number(process.env.HISTORY_RETENTION_DAYS)>=7&&Number(process.env.HISTORY_RETENTION_DAYS)<=3650,'Choose and operationalize an explicit 7..3650 day policy');
  if(publicUrl){try{const url=new URL(publicUrl);if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash)throw new Error();for(const [route,status]of [['/health/live',200],['/metrics',404],['/ops/state',404]]){const response=await fetch(url.origin+route,{redirect:'error',signal:AbortSignal.timeout(10000)});check('public-route-'+route,response.status===status,'Trusted public TLS with expected status '+status);}}catch{check('public-tls',false,'A publicly trusted HTTPS endpoint is required; no certificate bypass is used');}}else check('public-tls',false,'No PUBLIC_BASE_URL supplied');
  for(const name of ['security-summary.json','backup-restore.json','load-report.json','deployment.json','process.json'])check('evidence-'+name,fs.existsSync(path.resolve('.verification/c7',name)),'Local artifact must also be reviewed for scope and limits');
  let review={};if(reviewFile)try{review=JSON.parse(fs.readFileSync(reviewFile,'utf8'));}catch{}
  for(const name of ['independentSecurityReview','licenseAndAttributionReview','linuxWithoutDockerDeployment','publicTurnSeparateNetworks','thirtyMinuteMediaSoak','groupReleaseGate']){const item=review[name];check('owner-evidence-'+name,item?.accepted===true&&typeof item.reference==='string'&&item.reference.length>5&&Number.isFinite(Date.parse(item.reviewedAt)),'Explicit owner-reviewed external evidence required; this script cannot perform that review');}
  const report={generatedAt:new Date().toISOString(),readyForOwnerDecision:checks.every(item=>item.passed),checks,scope:'Configuration/evidence gate only; no production certification or C8 integration approval'};fs.mkdirSync(path.resolve('.verification/c7'),{recursive:true});fs.writeFileSync(path.resolve('.verification/c7/readiness.json'),JSON.stringify(report,null,2));return report;
}
if(require.main===module)doctor().then(report=>{console.log(JSON.stringify({readyForOwnerDecision:report.readyForOwnerDecision,pending:report.checks.filter(check=>!check.passed).map(check=>check.name)}));if(!report.readyForOwnerDecision)process.exitCode=1;}).catch(()=>{console.error('Readiness check failed');process.exitCode=1;});
module.exports={doctor};
