const {defineConfig}=require('@playwright/test');
module.exports=defineConfig({testDir:'./tests/c5',testMatch:'*.spec.js',workers:1,timeout:60000,expect:{timeout:15000},
  outputDir:'.verification/c5-browser-results',reporter:[['list'],['json',{outputFile:'.verification/c5-browser-results.json'}]],
  use:{baseURL:'http://127.0.0.1:5177',headless:true,actionTimeout:10000,navigationTimeout:10000,permissions:['camera','microphone'],launchOptions:{args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--autoplay-policy=no-user-gesture-required']},screenshot:'only-on-failure'},
  webServer:{command:'node tests/c5/fixture.js',url:'http://127.0.0.1:5177',timeout:60000,reuseExistingServer:false}});
