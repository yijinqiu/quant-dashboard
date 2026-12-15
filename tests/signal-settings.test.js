import test from 'node:test';
import assert from 'node:assert/strict';
import {freshData,mergeAccountData,validAccountData} from '../shared/account-data.js';

test('Old backups remain valid; absent buy pause defaults safely through merge',()=>{
 const legacy=freshData(); delete legacy.settings.pauseBuys;
 assert.ok(validAccountData(legacy));
 const merged=mergeAccountData(legacy,structuredClone(legacy),structuredClone(legacy));
 assert.equal(merged.data.settings.pauseBuys,true);
 assert.deepEqual(merged.conflicts,[]);
 assert.deepEqual(merged.data.holdings,legacy.holdings);
});
test('Buy-pause preference persists across independent edits and sync conflicts',()=>{
 const base=freshData(), local=structuredClone(base), remote=structuredClone(base);
 local.settings.pauseBuys=false; remote.settings.concentration=25;
 const merged=mergeAccountData(base,local,remote);
 assert.equal(merged.data.settings.pauseBuys,false);
 assert.equal(merged.data.settings.concentration,25);
 assert.deepEqual(merged.conflicts,[]);
 assert.ok(validAccountData(merged.data));
 const legacy=structuredClone(base);delete legacy.settings.pauseBuys;
 assert.equal(mergeAccountData(legacy,local,legacy).data.settings.pauseBuys,false);
});
test('Malformed risk preferences are rejected rather than truthily coercing user input',()=>{
 for(const value of ['false',0,null,{}]){
  const data=freshData();data.settings.pauseBuys=value;assert.equal(validAccountData(data),false);
 }
});
