// Preserve finished task-owned validation copies while freeing the system volume.
import assert from 'node:assert/strict';
import {cp,lstat,mkdir,readdir,readFile,readlink,rename,rm,symlink,writeFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {directory,root,sha} from './inventory.mjs';
assert.ok(process.argv.includes('--execute'),'Explicit relocation argument required');
const names=['water2d-m2-validation','water2d-m3-validation','water2d-m4-validation','water2d-m5-validation','water2d-m5-proxy-validation','water2d-m5-proxy-harness-validation','water2d-rt3-validation'];
const destination=root+'.tmp/validation-copies-2026-10-03/';
const report={ok:false,startedAt:new Date().toISOString(),scope:'task-owned-terminal-validation-copies-only',copies:[]};
const cwdListing=execFileSync('/usr/sbin/lsof',['-nP','-d','cwd'],{encoding:'utf8',maxBuffer:8*1024*1024});
for(const name of names)assert.ok(!cwdListing.includes('/private/tmp/'+name),'Validation copy remains an active process cwd '+name);
await mkdir(destination,{recursive:true});
async function inventory(base,relative=''){
  const entries=[];
  for(const name of (await readdir(base+relative)).sort()){
    const path=relative+name,info=await lstat(base+path);
    if(info.isSymbolicLink())entries.push({path,type:'symlink',target:await readlink(base+path)});
    else if(info.isDirectory()){entries.push({path,type:'directory',mode:info.mode&0o777});entries.push(...await inventory(base,path+'/'));}
    else{assert.ok(info.isFile(),'Unexpected validation special file '+path);const bytes=await readFile(base+path);entries.push({path,type:'file',mode:info.mode&0o777,bytes:bytes.length,sha256:sha(bytes)});}
  }
  return entries;
}
for(const name of names){
  const original='/private/tmp/'+name,target=destination+name;
  assert.ok((await lstat(original)).isDirectory(),'Original validation directory '+original);
  let exists=false;try{await lstat(target);exists=true;}catch(error){if(error.code!=='ENOENT')throw error;}
  const before=await inventory(original+'/');
  if(!exists)await cp(original,target,{recursive:true,dereference:false,verbatimSymlinks:true,preserveTimestamps:true,errorOnExist:true,force:false});
  assert.deepEqual(await inventory(target+'/'),before,'Copy preserves every byte/mode/symlink '+name);
  assert.deepEqual(await inventory(original+'/'),before,'Original unchanged during copy '+name);
  await writeFile(directory+'relocation-intent-before-removal-'+name+'.json',JSON.stringify({original,target,verifiedEveryByteAndMode:true,entries:before},null,2)+'\n',{flag:'wx'});
  const retired=original+'.relocation-retired';let renamed=false;
  try{await rename(original,retired);renamed=true;}catch(error){
    if(error.code!=='ENOSPC')throw error;
    // The complete new copy is already verified and journalled. Unlinking the
    // redundant original frees metadata space when even rename is impossible.
    await rm(original,{recursive:true});
  }
  try{await symlink(target,original,'dir');}catch(error){if(renamed)await rename(retired,original);throw error;}
  assert.equal(await readlink(original),target);
  assert.deepEqual(await inventory(original+'/'),before,'Old path still exposes exact archived bytes '+name);
  if(renamed)await rm(retired,{recursive:true});
  report.copies.push({original,target,oldPathSymlink:true,verifiedBeforeRemoval:true,files:before.filter(v=>v.type==='file').length,fileBytes:before.reduce((n,v)=>n+(v.bytes??0),0),entries:before});
  await writeFile(directory+'validation-copies-relocation-progress.json',JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify({relocated:name,files:report.copies.at(-1).files,bytes:report.copies.at(-1).fileBytes}));
}
report.ok=true;report.finishedAt=new Date().toISOString();
await writeFile(directory+'validation-copies-relocation.json',JSON.stringify(report,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify({ok:true,copies:report.copies.length,totalVerifiedBytes:report.copies.reduce((n,c)=>n+c.fileBytes,0)}));
