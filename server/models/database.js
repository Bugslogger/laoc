const callbacks=new WeakMap();
function afterCommit(db,callback){const list=callbacks.get(db);if(!list)throw new Error('Commit observer requires a transaction');list.push(callback);}
async function transaction(pool, operation) {
  const db = await pool.connect();
  callbacks.set(db,[]);
  try {
    await db.query('BEGIN');
    const result = await operation(db);
    await db.query('COMMIT');
    for(const callback of callbacks.get(db)){try{callback();}catch{/* Observability cannot undo a committed transaction. */}}
    return result;
  } catch (error) {
    await db.query('ROLLBACK');
    throw error;
  } finally { callbacks.delete(db);db.release(); }
}
module.exports = { transaction,afterCommit };
