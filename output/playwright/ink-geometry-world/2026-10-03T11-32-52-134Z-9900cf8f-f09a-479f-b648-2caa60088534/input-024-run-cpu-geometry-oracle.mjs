// Parent-only bounded Portly launcher; importing the oracle performs no work.
import {createHash,randomUUID} from 'node:crypto';
import {access,copyFile,mkdir,readFile,readdir,writeFile} from 'node:fs/promises';
import {constants} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {geometryOracleSelfReport,GEOMETRY_ORACLE_CASE_COUNT} from './geometry-oracle.mjs';
const phase=process.argv.find(a=>a.startsWith('--phase='))?.slice(8),expected=Number(process.argv.find(a=>a.startsWith('--expected-cases='))?.slice(17));
if(phase!=='cpu'||expected!==GEOMETRY_ORACLE_CASE_COUNT)throw Error('Explicit --phase=cpu --expected-cases='+GEOMETRY_ORACLE_CASE_COUNT+' required');
const root=fileURLToPath(new URL('../../../',import.meta.url)),dir=fileURLToPath(new URL('.',import.meta.url)),sha=b=>createHash('sha256').update(b).digest('hex'),relative=p=>p.slice(root.length);
async function paths(){return(await readdir(dir)).filter(n=>/\.(mjs|md|html)$/.test(n)).sort().map(n=>dir+n);}
async function hashes(inputPaths){return Object.fromEntries(await Promise.all(inputPaths.map(async p=>[relative(p),sha(await readFile(p))])));}
const target=dir+'geometry-cpu-result.json';let previousReportArchive=null;
try{await access(target);for(let n=1;;n++){const history=dir+'geometry-cpu-result-history-'+n+'.json';try{await copyFile(target,history,constants.COPYFILE_EXCL);previousReportArchive=relative(history);break;}catch(e){if(e.code!=='EEXIST')throw e;}}}catch(e){if(e.code!=='ENOENT')throw e;}
const inputs=await paths(),before=await hashes(inputs),output=root+'output/playwright/ink-geometry-world-cpu/'+randomUUID()+'/';await mkdir(output,{recursive:true});
for(const p of inputs){const bytes=await readFile(p);if(sha(bytes)!==before[relative(p)])throw Error('Input changed before execution: '+p);const location=output+'inputs/'+relative(p);await mkdir(location.slice(0,location.lastIndexOf('/')),{recursive:true});await writeFile(location,bytes,{flag:'wx'});}
let report;try{report=geometryOracleSelfReport();if(report.cases.length!==expected||report.caseCount!==expected)throw Error('Preregistered case census mismatch');if(!report.pureReferencesOnly||report.productExecuted!==false||report.nativeCoverageQualified!==false||report.G!==false||report.O!==false)throw Error('Pure scope metadata mismatch');}catch(e){report={...(report??{}),ok:false,failure:String(e.stack??e)};}
const after=await hashes(await paths()),sourcesUnchanged=JSON.stringify(before)===JSON.stringify(after);Object.assign(report,{phase,expectedCases:expected,sourceHashesBefore:before,sourceHashesAfter:after,sourcesUnchanged,previousReportArchive,generatedAt:new Date().toISOString(),immutableResult:relative(output+'result.json')});report.ok=Boolean(report.ok&&sourcesUnchanged);const bytes=Buffer.from(JSON.stringify(report,null,2)+'\n');await writeFile(output+'result.json',bytes,{flag:'wx'});await writeFile(target,bytes);console.log(JSON.stringify({ok:report.ok,cases:report.cases?.length,expectedCases:expected,sourcesUnchanged,failure:report.failure,immutableResult:report.immutableResult}));process.exitCode=report.ok?0:1;
