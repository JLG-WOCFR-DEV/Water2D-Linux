// Parent-only bounded Portly invocation. An import-only run is not evidence.
import {createHash} from 'node:crypto';
import {readFile,writeFile,copyFile} from 'node:fs/promises';
import {constants} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {cpuProxyOracleReport} from './cpu-proxy-oracle.mjs';
const directory=fileURLToPath(new URL('.',import.meta.url));
const names=['oracle.mjs','proxy-oracle.mjs','cpu-proxy-oracle.mjs','run-cpu-proxy-oracle.mjs','proxy-contract.md','proxy-protocol.md'];
const hashes=async()=>Object.fromEntries(await Promise.all(names.map(async name=>[name,createHash('sha256').update(await readFile(directory+name)).digest('hex')])));
const before=await hashes();let result;try{result=cpuProxyOracleReport();}catch(error){result={ok:false,failure:String(error.stack||error)};}
const after=await hashes();result.sourceHashesBefore=before;result.sourceHashesAfter=after;result.sourcesUnchanged=JSON.stringify(before)===JSON.stringify(after);result.ok=Boolean(result.ok&&result.sourcesUnchanged);result.phase='independent-cpu-reference';result.generatedAt=new Date().toISOString();const output=directory+'proxy-cpu-result.json';for(let n=1;;n++){try{await copyFile(output,directory+`proxy-cpu-result-history-${n}.json`,constants.COPYFILE_EXCL);break;}catch(error){if(error.code==='ENOENT')break;if(error.code!=='EEXIST')throw error;}}
await writeFile(output,JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify({ok:result.ok,caseCount:result.caseCount,sourcesUnchanged:result.sourcesUnchanged,qualification:result.qualification,cases:result.cases}));process.exitCode=result.ok?0:1;
