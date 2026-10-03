// Parent-only pure reference launcher. Invoke deliberately under bounded Portly.
import {createHash,randomUUID} from 'node:crypto';
import {access,copyFile,mkdir,readFile,readdir,writeFile} from 'node:fs/promises';
import {constants} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {nativeFrontOracleSelfReport} from './proxy-native-front-oracle.mjs';
const phase=process.argv.find(a=>a.startsWith('--phase='))?.slice(8),expected=Number(process.argv.find(a=>a.startsWith('--expected-cases='))?.slice(17));
if(phase!=='cpu'||!Number.isInteger(expected)||expected<1||expected>100)throw Error('Explicit --phase=cpu --expected-cases=N required');
const root=fileURLToPath(new URL('../../../',import.meta.url)),dir=fileURLToPath(new URL('.',import.meta.url)),old=root+'docs/reviews/2026-10-03-ink-appearance-3d/';
const sha=b=>createHash('sha256').update(b).digest('hex'),relative=p=>p.replace(root,'');
const purePaths=['oracle.mjs','proxy-oracle.mjs','proxy-raster-oracle.mjs'].map(p=>old+p),contract=old+'proxy-support-next-contract.md';
async function ownInputs(){return(await readdir(dir)).filter(n=>/\.(mjs|md|html)$/.test(n)).sort().map(n=>dir+n);}
async function hashes(){const paths=[...await ownInputs(),...purePaths,contract];return Object.fromEntries(await Promise.all(paths.sort().map(async p=>[relative(p),sha(await readFile(p))])));}
const target=dir+'native-front-cpu-result.json';let previousReportArchive=null;
try{await access(target);for(let n=1;;n++){const history=dir+'native-front-cpu-result-history-'+n+'.json';try{await copyFile(target,history,constants.COPYFILE_EXCL);previousReportArchive=relative(history);break;}catch(e){if(e.code!=='EEXIST')throw e;}}}catch(e){if(e.code!=='ENOENT')throw e;}
const before=await hashes();let report;
try{report=nativeFrontOracleSelfReport();if(report.cases.length!==expected)throw Error('Case census mismatch: '+report.cases.length+' versus preregistered '+expected);if(!report.pureReferencesOnly||report.productExecuted!==false||report.nativeCoverageQualified!==false||report.G!==false||report.O!==false)throw Error('Pure scope metadata mismatch');}
catch(e){report={...(report??{}),ok:false,failure:String(e?.stack??e)};}
const after=await hashes(),sourcesUnchanged=JSON.stringify(before)===JSON.stringify(after);
Object.assign(report,{phase,scope:'native-observed-front-point-v1-pure-references',expectedCases:expected,sourceHashesBefore:before,sourceHashesAfter:after,sourcesUnchanged,previousReportArchive,generatedAt:new Date().toISOString()});report.ok=Boolean(report.ok&&sourcesUnchanged);
const output=root+'output/playwright/ink-native-front-cpu/'+randomUUID()+'/';await mkdir(output,{recursive:true});for(const path of Object.keys(before)){const bytes=await readFile(root+path);if(sha(bytes)!==before[path])throw Error('Input changed during archive: '+path);const location=output+'inputs/'+path;await mkdir(location.slice(0,location.lastIndexOf('/')),{recursive:true});await writeFile(location,bytes,{flag:'wx'});}
const bytes=Buffer.from(JSON.stringify(report,null,2)+'\n');await writeFile(output+'result.json',bytes,{flag:'wx'});await writeFile(target,bytes);console.log(JSON.stringify({ok:report.ok,cases:report.cases?.length,expectedCases:expected,sourcesUnchanged,failure:report.failure,immutableResult:relative(output+'result.json')}));process.exitCode=report.ok?0:1;
