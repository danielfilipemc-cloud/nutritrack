import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequestDiagnostics,classifyResolved,diagnosticSignals,latencyBounds} from '../lib/request-diagnostics';
test('Local diagnostics count one result per operation, fixed buckets and no raw data',()=>{
 const d=createRequestDiagnostics();let notified=0;const stop=d.subscribe(()=>{notified++;});
 const a=d.begin();a('resolved',100);a('rejected',300);
 d.begin()('provider-error',251);d.begin()('deadline',8001);d.begin()('cancelled',0);d.begin()('rejected',NaN);
 assert.deepEqual(d.snapshot(),{total:4,outcomes:{resolved:1,'provider-error':1,rejected:0,deadline:1,cancelled:1},buckets:[2,0,1,0,0,0,0,1],saturated:false});
 assert.equal(notified,4);assert.equal(d.snapshot().buckets.length,latencyBounds.length+1);stop();
 const late=d.begin();d.reset();late('resolved',100);assert.equal(d.snapshot().total,0);assert.equal(notified,4);
});
test('SDK result classification does not inspect error messages or payload and never invokes error getters',()=>{
 const sensitive='fixture@example.invalid';
 assert.equal(classifyResolved({data:{email:sensitive},error:null}),'resolved');
 assert.equal(classifyResolved({data:null,error:{message:sensitive}}),'provider-error');
 assert.equal(classifyResolved({data:undefined,get error(){throw Error('must not inspect');}}),'resolved');
 assert.equal(classifyResolved({error:'domain-specific result'}),'resolved');
 assert.equal(classifyResolved(null),'resolved');
});
test('Local review signals exclude cancelled operations from denominator and require a sample',()=>{
 const d=createRequestDiagnostics();
 for(let i=0;i<9;i++)d.begin()('deadline',8000);
 assert.equal(diagnosticSignals(d.snapshot()).review,false);
 d.begin()('resolved',10);d.begin()('cancelled',5);
 assert.deepEqual(diagnosticSignals(d.snapshot()),{attempted:10,failures:9,slow:9,review:true});
 d.reset();for(let i=0;i<20;i++)d.begin()('resolved',50);
 assert.equal(diagnosticSignals(d.snapshot()).review,false);
});
