require('../../server/config/load-env');
const fs=require('node:fs'),path=require('node:path'),{Pool}=require('pg');
module.exports=async()=>{
  const file=path.resolve('.verification/c6-browser-fixture.json');if(!fs.existsSync(file))return;
  const fixture=JSON.parse(fs.readFileSync(file,'utf8')),tenantId=fixture.owner?.tenantId;
  if(!/^[a-f0-9-]{36}$/i.test(tenantId)||!process.env.CALLING_TEST_DATABASE_URL)throw new Error('Cannot safely identify C6 fixture tenant');
  const pool=new Pool({connectionString:process.env.CALLING_TEST_DATABASE_URL});try{for(const table of ['application_api_keys','webhook_subscriptions','applications','tenants'])await pool.query(`DELETE FROM ${table} WHERE ${table==='tenants'?'id':'tenant_id'}=$1`,[tenantId]);fs.unlinkSync(file);}finally{await pool.end();}
};
