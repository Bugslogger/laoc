const {defineConfig}=require('@playwright/test');
module.exports=defineConfig({
  testDir:'./tests/docs',testMatch:'*.spec.js',workers:1,timeout:30000,expect:{timeout:10000},
  outputDir:'.verification/docs-browser-results',reporter:'list',
  use:{baseURL:'http://127.0.0.1:5176',headless:true,screenshot:'only-on-failure'},
  webServer:{command:'npm run docs:preview -- --port 5176',url:'http://127.0.0.1:5176',timeout:30000,reuseExistingServer:false}
});
