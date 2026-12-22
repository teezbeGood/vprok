const path=require('node:path');
require('./local-update.cjs')(path.join(__dirname,'../dist/universal'));
