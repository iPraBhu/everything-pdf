import { CircleHelp, Command, Eye, Globe, HeartHandshake, Lock, ScanLine, Shield, Sparkles, Wrench } from 'lucide-react'
import { Link } from 'react-router-dom'

const playbook = [
  {
    title: 'Open a PDF',
    text: 'Choose a PDF from the home page or the editor sidebar. To start with a specific task, open the tool first and choose its input files there.'
  },
  {
    title: 'Choose a tool',
    text: 'Browse the catalog by task. Planned entries describe features that are unavailable in this release.'
  },
  {
    title: 'Save the result',
    text: 'Check the output before closing or refreshing the tab. Download any files you want to keep.'
  }
]

const groups = [
  {
    icon: Eye,
    title: 'Review & organize',
    links: [{ category: 'viewer', name: 'Viewer & Organize' }, { category: 'layout', name: 'Layout' }]
  },
  {
    icon: Wrench,
    title: 'Edit & fill',
    links: [{ category: 'edit', name: 'Edit' }, { category: 'forms', name: 'Forms' }]
  },
  {
    icon: ScanLine,
    title: 'OCR & text',
    links: [{ category: 'ocr', name: 'OCR' }]
  },
  {
    icon: Sparkles,
    title: 'Convert & optimize',
    links: [{ category: 'convert', name: 'Convert' }, { category: 'optimize', name: 'Optimize' }]
  }
]

const realities = [
  {
    icon: Shield,
    title: 'Privacy model',
    text: 'PDFs and images are processed in your browser. The app does not upload the files you open.'
  },
  {
    icon: Globe,
    title: 'Network access',
    text: 'Opening the app or using an OCR language for the first time may require internet access to load app files and language data.'
  },
  {
    icon: Lock,
    title: 'Security scope',
    text: 'Encrypt and decrypt PDFs locally, or use the current owner password to set reader permissions. PDF readers decide whether to enforce those permissions.'
  }
]

const environment = [
  'A current desktop browser with JavaScript, WebAssembly, and Web Workers enabled',
  'More memory helps with large image-heavy PDFs and OCR passes',
  'Mobile works for review and lighter jobs; dense multi-file editing is still better on a larger screen'
]

export function Help() {
  return (
    <div className="page-shell">
      <section className="hero-panel mb-6 p-5 sm:p-8">
        <div className="grid gap-8 lg:grid-cols-[1.15fr_0.85fr]">
          <div className="space-y-5">
            <div className="section-label">
              <CircleHelp className="h-3.5 w-3.5" />
              Working guide
            </div>
            <h1 className="text-balance text-4xl leading-none text-[color:var(--ink)] sm:text-5xl lg:text-6xl">
              Help with the PDF workspace
            </h1>
            <p className="max-w-2xl text-base leading-7 text-[color:var(--ink-muted)] sm:text-lg">
              Learn how to open files, find a tool, and save your results.
            </p>
          </div>

          <div className="grid gap-4">
            {playbook.map((step, index) => (
              <div key={step.title} className="card p-5">
                <div className="mb-3 inline-flex h-8 w-8 items-center justify-center rounded-full bg-[color:var(--surface-muted)] text-sm font-semibold text-[color:var(--accent)]">
                  {index + 1}
                </div>
                <h2 className="mb-2 text-2xl text-[color:var(--ink)]">{step.title}</h2>
                <p className="text-sm leading-6 text-[color:var(--ink-muted)]">{step.text}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="mb-6 grid gap-6 lg:grid-cols-[1.05fr_0.95fr]">
        <div className="card-strong p-5 sm:p-6">
          <h2 className="mb-5 text-3xl text-[color:var(--ink)]">Find a tool by task</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            {groups.map((group) => {
              const Icon = group.icon
              return (
                <div key={group.title} className="card p-5">
                  <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-[16px] bg-[color:var(--surface-muted)] text-[color:var(--accent-2)]">
                    <Icon className="h-5 w-5" />
                  </div>
                  <h3 className="mb-3 text-2xl text-[color:var(--ink)]">{group.title}</h3>
                  <div className="space-y-2">
                    {group.links.map(({ category, name }) => (
                      <Link key={category} to={`/tools?category=${category}`} className="btn btn-secondary w-full justify-start">
                        {name}
                      </Link>
                    ))}
                  </div>
                </div>
              )
            })}
          </div>
          <Link to="/tools" className="btn btn-secondary mt-4">See all PDF tools</Link>
        </div>

        <div className="grid gap-4">
          {realities.map((item) => {
            const Icon = item.icon
            return (
              <div key={item.title} className="card p-5">
                <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-[16px] bg-[color:var(--surface-muted)] text-[color:var(--accent)]">
                  <Icon className="h-5 w-5" />
                </div>
                <h3 className="mb-2 text-2xl text-[color:var(--ink)]">{item.title}</h3>
                <p className="text-sm leading-6 text-[color:var(--ink-muted)]">{item.text}</p>
              </div>
            )
          })}
        </div>
      </section>

      <section className="grid gap-6 lg:grid-cols-[0.95fr_1.05fr]">
        <div className="card-strong p-5 sm:p-6">
          <div className="section-label mb-3">
            <Command className="h-3.5 w-3.5" />
            Input and environment
          </div>
          <h2 className="mb-5 text-3xl text-[color:var(--ink)]">What the browser needs</h2>
          <div className="space-y-3">
            {environment.map((item) => (
              <div key={item} className="card p-4 text-sm leading-6 text-[color:var(--ink-muted)]">
                {item}
              </div>
            ))}
          </div>
        </div>

        <div className="card-strong p-5 sm:p-6">
          <div className="section-label mb-3">
            <HeartHandshake className="h-3.5 w-3.5" />
            Practical expectations
          </div>
          <h2 className="mb-5 text-3xl text-[color:var(--ink)]">Known constraints</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            {[
              {
                title: 'Large files',
                text: 'Very large PDFs and OCR-heavy jobs can be slow because they are limited by browser memory and CPU.'
              },
              {
                title: 'Output fidelity',
                text: 'Review the new PDF before sharing. Grayscale converts selected pages to images, which removes selectable text and interactive elements from those pages.'
              },
              {
                title: 'Scanned quality',
                text: 'OCR quality depends heavily on source resolution, skew, noise, and language model coverage.'
              },
              {
                title: 'Small screens',
                text: 'A larger screen makes multi-file jobs and side-by-side previews easier to review.'
              }
            ].map((item) => (
              <div key={item.title} className="card p-5">
                <h3 className="mb-2 text-2xl text-[color:var(--ink)]">{item.title}</h3>
                <p className="text-sm leading-6 text-[color:var(--ink-muted)]">{item.text}</p>
              </div>
            ))}
          </div>

          <div className="mt-5 rounded-[24px] border border-[color:var(--line)] bg-[color:var(--bg-elevated)] p-5">
            <div className="mb-2 flex items-center gap-2 text-sm font-semibold uppercase tracking-[0.22em] text-[color:var(--ink-muted)]">
              <Globe className="h-4 w-4" />
              If a file will not open
            </div>
            <p className="text-sm leading-6 text-[color:var(--ink-muted)]">
              Try opening it in the PDF viewer. If a tool still fails, retry with a smaller document. For OCR, check that the selected language matches the page and that the scan is readable.
            </p>
          </div>
        </div>
      </section>
    </div>
  )
}
