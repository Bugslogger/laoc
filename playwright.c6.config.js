const {defineConfig}=require('@playwright/test');
module.exports=defineConfig({testDir:'./tests/c6',testMatch:'*.spec.js',workers:1,timeout:30000,expect:{timeout:10000},
  globalTeardown:'./tests/c6/cleanup.js',
  outputDir:'.verification/c6-browser-results',reporter:[['list'],['json',{outputFile:'.verification/c6-browser-results.json'}]],
  use:{baseURL:'http://127.0.0.1:5190',headless:true,screenshot:'only-on-failure'},webServer:{command:'node tests/c6/fixture.js',url:'http://127.0.0.1:5190/health/live',timeout:30000,reuseExistingServer:false}});
