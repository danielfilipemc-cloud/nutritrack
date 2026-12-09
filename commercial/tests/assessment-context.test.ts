import test from 'node:test';
import assert from 'node:assert/strict';
import {id} from './foundation-fixture';
import {assessmentIndices,parseAssessmentContext,bindAssessmentContext,prepareAssessmentContext,assessmentComparison,assessmentObjectiveReview,type AssessmentRow,type AssessmentContextV1} from '../lib/assessment-context';
const scope={organizationId:id(10),clientId:id(100)},today='2026-12-09';
const parent=(n=920,day='2026-12-01',weight_kg=80):AssessmentRow=>({id:id(n),organization_id:scope.organizationId,client_id:scope.clientId,assessed_on:day,revision:1,superseded_at:null,weight_kg,height_cm:180,waist_cm:90});
const protocol={device:'Equipamento A',protocol:'Protocolo A v1',conditions:'followed' as const};
function body(p=parent()):AssessmentContextV1{return {contractVersion:1,scope,assessmentId:p.id,assessmentRevision:p.revision,day:p.assessed_on,values:{weight_kg:p.weight_kg,height_cm:p.height_cm,waist_cm:p.waist_cm},methods:{weight_kg:{...protocol,method:'scale'},height_cm:{...protocol,method:'stadiometer'},waist_cm:{...protocol,method:'waist-midpoint'}},composition:{...protocol,method:'bia',bodyFatPct:24.5,fatMassKg:19.6,fatFreeMassKg:60.4,leanSoftTissueKg:null},revision:1};}
test('assessment indices use same record only and never infer missing values',()=>{
 assert.deepEqual(assessmentIndices({weight_kg:80,height_cm:180,waist_cm:90}),{bmi:24.69,waistHeightRatio:.5});
 assert.deepEqual(assessmentIndices({weight_kg:80,height_cm:null,waist_cm:90}),{bmi:null,waistHeightRatio:null});
 assert.throws(()=>assessmentIndices({weight_kg:0,height_cm:180,waist_cm:90}));
});
test('context binds exact current assessment and explicit methods; visibility revision is not a changed measurement',()=>{
 const p=parent(),r=body(p);assert.deepEqual(bindAssessmentContext(r,p,scope,today),r);
 assert.deepEqual(bindAssessmentContext(r,{...p,revision:2},scope,today),r);
 assert.throws(()=>prepareAssessmentContext({requestId:id(950),expectedRevision:0,context:r},{...p,revision:2},scope,today));
 assert.equal(prepareAssessmentContext({requestId:id(950),expectedRevision:0,context:r},p,scope,today).context.revision,1);
 for(const changed of [{...p,weight_kg:81},{...p,client_id:id(101)},{...p,superseded_at:'corrected'}])assert.throws(()=>bindAssessmentContext(r,changed,scope,today));
 assert.throws(()=>parseAssessmentContext({...r,methods:{...r.methods,weight_kg:{...protocol,method:'waist-midpoint'}}},scope,today));
 assert.throws(()=>parseAssessmentContext({...r,composition:{...r.composition,leanSoftTissueKg:55}},scope,today));
 assert.throws(()=>parseAssessmentContext({...r,composition:{...r.composition,method:'dxa'}},scope,today));
});
const evidence=(context:AssessmentContextV1)=>({context,parent:{id:context.assessmentId,organization_id:scope.organizationId,client_id:scope.clientId,assessed_on:context.day,revision:context.assessmentRevision,superseded_at:null,...context.values}});
const compare=(a:AssessmentContextV1,b:AssessmentContextV1,metric:Parameters<typeof assessmentComparison>[2])=>assessmentComparison(evidence(a),evidence(b),metric,scope,today);
test('longitudinal differences require distinct days and exact declared protocol; BIA and DXA never merged',()=>{
 const a=body(),b=body(parent(921,'2026-12-09',78));b.composition!.bodyFatPct=23;
 assert.deepEqual(compare(a,b,'weight_kg'),{status:'recorded-difference',delta:-2,earlier:80,later:78,unit:'kg'});
 assert.equal(compare(a,b,'bodyFatPct').delta,-1.5);
 assert.equal(compare(a,{...b,day:a.day},'weight_kg').status,'not-distinct-days');
 assert.equal(compare(a,{...b,methods:{...b.methods,weight_kg:null}},'weight_kg').status,'protocol-not-confirmed');
 assert.equal(compare(a,{...b,composition:{...b.composition!,method:'dxa',fatFreeMassKg:null,leanSoftTissueKg:55}},'bodyFatPct').delta,null);
 b.composition!.conditions='different';assert.equal(compare(a,b,'bodyFatPct').delta,null);
 b.methods.weight_kg!.device='Balança B';assert.equal(compare(a,b,'weight_kg').delta,null);
});
test('objective review requires explicit existing revision and comparable evidence; does not complete goal',()=>{
 const goal={id:id(951),organization_id:scope.organizationId,client_id:scope.clientId,state:'active' as const,revision:2};
 const target={objectiveId:goal.id,objectiveRevision:2,metric:'weight_kg' as const,value:78,direction:'at-most' as const};
 const a=body(),b=body(parent(922,today,78));
 const result=assessmentObjectiveReview(goal,target,evidence(a),evidence(b),scope,today);assert.equal(result.status,'review-only');assert.equal(result.status==='review-only'&&result.observedMeetsReference,true);assert.equal(goal.state,'active');
 assert.throws(()=>assessmentObjectiveReview(goal,{...target,objectiveRevision:1},evidence(a),evidence(b),scope,today));
 assert.throws(()=>assessmentObjectiveReview({...goal,client_id:id(101)},target,evidence(a),evidence(b),scope,today));
 assert.equal(assessmentObjectiveReview(goal,target,evidence(a),evidence({...b,methods:{...b.methods,weight_kg:null}}),scope,today).status,'insufficient-comparable-data');
});

test('comparison refuses superseded or mismatched independently supplied parent evidence',()=>{
 const a=evidence(body()),b=evidence(body(parent(923,today,78)));
 assert.throws(()=>assessmentComparison({...a,parent:{...a.parent,superseded_at:'corrected'}},b,'weight_kg',scope,today));
 assert.throws(()=>assessmentComparison(a,{...b,parent:{...b.parent,weight_kg:79}},'weight_kg',scope,today));
});
