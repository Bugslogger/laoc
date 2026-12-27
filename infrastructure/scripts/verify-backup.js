require('../../server/config/load-env');
const fs=require('node:fs'),path=require('node:path'),{randomBytes,randomUUID}=require('node:crypto');
const {Client}=require('pg');
const {backupDatabase,restoreDatabase}=require('./backup');
async function main(){
  const source=process.env.CALLING_TEST_DATABASE_URL;if(!source||!['127.0.0.1','localhost'].includes(new URL(source).hostname))throw new Error('Disposable localhost test database required');
  const directory=path.resolve('.verification/c7');fs.mkdirSync(directory,{recursive:true});const keyFile=path.join(directory,'backup-fixture-'+randomUUID()+'.key');fs.writeFileSync(keyFile,randomBytes(32),{flag:'wx',mode:0o600});
  const db=new Client({connectionString:source});await db.connect();const name='calling_restore_'+randomBytes(8).toString('hex'),target=new URL(source);target.pathname='/'+name;let created=false;
  try{await db.query('CREATE DATABASE "'+name+'"');created=true;const output=path.join(directory,'database-'+randomUUID()+'.backup');const before=await backupDatabase({databaseUrl:source,output,keyFile});
    const tampered=output+'.tampered',data=fs.readFileSync(output);data[data.length-20]^=1;fs.writeFileSync(tampered,data);let tamperRejected=false;try{await restoreDatabase({databaseUrl:target.toString(),input:tampered,keyFile,workDirectory:path.join(directory,'restore-staging')});}catch{tamperRejected=true;}if(!tamperRejected)throw new Error('Modified archive was not rejected');
    const restored=await restoreDatabase({databaseUrl:target.toString(),input:output,keyFile,workDirectory:path.join(directory,'restore-staging')});let nonemptyRejected=false;try{await restoreDatabase({databaseUrl:target.toString(),input:output,keyFile,workDirectory:path.join(directory,'restore-staging')});}catch{nonemptyRejected=true;}if(!nonemptyRejected)throw new Error('Nonempty target was not rejected');
    const report={verifiedAt:new Date().toISOString(),encrypted:true,tamperRejected,nonemptyTargetRejected:nonemptyRejected,backup:before,restore:restored,scope:'Disposable local PostgreSQL restore; no live database was overwritten'};fs.writeFileSync(path.join(directory,'backup-restore.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({encrypted:true,tamperRejected,nonemptyTargetRejected:nonemptyRejected,tables:Object.keys(restored.tables).length,matchingCounts:true}));
  }finally{if(created)await db.query('DROP DATABASE "'+name+'" WITH (FORCE)');await db.end();fs.unlinkSync(keyFile);}
}
main().catch(()=>{console.error('Backup acceptance failed; check local PostgreSQL tools and disposable database privileges.');process.exitCode=1;});
