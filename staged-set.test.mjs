import {test} from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {stagedSet} from './staged-set.mjs';
const cli=process.env.TEST_NPM_CLI;
function fixture(t, data={name:'staged-fixture',version:'1.0.0',description:'x'.repeat(5000)}) {
 const cwd=fs.mkdtempSync(path.join(process.cwd(),'.fixture-'));
 t.after(()=>fs.rmSync(cwd,{recursive:true,force:true}));
 const target=path.join(cwd,'package.json');
 const original=JSON.stringify(data,null,2)+'\n';
 fs.writeFileSync(target,original);
 return {cwd,target,original};
}
test('updates JSON through real npm', {skip:!cli}, t=>{
 const {cwd,target}=fixture(t);
 assert(stagedSet({cwd,npmCli:cli,edits:['private=true'],json:true}));
 assert.equal(JSON.parse(fs.readFileSync(target)).private,true);
 assert.deepEqual(fs.readdirSync(cwd),['package.json']);
});
test('a partial write followed by failure preserves the original',t=>{
 const {cwd,target,original}=fixture(t);
 assert.throws(()=>stagedSet({cwd,npmCli:'unused',edits:['license=MIT'],run:(_,__,options)=>{
  fs.writeFileSync(path.join(options.cwd,'package.json'),original.slice(0,4096));
  return {status:229};
 }}),/npm did not complete/);
 assert.equal(fs.readFileSync(target,'utf8'),original);
 assert.deepEqual(fs.readdirSync(cwd),['package.json']);
});
test('malformed candidate is rejected even on successful exit',t=>{
 const {cwd,target,original}=fixture(t);
 assert.throws(()=>stagedSet({cwd,npmCli:'unused',edits:['license=MIT'],run:(_,__,options)=>{
  fs.writeFileSync(path.join(options.cwd,'package.json'),'{');return {status:0};
 }}),SyntaxError);
 assert.equal(fs.readFileSync(target,'utf8'),original);
});
test('detects changes by another editor before replacement',t=>{
 const {cwd,target}=fixture(t);
 assert.throws(()=>stagedSet({cwd,npmCli:'unused',edits:['license=MIT'],run:(_,__,options)=>{
  fs.writeFileSync(path.join(options.cwd,'package.json'),'{"license":"MIT"}');
  fs.writeFileSync(target,'{"keep":true}');return {status:0};
 }}),/Manifest changed/);
 assert.equal(fs.readFileSync(target,'utf8'),'{"keep":true}');
});
test('a no-op leaves the original file intact',t=>{
 const {cwd,target,original}=fixture(t);
 assert.equal(stagedSet({cwd,npmCli:'unused',edits:['license=MIT'],run:()=>({status:0})}),false);
 assert.equal(fs.readFileSync(target,'utf8'),original);
});
test('rejects workspace roots and flag input',t=>{
 const {cwd}=fixture(t,{workspaces:[]});
 assert.throws(()=>stagedSet({cwd,npmCli:'unused',edits:['name=x']}),/standalone package/);
 assert.throws(()=>stagedSet({cwd,npmCli:'unused',edits:['--prefix=x']}),/key=value/);
});
test('rejects hard-linked targets',t=>{
 const {cwd,target}=fixture(t);
 fs.linkSync(target,path.join(cwd,'second.json'));
 assert.throws(()=>stagedSet({cwd,npmCli:'unused',edits:['name=x']}),/not a link/);
});
test('real npm both corrupts direct writes and preserves staged writes under identical fault', {skip:!cli},t=>{
 const {cwd,target,original}=fixture(t);
 const injector=path.join(cwd,'partial.cjs');
 fs.writeFileSync(injector,`
  const fs=require('node:fs/promises'), p=require('node:path'), write=fs.writeFile;
  fs.writeFile=async (file,data,...rest)=>{
   if(typeof file==='string' && p.resolve(file)===p.resolve('package.json')){
    await write(file,Buffer.from(data).subarray(0,4096));
    throw Object.assign(new Error('synthetic file size limit'),{code:'EFBIG',syscall:'write'});
   }
   return write(file,data,...rest);
  };
 `);
 const env={...process.env,NODE_OPTIONS:'--require "'+injector.split(path.sep).join('/')+'"',
  npm_config_cache:path.join(cwd,'test-cache'),npm_config_offline:'true',npm_config_update_notifier:'false',
  npm_config_userconfig:path.join(cwd,'test-user.npmrc'),npm_config_globalconfig:path.join(cwd,'test-global.npmrc')};
 let result=spawnSync(process.execPath,[cli,'pkg','set','license=MIT'],{cwd,env,encoding:'utf8'});
 assert.notEqual(result.status,0);assert.match(result.stderr,/EFBIG/);
 assert.equal(fs.statSync(target).size,4096);
 fs.writeFileSync(target,original);
 result=spawnSync(process.execPath,[fileURLToPath(new URL('./staged-set.mjs',import.meta.url)),cli,'license=MIT'],{cwd,env,encoding:'utf8'});
 assert.notEqual(result.status,0);assert.match(result.stderr,/EFBIG/);
 assert.equal(fs.readFileSync(target,'utf8'),original);
 assert(!fs.readdirSync(cwd).some(n=>n.startsWith('.npm-pkg-stage-')));
});
