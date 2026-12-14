import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  base: '/activity-ui/',
  server: {
    port: parseInt(process.env.PORT || '5173'),
    strictPort: false,
    // tokens.css en components.css staan in ../public/css (één bron voor app en subapp)
    fs: { allow: ['..'] },
  },
})
