import test from 'node:test';
import assert from 'node:assert/strict';
import {projectProcessInfo,projectGpuInfo} from './cdp-diagnostics-projection.mjs';
test('aggregate roles, cumulative CPU, no PID or opaque data',()=>{
 const r=projectProcessInfo({result:{processInfo:[{id:123,type:'renderer',cpuTime:3,secret:'private'},{id:456,type:'renderer',cpuTime:2},{type:'https://private.example',cpuTime:1}]}});
 assert.equal(r.status,'complete');assert.equal(r.byRole.renderer.cumulativeCpuSeconds,5);assert.equal(r.byRole.other.count,1);assert(!JSON.stringify(r).includes('private'));assert(!JSON.stringify(r).includes('123'));assert.equal(r.executionAuthorized,false);
});
test('invalid CPU records and unknown roles',()=>{const r=projectProcessInfo({result:{processInfo:[{type:'GPU',cpuTime:-1},{type:'GPU',cpuTime:2}]}});assert.equal(r.status,'partial');assert.equal(r.omitted,1);});
test('process response bound',()=>{const r=projectProcessInfo({result:{processInfo:Array.from({length:513},()=>({type:'browser',cpuTime:1}))}});assert.equal(r.accepted,512);assert.equal(r.omitted,1);});
test('error and empty responses',()=>{assert.equal(projectProcessInfo({error:{message:'private'}}).status,'unavailable');assert.equal(projectProcessInfo({result:{processInfo:[]}}).status,'no_data');});
test('GPU status allowlist and no hardware identifiers',()=>{const r=projectGpuInfo({result:{gpu:{devices:[{vendorString:'PRIVATE',deviceId:123}],featureStatus:{webgl:'enabled',webgpu:'private-value',extra:'PRIVATE'},auxAttributes:{secret:'PRIVATE'}}}});assert.equal(r.status,'partial');assert.deepEqual(r.features,{webgl:'enabled'});assert.equal(r.deviceCount,1);assert.equal(r.gpuUtilizationVerified,false);assert(!JSON.stringify(r).toLowerCase().includes('private'));});
test('GPU malformed reply',()=>{assert.equal(projectGpuInfo({result:{gpu:{devices:[]}}}).status,'unavailable');});
