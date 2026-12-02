import { defineConfig } from 'vite';
import { readFileSync } from 'node:fs';
import { collectSceneAssets } from './scripts/sceneAssetPackage.mjs';
import catalog from './src/sceneAssets.json' with { type: 'json' };

export default defineConfig({
  server: { port: 8000 },
  build: { rolldownOptions: { input: ['index.html', 'planete.html', 'waterball.html', 'labo.html'] }, target: 'es2022', copyPublicDir: false },
  plugins: [{
    name: 'water2d-scene-assets',
    apply: 'build',
    generateBundle() {
      for (const asset of collectSceneAssets(process.cwd(), catalog)) this.emitFile({ type: 'asset', ...asset });
      this.emitFile({ type: 'asset', fileName: 'assets/manifest.json', source: JSON.stringify({ version: 1, assets: catalog }, null, 2) + '\n' });
      this.emitFile({ type: 'asset', fileName: 'LICENSE.txt', source: readFileSync('LICENSE', 'utf8') });
      this.emitFile({ type: 'asset', fileName: 'ASSET-NOTICES.md', source: readFileSync('public/assets/NOTICES.md', 'utf8') });
      this.emitFile({
        type: 'asset',
        fileName: 'assets/boot/bassin-preview.jpg',
        source: readFileSync('public/assets/boot/bassin-preview.jpg'),
      });
    },
  }],
});
