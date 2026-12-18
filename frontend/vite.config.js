import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: 'react-vendor',
              test: /node_modules[\\/](react|react-dom|react-router|react-router-dom|scheduler)[\\/]/,
            },
            {
              name: 'motion-vendor',
              test: /node_modules[\\/]framer-motion[\\/]/,
            },
            {
              name: 'charts-vendor',
              test: /node_modules[\\/](recharts|d3-.*)[\\/]/,
            },
            {
              name: 'xlsx-vendor',
              test: /node_modules[\\/]xlsx[\\/]/,
            },
          ],
        },
      },
    },
  },
})
