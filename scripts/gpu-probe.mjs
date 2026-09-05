import { chromium } from 'playwright';

const EXE = '/home/legoussejerome/.cache/ms-playwright/chromium-1234/chrome-linux64/chrome';
const variantes = [
  ['vulkan', ['--enable-unsafe-webgpu', '--enable-features=Vulkan', '--use-angle=swiftshader', '--no-sandbox']],
  ['usewebgpu', ['--enable-unsafe-webgpu', '--use-webgpu-adapter=swiftshader', '--use-angle=swiftshader', '--no-sandbox']],
  ['graphite-vulkan', ['--enable-unsafe-webgpu', '--enable-features=Vulkan,SkiaGraphite', '--use-angle=swiftshader', '--no-sandbox']],
  ['default-gpu', ['--enable-unsafe-webgpu', '--no-sandbox']]
];

for (const [name, args] of variantes){
  const browser = await chromium.launch({ headless: true, executablePath: EXE, args });
  const page = await browser.newPage();
  await page.goto('about:blank');
  const r = await page.evaluate(async () => {
    if (!navigator.gpu) return 'pas de navigator.gpu';
    const ad = await navigator.gpu.requestAdapter();
    if (!ad) return 'adapter null';
    const i = ad.info || {};
    return 'OK ' + [i.vendor, i.architecture, i.device].join('/');
  });
  console.log(name, '→', r);
  await browser.close();
}
process.exit(0);
