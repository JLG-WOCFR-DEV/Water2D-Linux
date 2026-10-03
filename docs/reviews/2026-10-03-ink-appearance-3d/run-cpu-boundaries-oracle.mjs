// New boundary/support references only; root invokes this through Portly after GEL.
import {createHash} from 'node:crypto';
import {constants} from 'node:fs';
import {copyFile,readdir,readFile,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {boundaryOracleSelfReport} from './proxy-boundaries-oracle.mjs';

const directory=fileURLToPath(new URL('.',import.meta.url));
const root=fileURLToPath(new URL('../../../',import.meta.url));
const expectedCases=Number(process.argv.find(v=>v.startsWith('--expected-cases='))?.slice(17));
if(!Number.isInteger(expectedCases)||expectedCases<1||expectedCases>100)throw Error('Declare --expected-cases before CPU execution');
async function inputs(folder,extensions){
  const paths=[];
  for(const entry of await readdir(folder,{withFileTypes:true})){
    const path=folder+'/'+entry.name;
    if(entry.isDirectory())paths.push(...await inputs(path,extensions));
    else if(extensions.test(entry.name))paths.push(path);
  }
  return paths.sort();
}
const paths=[...await inputs(directory,/\.(mjs|md)$/),...await inputs(root+'src',/\.(ts|wgsl)$/),...await inputs(root+'tests',/\.(ts|mjs)$/),
  ...['ink-appearance-m5-2026-10-03.md','passive-ink-m4-2026-10-03.md','fluid-material-ink-2026-10-02.md'].map(name=>root+'docs/contracts/'+name)];
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const hashes=async()=>Object.fromEntries(await Promise.all(paths.map(async path=>[path.replace(root,''),sha(await readFile(path))])));
const software=JSON.parse(await readFile(directory+'proxy-software-copy-proof.json','utf8'));
if(!software.ok||Object.keys(software.sourceHashes).length!==312)throw Error('Missing acquired software source manifest');
for(const [path,hash] of Object.entries(software.sourceHashes))if(sha(await readFile(root+path))!==hash)throw Error('Acquired source/test changed '+path);
const before=await hashes();
let result;
try{result=boundaryOracleSelfReport();}catch(error){result={ok:false,failure:String(error.stack||error)};}
const after=await hashes();
Object.assign(result,{phase:'independent-boundary-stored-texture-cpu-reference',sourceHashesBefore:before,sourceHashesAfter:after,
  sourcesUnchanged:JSON.stringify(before)===JSON.stringify(after),generatedAt:new Date().toISOString()});
result.caseCount=result.cases?.length??0;
result.expectedCases=expectedCases;
result.ok=Boolean(result.ok&&result.sourcesUnchanged&&result.caseCount===expectedCases&&result.cases.every(v=>v.ok===true)
  &&result.pureReferencesOnly===true&&result.productExecuted===false&&result.nativeCoverageQualified===false&&result.G===false&&result.O===false);
const output=directory+'proxy-boundaries-cpu-result.json';
for(let n=1;;n++)try{await copyFile(output,directory+'proxy-boundaries-cpu-result-history-'+n+'.json',constants.COPYFILE_EXCL);break;}
catch(error){if(error.code==='ENOENT')break;if(error.code!=='EEXIST')throw error;}
await writeFile(output,JSON.stringify(result,null,2)+'\n');
console.log(JSON.stringify({ok:result.ok,phase:result.phase,caseCount:result.caseCount,sourcesUnchanged:result.sourcesUnchanged,
  pureReferencesOnly:result.pureReferencesOnly,productExecuted:result.productExecuted,cases:result.cases,failure:result.failure}));
process.exitCode=result.ok?0:1;
