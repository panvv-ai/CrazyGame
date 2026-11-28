import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig(({ mode }) => {
  const mobile = mode === 'android'
  return {
    root: mobile ? 'mobile' : '.',
    base: mobile ? './' : '/',
    publicDir: mobile ? '../public' : 'public',
    plugins: [react()],
    server: {
      host: '0.0.0.0',
      port: mobile ? 5186 : 5183,
      strictPort: true,
      proxy: {
        '/api': 'http://127.0.0.1:8000',
      },
      fs: {
        allow: ['..'],
      },
    },
    build: mobile
      ? {
          outDir: '../dist',
          emptyOutDir: true,
        }
      : undefined,
  }
})
