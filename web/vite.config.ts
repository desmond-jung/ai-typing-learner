import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import hosting from './vercel.json';

// `npm run preview` sends the same headers as the published site, so they can be tried first.
const headers = Object.fromEntries(hosting.headers[0].headers.map((h) => [h.key, h.value]));

export default defineConfig({
  plugins: [react()],
  server: { port: 5173, open: true },
  preview: { headers },
});
