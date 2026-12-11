import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv, type Plugin } from 'vite'

const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]']

// Production build only (the dev server needs inline scripts for hot reload, so it is left alone).
// - Refuses an API address on plain http:// that is not local: the browser would block it as
//   mixed content, and the login cookie and readings would travel unencrypted.
// - Adds a Content-Security-Policy meta tag that lets the page load only its own files and
//   talk only to its own API. A real HTTP header from the web server is stronger (the meta tag
//   cannot set frame-ancestors); see SECURITY.md for the header version.
function productionSecurity(apiBaseUrl: string): Plugin {
  return {
    name: 'production-security',
    apply: 'build',
    transformIndexHtml() {
      // A relative address such as /api/v1 means the API shares the page's origin.
      let apiOrigin = ''

      if (!apiBaseUrl.startsWith('/')) {
        const api = new URL(apiBaseUrl)

        if (api.protocol !== 'https:' && !LOCAL_HOSTS.includes(api.hostname)) {
          throw new Error(
            `VITE_API_BASE_URL must use https:// outside localhost (got ${api.origin})`,
          )
        }

        apiOrigin = api.origin
      }

      const policy = [
        "default-src 'self'",
        "script-src 'self'",
        // React sets some style attributes, which need 'unsafe-inline' for styles only.
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data:",
        `connect-src 'self' ${apiOrigin}`.trim(),
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
      ].join('; ')

      return [
        {
          tag: 'meta',
          attrs: { 'http-equiv': 'Content-Security-Policy', content: policy },
          injectTo: 'head-prepend',
        },
      ]
    },
  }
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_')

  return {
    plugins: [
      react(),
      productionSecurity(env.VITE_API_BASE_URL ?? 'http://localhost:8080/api/v1'),
    ],
  }
})
