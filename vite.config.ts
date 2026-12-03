import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss()],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return;
          if (id.includes('pdfjs-dist')) return 'vendor-pdfjs';
          if (id.includes('mermaid') || id.includes('cytoscape') || id.includes('dagre')) {
            return 'vendor-mermaid';
          }
          if (id.includes('@codemirror') || id.includes('@replit/codemirror-vim') || id.includes('@lezer')) {
            return 'vendor-codemirror';
          }
          if (id.includes('markdown-it') || id.includes('katex') || id.includes('highlight.js')) {
            return 'vendor-markdown';
          }
          if (id.includes('mammoth') || id.includes('jszip')) {
            return 'vendor-office';
          }
          if (id.includes('react') || id.includes('zustand') || id.includes('lucide-react')) {
            return 'vendor-react';
          }
        }
      }
    }
  },
  optimizeDeps: {
    exclude: ['pdfjs-dist']
  },
  server: {
    port: 5173,
    strictPort: true
  }
});
