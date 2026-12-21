import { defineConfig } from 'vite';

// The moderation page is its OWN build, run after the game build (see "postbuild" in package.json). It must not
// wipe the game output (emptyOutDir: false) and leaves the game's bundle and file names untouched. Not linked from the game.
export default defineConfig({
  base: './',
  publicDir: false, // the game build already copied public/ into dist/
  build: {
    outDir: 'dist',
    emptyOutDir: false,
    rollupOptions: {
      input: { admin: 'admin.html' },
      output: {
        entryFileNames: 'assets/admin-[hash].js',
        chunkFileNames: 'assets/admin-[hash].js',
        assetFileNames: 'assets/admin-[hash].[ext]',
      },
    },
  },
});
