import test from 'node:test';
import assert from 'node:assert/strict';
import {capacityScenario,type CapacityInput} from '../lib/capacity-scenario';
const input:CapacityInput={students:100,days:30,dailyApiReads:15,avgReadBytes:10000,photosPerStudent:12,photoBytes:153600,photoViews:2,existingDbBytes:100000000,otherMonthlyEgressBytes:0,dbLimitBytes:500000000,egressLimitBytes:5000000000,indexAndRowMultiplier:1.25,headroom:.7};
test('Capacity scenarios expose raw photo payload, base64 egress and reserved headroom',()=>{
 const p=capacityScenario(input);
 assert.equal(p.photoPayload,184320000);assert.equal(p.photoDbEstimate,230400000);
 assert.equal(p.databaseBytes,330400000);assert.equal(p.readEgressBytes,450000000);
 assert.equal(p.photoEgressBytes,491520000);assert.equal(p.egressBytes,941520000);
 assert.equal(p.databaseHeadroomLimit,350000000);assert.equal(p.egressHeadroomLimit,3500000000);
 assert.equal(p.databaseWithinBudget,true);assert.equal(p.egressWithinBudget,true);
 assert.equal(capacityScenario({...input,students:200}).databaseWithinBudget,false);
 assert.equal(capacityScenario({...input,students:1000}).egressWithinBudget,false);
});
test('Capacity scenarios reject invalid input and unsafe arithmetic',()=>{
 for(const bad of [{...input,students:-1},{...input,days:32},{...input,photoBytes:153601},{...input,photoViews:1.5},{...input,headroom:0},{...input,indexAndRowMultiplier:NaN},{...input,egressLimitBytes:0},{...input,existingDbBytes:Number.MAX_SAFE_INTEGER}])assert.throws(()=>capacityScenario(bad));
});
