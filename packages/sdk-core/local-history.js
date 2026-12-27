const {CallingError,immutable}=require('./errors');

// Whitelist metadata: descriptions, addresses, credentials and media never enter storage.
function historyRecord(snapshot) {
  return immutable({id:snapshot.id,mode:'local',topology:'p2p',kind:snapshot.kind,state:snapshot.state,revision:snapshot.revision,
    initiatorId:snapshot.initiatorId,createdAt:snapshot.createdAt,answeredAt:snapshot.answeredAt||null,endedAt:snapshot.endedAt||null,
    endReason:snapshot.endReason||null,participants:snapshot.participants.map(({userId,deviceId,role,state})=>({userId,deviceId,role,state}))});
}
function createMemoryLocalHistory({maxRecords=500}={}) {
  if(!Number.isInteger(maxRecords)||maxRecords<1||maxRecords>5000)throw new CallingError('INVALID_CONFIGURATION','History limit must be between 1 and 5000');
  const records=new Map();
  return {async put(snapshot){records.set(snapshot.id,historyRecord(snapshot));while(records.size>maxRecords)records.delete(records.keys().next().value);},
    async list(){return [...records.values()].reverse();},async clear(){records.clear();}};
}
async function createSqliteLocalHistory({database,namespace,userId}={}) {
  if(!namespace||!userId||!database?.execute||!database?.query)throw new CallingError('INVALID_CONFIGURATION','SQLite execute/query adapter, namespace and user are required');
  namespace=JSON.stringify([namespace,userId]);
  await database.execute('CREATE TABLE IF NOT EXISTS calling_local_history (namespace TEXT NOT NULL, id TEXT NOT NULL, created_at TEXT NOT NULL, metadata TEXT NOT NULL, PRIMARY KEY(namespace,id))',[]);
  return {async put(snapshot){const record=historyRecord(snapshot);await database.execute('INSERT INTO calling_local_history(namespace,id,created_at,metadata) VALUES(?,?,?,?) ON CONFLICT(namespace,id) DO UPDATE SET metadata=excluded.metadata',[namespace,record.id,record.createdAt,JSON.stringify(record)]);},
    async list(){const rows=await database.query('SELECT metadata FROM calling_local_history WHERE namespace=? ORDER BY created_at DESC LIMIT 500',[namespace]);return rows.map(row=>historyRecord(JSON.parse(row.metadata)));},
    async clear(){await database.execute('DELETE FROM calling_local_history WHERE namespace=?',[namespace]);}};
}
module.exports={historyRecord,createMemoryLocalHistory,createSqliteLocalHistory};
