import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  base: './',
  publicDir: false,
  plugins: [react(), tailwindcss(), { name: 'production-csp', apply: 'build', transformIndexHtml: html => html.replace('</head>', `<meta http-equiv="Content-Security-Policy" content="default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self' https://archive.org https://*.archive.org https://api.github.com ws://127.0.0.1:5173; img-src 'self' data: https://archive.org https://*.archive.org https://thumbnails.libretro.com https://cdn.steamgriddb.com; media-src 'self' https://archive.org https://*.archive.org; object-src 'none'; base-uri 'self'" />` + '</head>') }],
  server: { host: '127.0.0.1', port: 5173, strictPort: true },
})
