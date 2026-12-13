import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    // Same origin in dev, so the SameSite=Strict refresh cookie is sent like in production.
    proxy: { '/api': 'http://localhost:3000' },
  },
});
