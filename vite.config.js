import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  build: {
    modulePreload: false,
    cssCodeSplit: false,
    rolldownOptions: {
      output: { format: 'iife', codeSplitting: false },
    },
  },
  plugins: [{
    name: 'utools-local-html',
    transformIndexHtml: {
      order: 'post',
      handler: (html, ctx) => ctx.bundle
        ? html.replace(/<script type="module" crossorigin/g, '<script defer')
            .replace(/<link rel="stylesheet" crossorigin/g, '<link rel="stylesheet"')
        : html,
    },
  }],
});
