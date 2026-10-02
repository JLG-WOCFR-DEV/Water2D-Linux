// Read-only analysis of the archived, owned native RGBA captures. No WebGPU or solver execution.
import { chromium } from 'playwright';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
const root=fileURLToPath(new URL('../../../',import.meta.url));
const report=JSON.parse(await readFile(new URL('app-result.json',import.meta.url),'utf8'));
const assert=(value,message)=>{if(!value)throw Error(message);};
assert(report.ok&&report.sourcesUnchanged&&report.cases.length===4,'Requires a complete frozen native app campaign');
const browser=await chromium.launch({headless:true});
const result={ok:false,appReportSha256:createHash('sha256').update(await readFile(new URL('app-result.json',import.meta.url))).digest('hex'),
  scope:'Archived native 8-bit pixels only. Positive grayscale concentration excludes black opaque pixels; whole-frame changes include opaque composition. This analysis is not a shader oracle or performance measurement.',cases:[]};
try{
  for(const entry of report.cases){
    const concentration=entry.images.find(image=>image.diagnostic===1),native=entry.images.find(image=>image.diagnostic===0);
    const pair=entry.steps.coloredPair;
    // Source-budget testing recreates the owner between this native pair and
    // the diagnostic. Atomic gather order need not reproduce colored 8-bit
    // pixels exactly; the authoritative physical/material source must match.
    assert(native.snapshot.hashes.physical===pair.snapshot.hashes.physical&&native.snapshot.hashes.material===pair.snapshot.hashes.material,'Native rest does not identify the paired source');
    assert(concentration.snapshot.hashes.physical===pair.snapshot.hashes.physical&&concentration.snapshot.hashes.material===pair.snapshot.hashes.material,'Concentration does not identify the paired source');
    const inputs=[pair.on,pair.off,concentration];
    const pngs=await Promise.all(inputs.map(async input=>{const png=await readFile(root+input.path);return {input,dataUrl:'data:image/png;base64,'+png.toString('base64'),pngSha256:createHash('sha256').update(png).digest('hex')};}));
    const page=await browser.newPage();
    // Use a localhost secure context for WebCrypto, with an empty document.
    // This route never loads the product or executes its shaders.
    await page.route('**/m2-pixel-readonly',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><title>Native pixel analysis</title>'}));
    await page.goto(report.base+'/m2-pixel-readonly');
    const checked=await page.evaluate(async items=>{
      const decoded=[];
      for(const item of items){const bitmap=await createImageBitmap(await(await fetch(item.dataUrl)).blob()),canvas=document.createElement('canvas');
        canvas.width=bitmap.width;canvas.height=bitmap.height;const ctx=canvas.getContext('2d');ctx.drawImage(bitmap,0,0);bitmap.close();
        const rgba=ctx.getImageData(0,0,canvas.width,canvas.height).data;
        const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',rgba))).map(v=>v.toString(16).padStart(2,'0')).join('');
        decoded.push({rgba,width:canvas.width,height:canvas.height,sha256:digest});
      }
      const [on,off,c]=decoded;if(decoded.some((image,index)=>image.sha256!==items[index].input.sha256||image.width!==on.width||image.height!==on.height))throw Error('Owned RGBA digest/dimensions differ from PNG decode');
      let positiveConcentrationPixels=0,coloredInteriorChangedPixels=0,maxInteriorByteChange=0,increasedInteriorChannels=0,airChangedPixels=0;
      for(let pixel=0;pixel<on.width*on.height;pixel++){
        const i=pixel*4;let changed=false;
        const positive=c.rgba[i]>0&&c.rgba[i]<255&&c.rgba[i]===c.rgba[i+1]&&c.rgba[i]===c.rgba[i+2];
        if(positive)positiveConcentrationPixels++;
        for(let channel=0;channel<3;channel++){
          const delta=on.rgba[i+channel]-off.rgba[i+channel];changed||=delta!==0;
          if(positive){maxInteriorByteChange=Math.max(maxInteriorByteChange,Math.abs(delta));increasedInteriorChannels+=delta>0;}
        }
        if(positive&&changed)coloredInteriorChangedPixels++;
        // Declared empty-air band of these four fixed full-water fixtures.
        if(pixel<on.width*100&&changed)airChangedPixels++;
      }
      return {width:on.width,height:on.height,positiveConcentrationPixels,coloredInteriorChangedPixels,maxInteriorByteChange,increasedInteriorChannels,airChangedPixels};
    },pngs);
    await page.close();
    assert(checked.coloredInteriorChangedPixels>0,'No native absorption effect on positively colored interior');
    assert(checked.increasedInteriorChannels===0,'Absorption brightened positively colored interior');
    assert(checked.airChangedPixels===0,'Ink tinted the declared empty-air band');
    const proof={name:entry.name,...checked,inputs:pngs.map(({input,pngSha256})=>({path:input.path,ownedRgbaSha256:input.sha256,pngSha256}))};
    result.cases.push(proof);console.log(JSON.stringify({...checked,name:entry.name}));
  }
  result.ok=true;
}catch(error){result.failure=error.stack||String(error);}
finally{await browser.close();await writeFile(new URL('pixel-result.json',import.meta.url),JSON.stringify(result,null,2)+'\n');}
process.exitCode=result.ok?0:1;
