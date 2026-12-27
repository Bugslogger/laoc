const fs=require('node:fs'),path=require('node:path');
const {spawnSync,execFileSync}=require('node:child_process');
const root=path.resolve(__dirname,'../..'),directory=path.join(root,'.verification/c7');
function npm(args){const result=spawnSync(process.execPath,[process.env.npm_execpath,...args],{cwd:root,encoding:'utf8',maxBuffer:30*1024*1024});return result;}
function report(){
  fs.mkdirSync(directory,{recursive:true});
  const audit=npm(['audit','--omit=dev','--json']);let parsed;try{parsed=JSON.parse(audit.stdout);}catch{throw new Error('Audit registry unavailable; no clean audit claimed');}if(!parsed.metadata?.vulnerabilities)throw new Error('Audit did not return vulnerability metadata');fs.writeFileSync(path.join(directory,'audit.json'),JSON.stringify(parsed,null,2));
  const sbom=npm(['sbom','--sbom-format','cyclonedx','--omit=dev']);if(sbom.status!==0)throw new Error('SBOM generation failed');fs.writeFileSync(path.join(directory,'sbom.cdx.json'),sbom.stdout);
  const lock=JSON.parse(fs.readFileSync(path.join(root,'package-lock.json'))),licenses={};const unknown=[];
  for(const [name,entry]of Object.entries(lock.packages)){if(!name.startsWith('node_modules/')||entry.dev)continue;let resolved=entry.link?lock.packages[entry.resolved]:entry;if(entry.link){const manifest=path.resolve(root,entry.resolved,'package.json');if(manifest.startsWith(root+path.sep)&&fs.existsSync(manifest))resolved={...resolved,...JSON.parse(fs.readFileSync(manifest,'utf8'))};}const license=resolved?.license||(resolved?.private?'PRIVATE WORKSPACE':'UNDECLARED');licenses[license]=(licenses[license]||0)+1;if(license==='UNDECLARED'||/GPL|AGPL|SEE LICENSE/.test(license))unknown.push({package:name,version:resolved?.version,license});}
  fs.writeFileSync(path.join(directory,'licenses.json'),JSON.stringify({generatedAt:new Date().toISOString(),inventory:licenses,manualReview:unknown,legalReview:'not performed; manifest inventory is not a legal clearance'},null,2));
  const names=execFileSync('git',['ls-files','--cached','--others','--exclude-standard','-z'],{cwd:root,encoding:'utf8'}).split('\0').filter(Boolean),findings=[];
  const patterns=[/ck_[a-f0-9-]{36}_[A-Za-z0-9_-]{43}/g,/whsec_[A-Za-z0-9_-]{43}/g,/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/g,/(?:postgres(?:ql)?|rediss?):\/\/[^\s/:]+:[^\s@]+@/g];
  for(const name of names){const file=path.join(root,name);if(!fs.existsSync(file)||fs.statSync(file).size>2*1024*1024||!fs.statSync(file).isFile())continue;const content=fs.readFileSync(file,'utf8');for(const pattern of patterns){for(const match of content.matchAll(pattern)){const value=match[0];if(/<|>|example|placeholder|ci_disposable_only|test-only/.test(value))continue;findings.push({file:name,line:content.slice(0,match.index).split('\n').length,kind:pattern===patterns[2]?'private-key':'credential-pattern'});}}}
  const scan={generatedAt:new Date().toISOString(),scope:'Git tracked and unignored source; private ignored runtime secrets excluded',findings};fs.writeFileSync(path.join(directory,'secret-scan.json'),JSON.stringify(scan,null,2));
  const failures=parsed.metadata.vulnerabilities.moderate+parsed.metadata.vulnerabilities.high+parsed.metadata.vulnerabilities.critical;
  const summary={audit:parsed.metadata.vulnerabilities,sourceSecretFindings:findings.length,licenseManualReviewItems:unknown.length,sbom:true,independentReview:false};fs.writeFileSync(path.join(directory,'security-summary.json'),JSON.stringify(summary,null,2));console.log(JSON.stringify(summary));if(failures||findings.length)process.exitCode=1;
}
try{report();}catch(error){console.error(error.message);process.exitCode=1;}
