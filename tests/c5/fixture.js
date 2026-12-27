const path=require('node:path');
const {createLanRelay}=require('../../packages/lan-signaling');
async function main(){
  const relay=createLanRelay({port:5113,allowedOrigins:['http://127.0.0.1:5177']});await relay.listen();
  const {createServer}=await import('vite');
  const web=await createServer({configFile:path.resolve('examples/demo-web/vite.config.js'),root:path.resolve('examples/demo-web'),server:{port:5177,host:'127.0.0.1',strictPort:true},optimizeDeps:{force:true}});await web.listen();
  let stopping=false;async function stop(){if(stopping)return;stopping=true;await web.close();await relay.close();}
  for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>stop().then(()=>process.exit(0)));
}
main().catch(error=>{console.error(error);process.exit(1);});
