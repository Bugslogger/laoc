require('../config/load-env');
const fs=require('node:fs');
const {Pool}=require('pg');
const {createCustomerAdmin}=require('../services/admin.service');
async function main(){
  const args=process.argv.slice(2),value=name=>args[args.indexOf(name)+1];
  if(!args.includes('--email')||!args.includes('--password-file')||!process.env.DATABASE_URL)throw new Error('Set DATABASE_URL and pass --email and --password-file (optional --tenant and --role)');
  const password=fs.readFileSync(value('--password-file'),'utf8').replace(/\r?\n$/,'');
  const pool=new Pool({connectionString:process.env.DATABASE_URL});try{const admin=await createCustomerAdmin(pool,{email:value('--email'),password,tenantId:args.includes('--tenant')?value('--tenant'):undefined,role:args.includes('--role')?value('--role'):'owner'});console.log(JSON.stringify(admin));}finally{await pool.end();}
}
main().catch(error=>{console.error(error.message);process.exitCode=1;});
