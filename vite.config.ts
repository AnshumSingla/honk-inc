import { defineConfig } from 'vite';

export default defineConfig({
  root: 'src/client',
  server: {
    proxy: { '/ws': { target: 'ws://localhost:3000', ws: true } },
  },
  build: {
    outDir: '../../dist/client',
    emptyOutDir: true,
    // Old phones are a requirement: transpile down to what iOS 14 understands.
    target: ['es2019', 'safari14', 'chrome80'],
    modulePreload: { polyfill: false },
  },
});
