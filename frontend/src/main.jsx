import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './app/App.jsx'
import { ConfigErrorScreen } from './app/ConfigErrorScreen.jsx'
import { restartRestoredPage } from './app/restartRestoredPage.js'
import { ConfigError, getConfig } from './config.js'
import { bootstrapSession } from './services/authRefreshSetup.js'
import './styles/index.css'
import './styles/motion.css'

const rootElement = document.getElementById('root')
if (!rootElement) throw new Error('Root element #root not found')
restartRestoredPage(rootElement)

// The console of the public site stays empty: ErrorBoundary tells the user about a crash. (vite.config.js drops every console call of a build.)
if (!import.meta.env.DEV) {
  for (const type of ['error', 'unhandledrejection']) window.addEventListener(type, (event) => event.preventDefault())
}

async function start() {
  // The mock API (MSW) runs ONLY in a development server (VITE_API_MODE=mock, or no value, like src/config.js) and in
  // the public demo (`npm run build:demo`, Vite mode "demo"). `import.meta.env.DEV` and `import.meta.env.MODE` are
  // constants in a build, so the bundler removes these branches from every other build and no mock code (MSW, datasets,
  // handlers) is part of it. `vite build` also refuses VITE_API_MODE=mock outside the demo (tools/mswWorkerPlugin.js);
  // the check below is a second guard for a bundle that was built some other way.
  if (!import.meta.env.DEV && import.meta.env.MODE !== 'demo' && import.meta.env.VITE_API_MODE === 'mock') {
    throw new Error('VITE_API_MODE=mock is not allowed in a production build. Use VITE_API_MODE=real.')
  }
  // Validate the configuration before anything starts (finding m5 of the Batch 4 review). getConfig() reports every
  // problem at once; the error screen lists them (variable names and, at most, the short mode or environment name; never a URL).
  try {
    getConfig()
  } catch (error) {
    if (!(error instanceof ConfigError)) throw error
    createRoot(rootElement).render(
      <StrictMode>
        <ConfigErrorScreen problems={error.problems} />
      </StrictMode>,
    )
    return
  }

  if ((import.meta.env.DEV || import.meta.env.MODE === 'demo') && (import.meta.env.VITE_API_MODE === 'mock' || !import.meta.env.VITE_API_MODE)) {
    const { startMockWorker } = await import('./mocks/browser.js')
    if (import.meta.env.MODE === 'demo') {
      const { showDemoUnavailable } = await import('./mocks/demoBanner.js')
      try {
        await startMockWorker()
      } catch {
        showDemoUnavailable(rootElement) // a browser without service workers: say so instead of a blank page
        return
      }
    } else {
      await startMockWorker()
    }
  }

  // Start once at the entry point so StrictMode and route remounts cannot repeat the check.
  void bootstrapSession()
  createRoot(rootElement).render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
}

start()
