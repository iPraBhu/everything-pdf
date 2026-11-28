import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom'
import { Navigation } from './components/Navigation'
import { Home } from './routes/Home'
import { Tools } from './routes/Tools'
import { Help } from './routes/Help'
import { ThemeProvider } from './components/ThemeProvider'
import { ErrorBoundary } from './components/ErrorBoundary'
import { Toast } from './components/Toast'
import { PwaLifecycle } from './components/PwaLifecycle'
import BatchProcessorPanel from './components/BatchProcessorPanel'
import { SEO } from './components/SEO'

function App() {
  return (
    <ThemeProvider>
      <ErrorBoundary>
        <PwaLifecycle />
        <Router>
          <div className="app-shell">
            <SEO />
            <a href="#main-content" className="skip-link">Skip to content</a>
            <Navigation />
            <main id="main-content" tabIndex={-1} className="relative z-10">
              <Routes>
                <Route path="/" element={<Home />} />
                <Route path="/tools" element={<Tools />} />
                <Route path="/editor" element={<Navigate to="/tools?tool=organize-pages" replace />} />
                <Route path="/help" element={<Help />} />
              </Routes>
            </main>
            <BatchProcessorPanel />
            <Toast />
          </div>
        </Router>
      </ErrorBoundary>
    </ThemeProvider>
  )
}

export default App
