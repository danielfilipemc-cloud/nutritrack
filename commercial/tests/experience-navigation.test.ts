import test from 'node:test';
import assert from 'node:assert/strict';
import {studentNavigation,commercialNavigation,type StudentArea,type CommercialFlags} from '../lib/experience-navigation';
const A='00000000-0000-0000-0000-000000000010',B='00000000-0000-0000-0000-000000000020';
const flags:CommercialFlags={business:true,finance:true,crm:true,analytics:true,privatePortal:false};
test('Student groups preserve every enabled module exactly once and omit disabled modules and empty groups',()=>{
 const all:StudentArea[]=['today','training','nutrition','plan','shopping','recovery','evolution','progress','connect','checkin'];
 const groups=studentNavigation(all);
 assert.deepEqual(groups.map(g=>g.id),['daily','food','progress']);
 assert.equal(groups.flatMap(g=>g.items).length,10);
 assert.deepEqual(groups.flatMap(g=>g.items.map(i=>i.id)).sort(),all.slice().sort());
 assert.deepEqual(studentNavigation(['training','recovery','evolution']).map(g=>[g.id,g.items.map(i=>i.id)]),[['daily',['training','recovery']],['progress',['evolution']]]);
 assert.deepEqual(studentNavigation([]),[]);
 groups[0].items[0].label='changed';assert.equal(studentNavigation(all)[0].items[0].label,'Hoje');
});
test('Commercial module switcher requires current owner or admin membership, flag prerequisites and valid org',()=>{
 assert.deepEqual(commercialNavigation(flags,'owner',A).map(i=>i.id),['business','finance','crm','analytics']);
 assert.ok(commercialNavigation(flags,'admin',B).every(i=>i.href.endsWith('?org='+B)));
 assert.deepEqual(commercialNavigation({...flags,finance:false},'owner',A).map(i=>i.id),['business','crm']);
 assert.deepEqual(commercialNavigation({...flags,crm:false},'owner',A).map(i=>i.id),['business','finance']);
 assert.deepEqual(commercialNavigation({...flags,analytics:false},'owner',A).map(i=>i.id),['business','finance','crm']);
 for(const [f,role,org] of [[flags,'coach',A],[flags,'student',A],[flags,'owner',''],[flags,'owner','../../'],[flags,'owner','00000000-0000-0000-0000-000000000000'],[{...flags,privatePortal:true},'owner',A],[{...flags,business:false},'owner',A]] as const)assert.deepEqual(commercialNavigation(f,role,org),[]);
});
