const {resolve}=require('node:path');
const {mkdirSync,chmodSync}=require('node:fs');
const {dirname}=require('node:path');

/** Backend-only SQLite reference store. Keep the file and its WAL/SHM private and backed up. */
function createSqliteMigrationStore({filename}={}) {
  if(typeof filename!=='string'||!filename||filename===':memory:')throw new TypeError('A persistent migration database filename is required');
  const file=resolve(filename);mkdirSync(dirname(file),{recursive:true,mode:0o700});
  const {DatabaseSync}=require('node:sqlite');
  const db=new DatabaseSync(file);
  try{
    if(process.platform!=='win32')chmodSync(file,0o600);
    db.exec(`PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;
      CREATE TABLE IF NOT EXISTS calling_migration_records (
        scope TEXT NOT NULL, bucket TEXT NOT NULL, key TEXT NOT NULL, value TEXT NOT NULL,
        PRIMARY KEY(scope,bucket,key));`);
  }catch(error){db.close();throw error;}
  const read=db.prepare('SELECT value FROM calling_migration_records WHERE scope=? AND bucket=? AND key=?');
  const list=db.prepare('SELECT key,value FROM calling_migration_records WHERE scope=? AND bucket=? ORDER BY key');
  const put=db.prepare('INSERT INTO calling_migration_records(scope,bucket,key,value) VALUES(?,?,?,?) ON CONFLICT(scope,bucket,key) DO UPDATE SET value=excluded.value');
  const remove=db.prepare('DELETE FROM calling_migration_records WHERE scope=? AND bucket=? AND key=?');
  let closed=false,busy=false;
  return Object.freeze({
    transaction(scope,callback){
      if(closed||busy)throw new Error('Migration store is closed or already in a transaction');
      if(typeof scope!=='string'||typeof callback!=='function')throw new TypeError('Scope and transaction callback are required');
      if(callback.constructor.name==='AsyncFunction')throw new TypeError('Migration transactions must be synchronous');
      busy=true;let active=true,began=false;
      const check=()=>{if(!active)throw new Error('Migration transaction has ended');};
      const tx=Object.freeze({
        get(bucket,key){check();const row=read.get(scope,bucket,key);return row?JSON.parse(row.value):null;},
        list(bucket){check();return list.all(scope,bucket).map(row=>({key:row.key,value:JSON.parse(row.value)}));},
        put(bucket,key,value){check();const json=JSON.stringify(value);if(!json||Buffer.byteLength(json)>256*1024)throw new TypeError('Migration record exceeds its size limit');put.run(scope,bucket,key,json);},
        delete(bucket,key){check();remove.run(scope,bucket,key);}
      });
      try{
        db.exec('BEGIN IMMEDIATE');began=true;const result=callback(tx);
        if(result&&typeof result.then==='function'){Promise.resolve(result).catch(()=>{});throw new TypeError('Migration transactions must be synchronous; no network work inside a transaction');}
        db.exec('COMMIT');return result;
      }catch(error){if(began)db.exec('ROLLBACK');throw error;}
      finally{active=false;busy=false;}
    },
    close(){if(busy)throw new Error('Cannot close an active migration transaction');if(!closed){db.close();closed=true;}}
  });
}
module.exports={createSqliteMigrationStore};
