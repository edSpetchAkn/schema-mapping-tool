import { defineConfig } from 'vite';
import { resolve } from 'path';

export default defineConfig({
  build: {
    // Output a single self-contained IIFE bundle — no external runtime dependencies.
    // The IIFE format ensures the component is fully encapsulated and can be loaded
    // as a <script> tag or inline asset by the Akeneo Extension SDK host.
    lib: {
      entry: resolve(__dirname, 'src/main.ts'),
      name: 'SchemaOrgMappingTool',
      formats: ['iife'],
      fileName: () => 'schema-mapping-tool.js',
    },
    rollupOptions: {
      // No external dependencies — everything must be bundled
      external: [],
      output: {
        // Prevent code splitting — must be a single file
        inlineDynamicImports: true,
      },
    },
    // Do not minify in dev for debuggability; CI/production should set NODE_ENV=production
    minify: process.env['NODE_ENV'] === 'production',
    outDir: 'dist',
    emptyOutDir: true,
    // Source maps only in debug mode to keep the production bundle clean
    sourcemap: process.env['VITE_DEBUG_MODE'] === 'true',
  },
  // Allow JSON imports — the schema-product-properties.json is bundled at build time
  // (Vite supports JSON imports natively; no plugin required)
  json: {
    stringify: false,
  },
  define: {
    // Make VITE_DEBUG_MODE available at runtime as a boolean
    __DEBUG_MODE__: JSON.stringify(process.env['VITE_DEBUG_MODE'] === 'true'),
  },
});
