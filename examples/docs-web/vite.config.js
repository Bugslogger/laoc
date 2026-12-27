import {defineConfig} from 'vite';
import {fileURLToPath} from 'node:url';

export default defineConfig({
  root:fileURLToPath(new URL('.',import.meta.url)),
  base:process.env.DOCS_BASE_PATH||'./',
  server:{host:'127.0.0.1',port:Number(process.env.DOCS_PORT||5175),strictPort:true},
  preview:{host:'127.0.0.1',port:Number(process.env.DOCS_PORT||5175),strictPort:true},
  build:{outDir:'dist',emptyOutDir:true}
});
