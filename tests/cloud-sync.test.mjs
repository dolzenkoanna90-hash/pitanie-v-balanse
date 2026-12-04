import test from 'node:test';
import assert from 'node:assert/strict';
import {planSync,stable} from '../web/cloud-sync.js';
const p=(revision,localHash,remoteHash,base=null,hasLocal=true)=>
  planSync({remote:{revision},localHash,remoteHash,base,hasLocal});
test('new device and local/remote copies',()=>{
  assert.equal(p(0,'first',null),'push');
  assert.equal(p(0,'first',null,{rev:3,hash:'first'}),'conflict');
  assert.equal(p(1,'first','first'),'match');
  assert.equal(p(2,'one','other'),'conflict');
  assert.equal(p(2,'empty','other',null,false),'pull');
});
test('subsequent updates and races',()=>{
  assert.equal(p(2,'one','other',{rev:1,hash:'one'}),'pull');
  assert.equal(p(1,'changed','one',{rev:1,hash:'one'}),'push');
  assert.equal(p(2,'changed','other',{rev:1,hash:'one'}),'conflict');
  assert.equal(stable({z:1,a:{m:2,b:5}}),stable({a:{b:5,m:2},z:1}));
});
