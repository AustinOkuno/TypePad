import { defineConfig } from '@playwright/test';

// E2E tests drive the real UI in Chromium against the in-browser memory
// backend (no Tauri needed). Rust file handling is covered by `cargo test`.
export default defineConfig({
  testDir: 'e2e',
  timeout: 30_000,
  use: { baseURL: 'http://localhost:1420', viewport: { width: 1200, height: 800 } },
  webServer: { command: 'npm run dev', url: 'http://localhost:1420', reuseExistingServer: !process.env.CI },
});
