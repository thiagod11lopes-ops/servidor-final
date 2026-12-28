import path from 'path'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// GitHub Pages: base path = nome do repositório. GITHUB_PAGES_BASE sobrescreve.
const repoName = 'AcompSolemp'
const isGitHubPages = process.env.GITHUB_PAGES === 'true'
const pagesBase = (process.env.GITHUB_PAGES_BASE || `/${repoName}/`).replace(/\/?$/, '/')

export default defineConfig({
  base: isGitHubPages ? pagesBase : '/',
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  server: {
    host: '0.0.0.0',
    // Permite acesso pelo nome amigavel da LAN (ex.: sistema.acompomps.rede)
    allowedHosts: true,
    proxy: {
      // Export CSV local (Local-Export-Api.ps1) — same-origin no Vite e no gateway.
      '/api/export-dados': {
        target: 'http://127.0.0.1:9788',
        changeOrigin: true,
      },
      '/painel-servidor/': {
        target: 'http://127.0.0.1:9787',
        changeOrigin: false,
      },
      '/api/audit-access': {
        target: 'http://127.0.0.1:9787',
        changeOrigin: true,
      },
      // Lista HNMD do Dashboard (aba Cadastro no login).
      '/api/usuarios-hnmd': {
        target: 'http://127.0.0.1:9787',
        changeOrigin: true,
      },
      // Supabase local: o navegador em :5173 fala com o Vite, que encaminha ao Kong.
      '/auth': { target: 'http://127.0.0.1:8000', changeOrigin: true },
      '/rest': { target: 'http://127.0.0.1:8000', changeOrigin: true },
      '/realtime': { target: 'http://127.0.0.1:8000', changeOrigin: true, ws: true },
      '/storage': { target: 'http://127.0.0.1:8000', changeOrigin: true },
      '/functions': { target: 'http://127.0.0.1:8000', changeOrigin: true },
    },
  },
})
