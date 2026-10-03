// Future root-only Portly launcher. No runtime or test runs merely by preparing files.
import {createHash} from 'node:crypto';
import {readFile,writeFile,copyFile,access} from 'node:fs/promises';
import {constants} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {cpuOracleReport} from './oracle-cases.mjs';
const directory=fileURLToPath(new URL('.',import.meta.url)),root=fileURLToPath(new URL('../../../',import.meta.url));
const inputs=['oracle.mjs','oracle-cases.mjs','run-cpu-oracle.mjs','protocol.md','implementation-ready.md'].map(v=>directory+v).concat(root+'docs/contracts/ink-appearance-m5-2026-10-03.md');
const hashes=async()=>Object.fromEntries(await Promise.all(inputs.map(async p=>[p.replace(root,''),createHash('sha256').update(await readFile(p)).digest('hex')])));
async function archive(path){try{await access(path);}catch(e){if(e.code==='ENOENT')return;throw e;}for(let n=1;;n++)try{const target=path.slice(0,-5)+`-history-${n}.json`;await copyFile(path,target,constants.COPYFILE_EXCL);return target.replace(root,'');}catch(e){if(e.code!=='EEXIST')throw e;}}
const before=await hashes(),report=cpuOracleReport(),after=await hashes();Object.assign(report,{sourceHashesBefore:before,sourceHashesAfter:after,sourcesUnchanged:JSON.stringify(before)===JSON.stringify(after),generatedAt:new Date().toISOString()});report.ok=report.ok&&report.sourcesUnchanged;report.previousReportArchive=await archive(directory+'cpu-result.json');await writeFile(directory+'cpu-result.json',JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({ok:report.ok,phase:report.phase,cases:report.cases.map(c=>({name:c.name,ok:c.ok,failure:c.failure})),sourcesUnchanged:report.sourcesUnchanged,qualification:report.qualification}));process.exitCode=report.ok?0:1;
