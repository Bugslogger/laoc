const path = require("node:path");
const { loadEnvFile } = require("node:process");

// Load the project configuration independently of the caller's working directory.
// Existing process environment variables take precedence over .env values.
try {
  loadEnvFile(path.resolve(__dirname, "../../.env"));
} catch (error) {
  if (error.code !== "ENOENT") throw error;
}
for(const name of ['DATABASE_URL','REDIS_URL'])if(process.env[name+'_FILE'])process.env[name]=require('node:fs').readFileSync(process.env[name+'_FILE'],'utf8').trim();
