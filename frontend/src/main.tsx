import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Toaster } from 'sonner'
import { Theme } from '@radix-ui/themes'
import App from './App'
import { WorkspaceProvider } from './workspace/WorkspaceContext'
import { AuthProvider } from './auth/AuthContext'
import '@radix-ui/themes/src/styles/breakpoints.css'
import '@radix-ui/themes/src/styles/tokens/index.css'
import '@radix-ui/themes/src/components/reset.css'
import '@radix-ui/themes/src/components/animations.css'
import '@radix-ui/themes/src/components/layout.css'
import '@radix-ui/themes/src/components/button.css'
import '@radix-ui/themes/src/components/text-field.css'
import '@radix-ui/themes/src/components/segmented-control.css'
import './styles.css'
import './styles-v2.css'
import './styles-v3.css'

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('/sw.js')
  })
}

const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 30_000, retry: 1 } },
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <WorkspaceProvider>
          <Theme className="radix-theme-root" appearance="light" accentColor="green" grayColor="sage" radius="large" scaling="100%" hasBackground={false}>
            <BrowserRouter><App /></BrowserRouter>
          </Theme>
          <Toaster position="top-center" closeButton duration={2600} />
        </WorkspaceProvider>
      </AuthProvider>
    </QueryClientProvider>
  </StrictMode>,
)
