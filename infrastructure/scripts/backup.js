const fs=require('node:fs'),path=require('node:path');
const {spawn}=require('node:child_process');
const {randomBytes,createCipheriv,createDecipheriv}=require('node:crypto');
const {pipeline}=require('node:stream/promises');
const {Client}=require('pg');
const MAGIC=Buffer.from('CALLING-BACKUP-1\n');
function pgTool(name){if(process.env.PG_BIN_DIR)return path.join(process.env.PG_BIN_DIR,name+(process.platform==='win32'?'.exe':''));if(process.platform==='win32'){const folder=path.join(process.env.ProgramFiles||'C:/Program Files','PostgreSQL');const version=fs.readdirSync(folder).filter(value=>/^\d+$/.test(value)).sort((a,b)=>Number(b)-Number(a))[0];return path.join(folder,version,'bin',name+'.exe');}return name;}
function pgEnv(databaseUrl){const url=new URL(databaseUrl);if(!['postgres:','postgresql:'].includes(url.protocol))throw new Error('PostgreSQL URL required');return {...process.env,PGHOST:url.hostname,PGPORT:url.port||'5432',PGDATABASE:decodeURIComponent(url.pathname.slice(1)),PGUSER:decodeURIComponent(url.username),PGPASSWORD:decodeURIComponent(url.password),PGSSLMODE:url.searchParams.get('sslmode')||(['127.0.0.1','localhost'].includes(url.hostname)?'prefer':'verify-full')};}
function child(name,args,databaseUrl){const process=spawn(pgTool(name),args,{env:pgEnv(databaseUrl),stdio:['ignore','pipe','pipe']});process.stderr.resume();const done=new Promise((resolve,reject)=>{process.on('error',reject);process.on('close',code=>code===0?resolve():reject(new Error(name+' failed')));});done.catch(()=>{});return {process,done};}
const quote=value=>'"'+value.replaceAll('"','""')+'"';
async function inventory(db){const tables=(await db.query("SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename")).rows;const counts={};for(const {tablename}of tables)counts[tablename]=Number((await db.query('SELECT count(*) AS count FROM public.'+quote(tablename))).rows[0].count);return counts;}
function keyBytes(filename){const key=fs.readFileSync(filename);if(key.length!==32)throw new Error('Backup key must contain exactly 32 random binary bytes');return key;}
async function backupDatabase({databaseUrl,output,keyFile}){
  const key=keyBytes(keyFile),db=new Client({connectionString:databaseUrl});await db.connect();let owned=false;
  try{
    await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');const snapshot=(await db.query('SELECT pg_export_snapshot() AS snapshot')).rows[0].snapshot;
    const source=new URL(databaseUrl),manifest={version:1,createdAt:new Date().toISOString(),source:{host:source.hostname,port:source.port||'5432',database:source.pathname},tables:await inventory(db)};
    const encoded=Buffer.from(JSON.stringify(manifest)),length=Buffer.alloc(4);length.writeUInt32BE(encoded.length);
    const fd=fs.openSync(output,'wx',0o600);owned=true;const target=fs.createWriteStream(output,{fd,autoClose:true});const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv);cipher.setAAD(MAGIC);target.write(Buffer.concat([MAGIC,iv]));cipher.write(Buffer.concat([length,encoded]));
    const dump=child('pg_dump',['--format=custom','--no-owner','--no-acl','--snapshot='+snapshot],databaseUrl);
    try{await Promise.all([pipeline(dump.process.stdout,cipher,target),dump.done]);}catch(error){dump.process.kill();throw error;}
    fs.appendFileSync(output,cipher.getAuthTag());const sync=fs.openSync(output,'r+');fs.fsyncSync(sync);fs.closeSync(sync);await db.query('COMMIT');return {createdAt:manifest.createdAt,tables:manifest.tables,bytes:fs.statSync(output).size,encrypted:true};
  }catch(error){await db.query('ROLLBACK').catch(()=>{});if(owned)fs.unlinkSync(output);throw error;}finally{await db.end();}
}
async function restoreDatabase({databaseUrl,input,keyFile,workDirectory}){
  const key=keyBytes(keyFile),size=fs.statSync(input).size,head=Buffer.alloc(MAGIC.length+12);if(size<head.length+20)throw new Error('Invalid authenticated backup');const fd=fs.openSync(input,'r');fs.readSync(fd,head,0,head.length,0);const tag=Buffer.alloc(16);fs.readSync(fd,tag,0,16,size-16);fs.closeSync(fd);if(!head.subarray(0,MAGIC.length).equals(MAGIC))throw new Error('Invalid authenticated backup');
  fs.mkdirSync(workDirectory,{recursive:true,mode:0o700});const temporary=path.join(workDirectory,'restore-'+randomBytes(16).toString('hex')+'.tmp');
  try{
    const decipher=createDecipheriv('aes-256-gcm',key,head.subarray(MAGIC.length));decipher.setAAD(MAGIC);decipher.setAuthTag(tag);
    // Authentication completes before any database connection or pg_restore execution.
    await pipeline(fs.createReadStream(input,{start:head.length,end:size-17}),decipher,fs.createWriteStream(temporary,{flags:'wx',mode:0o600}));
    const handle=fs.openSync(temporary,'r'),length=Buffer.alloc(4);fs.readSync(handle,length,0,4,0);const jsonLength=length.readUInt32BE();if(jsonLength>1048576||jsonLength<1){fs.closeSync(handle);throw new Error('Invalid manifest length');}const json=Buffer.alloc(jsonLength);fs.readSync(handle,json,0,jsonLength,4);fs.closeSync(handle);const manifest=JSON.parse(json.toString());
    const target=new URL(databaseUrl);if(target.hostname===manifest.source.host&&(target.port||'5432')===manifest.source.port&&target.pathname===manifest.source.database)throw new Error('Restore target must differ from source');
    const db=new Client({connectionString:databaseUrl});await db.connect();
    try{
      if((await db.query("SELECT 1 FROM pg_tables WHERE schemaname='public' LIMIT 1")).rowCount)throw new Error('Restore target must be an empty database');
      const dump=temporary+'.dump';await pipeline(fs.createReadStream(temporary,{start:jsonLength+4}),fs.createWriteStream(dump,{flags:'wx',mode:0o600}));
      try{const operation=child('pg_restore',['--no-owner','--no-acl','--exit-on-error','--dbname='+decodeURIComponent(target.pathname.slice(1)),dump],databaseUrl);operation.process.stdout.resume();await operation.done;}finally{fs.unlinkSync(dump);}
      const actual=await inventory(db);if(JSON.stringify(actual)!==JSON.stringify(manifest.tables))throw new Error('Restore inventory mismatch');return {restored:true,tables:actual,sourceCreatedAt:manifest.createdAt};
    }finally{await db.end();}
  }finally{if(fs.existsSync(temporary))fs.unlinkSync(temporary);}
}
if(require.main===module){require('../../server/config/load-env');const args=process.argv.slice(2),value=name=>args.includes(name)?args[args.indexOf(name)+1]:undefined;const keyFile=process.env.BACKUP_ENCRYPTION_KEY_PATH;const action=args[0];(async()=>{if(!keyFile)throw new Error('Backup key path required');if(action==='create')return backupDatabase({databaseUrl:process.env.DATABASE_URL,output:value('--output'),keyFile});if(action==='restore'&&args.includes('--confirm-empty'))return restoreDatabase({databaseUrl:process.env.RESTORE_DATABASE_URL,input:value('--input'),keyFile,workDirectory:path.resolve('.verification/restore-staging')});throw new Error('Use create --output or restore --input --confirm-empty with RESTORE_DATABASE_URL');})().then(result=>console.log(JSON.stringify(result))).catch(()=>{console.error('Backup/restore failed; authentication, explicit empty target and matching PostgreSQL tools are required.');process.exitCode=1;});}
module.exports={backupDatabase,restoreDatabase,inventory,pgEnv};
