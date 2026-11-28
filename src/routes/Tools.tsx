import { useEffect, useMemo, useRef, useState, type ComponentType } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import {
  ArrowLeft,
  ArrowUpRight,
  Crop,
  Droplets,
  Edit,
  Eye,
  FileDown,
  FileText,
  FileX,
  Grid3x3,
  Hash,
  Image,
  Layers,
  Layout,
  Lock,
  Merge,
  MessageSquare,
  Minimize,
  Palette,
  PenTool,
  RefreshCw,
  RotateCw,
  Scan,
  Search,
  Settings,
  Shield,
  ShieldCheck,
  SplitSquareHorizontal,
  Type,
  Unlock,
  Wrench,
  Zap,
  type LucideIcon
} from 'lucide-react'
import ViewPDFTool from '../components/tools/ViewPDFTool'
import EnhancedMergeTool from '../components/tools/EnhancedMergeTool'
import SplitTool from '../components/tools/SplitTool'
import SmartSplitterTool from '../components/tools/SmartSplitterTool'
import RotatePagesTool from '../components/tools/RotatePagesTool'
import CropPagesTool from '../components/tools/CropPagesTool'
import ReorderPagesTool from '../components/tools/ReorderPagesTool'
import ExtractPagesTool from '../components/tools/ExtractPagesTool'
import AdvancedPageExtractionTool from '../components/tools/AdvancedPageExtractionTool'
import ConvertToPDFTool from '../components/tools/ConvertToPDFTool'
import ConvertFromPDFTool from '../components/tools/ConvertFromPDFTool'
import PDFCompressionTool from '../components/tools/PDFCompressionTool'
import GrayscaleTool from '../components/tools/GrayscaleTool'
import PosterizeTool from '../components/tools/PosterizeTool'
import DocumentMetadataEditor from '../components/tools/DocumentMetadataEditor'
import FillFormsTool from '../components/tools/FillFormsTool'
import ProfessionalPageNumbersTool from '../components/tools/ProfessionalPageNumbersTool'
import HeadersFootersTool from '../components/tools/HeadersFootersTool'
import AdvancedWatermarkTool from '../components/tools/AdvancedWatermarkTool'
import NUpLayoutTool from '../components/tools/NUpLayoutTool'
import InterleaveTool from '../components/tools/InterleaveTool'
import OCRTool from '../components/tools/OCRTool'
import SearchablePDFTool from '../components/tools/SearchablePDFTool'
import TextExtractionTool from '../components/tools/TextExtractionTool'
import { RemoveAnnotationsTool, RemoveBlankPagesTool } from '../components/tools/PdfCleanupTool'
import BatchOperationsTool from '../components/tools/BatchOperationsTool'
import ProjectSnapshotsTool from '../components/tools/ProjectSnapshotsTool'
import { DecryptPdfTool, EncryptPdfTool, PdfPermissionsTool } from '../components/tools/PdfSecurityTool'
import { useAppStore, type PDFFile } from '../state/store'
import { useJobsStore } from '../state/jobs'
import { ToolFilesContext } from '../components/ToolFilesContext'
import { RemoveSessionFileButton } from '../components/RemoveSessionFileButton'
import { ToolResults } from '../components/ToolResults'
import { ToolResultsContext } from '../components/ToolResultsContext'
import OrganizePages from './Editor'

interface Tool {
  id: string
  name: string
  description: string
  icon: LucideIcon
  category: string
  component?: ComponentType
  comingSoon?: boolean
  searchAliases?: string[]
}

const tools: Tool[] = [
  { id: 'view', name: 'View PDF', description: 'Open, inspect, zoom, and search page content.', icon: Eye, category: 'viewer', component: ViewPDFTool },
  { id: 'merge', name: 'Merge PDFs', description: 'Combine multiple PDFs into one file in the order you choose.', icon: Merge, category: 'viewer', component: EnhancedMergeTool, searchAliases: ['join', 'concatenate', 'bundle', 'append'] },
  { id: 'split', name: 'Split PDF', description: 'Split a PDF by page range and save the parts individually or as a ZIP.', icon: SplitSquareHorizontal, category: 'viewer', component: SplitTool, searchAliases: ['cut', 'divide', 'break', 'separate'] },
  { id: 'smart-split', name: 'Smart Split', description: 'Split by size, bookmark, or text-driven sections.', icon: SplitSquareHorizontal, category: 'viewer', component: SmartSplitterTool },
  { id: 'reorder', name: 'Reorder Pages', description: 'Resequence pages visually before export.', icon: Layers, category: 'viewer', component: ReorderPagesTool },
  { id: 'organize-pages', name: 'Organize Pages', description: 'Preview a PDF and reorder, duplicate, or delete its pages.', icon: Layout, category: 'viewer', component: OrganizePages },
  { id: 'extract', name: 'Extract Pages', description: 'Pull selected pages into a new document.', icon: FileDown, category: 'viewer', component: ExtractPagesTool },
  { id: 'advanced-extract', name: 'Advanced Extract', description: 'Target pages by criteria and repeated patterns.', icon: FileDown, category: 'viewer', component: AdvancedPageExtractionTool },
  { id: 'rotate', name: 'Rotate Pages', description: 'Apply page rotation in focused or bulk passes.', icon: RotateCw, category: 'edit', component: RotatePagesTool },
  { id: 'crop', name: 'Crop Pages', description: 'Trim page areas with preview-driven controls.', icon: Crop, category: 'edit', component: CropPagesTool },
  { id: 'page-numbers', name: 'Page Numbers', description: 'Stamp ordered numbering with templates and offsets.', icon: Hash, category: 'edit', component: ProfessionalPageNumbersTool },
  { id: 'headers-footers', name: 'Headers & Footers', description: 'Add repeated top and bottom metadata bands.', icon: Type, category: 'edit', component: HeadersFootersTool },
  { id: 'watermark', name: 'Watermark', description: 'Overlay text across selected pages.', icon: Droplets, category: 'edit', component: AdvancedWatermarkTool },
  { id: 'nup', name: 'N-Up Layout', description: 'Arrange many source pages onto each output sheet.', icon: Grid3x3, category: 'layout', component: NUpLayoutTool },
  { id: 'interleave', name: 'Interleave', description: 'Alternate pages from multiple documents.', icon: Layers, category: 'layout', component: InterleaveTool },
  { id: 'posterize', name: 'Posterize', description: 'Tile oversized artwork across printable sheets.', icon: Grid3x3, category: 'layout', component: PosterizeTool },
  { id: 'convert-to-pdf', name: 'Convert to PDF', description: 'Convert images, text files, and Word documents (DOCX) to PDF.', icon: Image, category: 'convert', component: ConvertToPDFTool },
  { id: 'convert-from-pdf', name: 'Convert from PDF', description: 'Export PDF pages as PNG, JPEG (JPG), or WebP images.', icon: Image, category: 'convert', component: ConvertFromPDFTool },
  { id: 'grayscale', name: 'Grayscale', description: 'Rebuild pages with grayscale output and preview.', icon: Palette, category: 'convert', component: GrayscaleTool },
  { id: 'fill-forms', name: 'Fill Forms', description: 'Detect and populate interactive form fields.', icon: PenTool, category: 'forms', component: FillFormsTool },
  { id: 'encrypt', name: 'Encrypt PDF', description: 'Protect a PDF with AES-256 and a password to open it.', icon: Lock, category: 'security', component: EncryptPdfTool },
  { id: 'decrypt', name: 'Decrypt PDF', description: 'Use the current password to save a copy that opens without it.', icon: Unlock, category: 'security', component: DecryptPdfTool },
  { id: 'security', name: 'Security Permissions', description: 'Update printing, editing, and copying permissions with the owner password.', icon: ShieldCheck, category: 'security', component: PdfPermissionsTool },
  { id: 'metadata', name: 'Metadata', description: 'Review and edit document metadata fields.', icon: FileText, category: 'security', component: DocumentMetadataEditor },
  { id: 'compress', name: 'Compress PDF', description: 'Reduce PDF file size and compare the result with the original.', icon: Minimize, category: 'optimize', component: PDFCompressionTool, searchAliases: ['shrink', 'reduce size', 'make smaller', 'email'] },
  { id: 'ocr', name: 'OCR Text Recognition', description: 'Extract text from scans with confidence overlays.', icon: Scan, category: 'ocr', component: OCRTool, searchAliases: ['scanned', 'image to text'] },
  { id: 'searchable-pdf', name: 'Searchable PDF', description: 'Use OCR to make scanned PDFs searchable while preserving their appearance.', icon: Search, category: 'ocr', component: SearchablePDFTool, searchAliases: ['scanned', 'scans'] },
  { id: 'text-extraction', name: 'Text Extraction', description: 'Extract, filter, and analyze document text.', icon: FileText, category: 'ocr', component: TextExtractionTool },
  { id: 'annotations', name: 'Remove Annotations', description: 'Remove page comments, highlights, and links while keeping form fields.', icon: MessageSquare, category: 'advanced', component: RemoveAnnotationsTool },
  { id: 'remove-blank', name: 'Remove Blank Pages', description: 'Detect and review blank pages before removing them.', icon: FileX, category: 'advanced', component: RemoveBlankPagesTool },
  { id: 'batch', name: 'Batch Operations', description: 'Run a sequence of rotation and optimization steps on multiple PDFs.', icon: Layers, category: 'advanced', component: BatchOperationsTool },
  { id: 'project', name: 'Project Snapshots', description: 'Save a local copy of the session PDFs and restore them later.', icon: Settings, category: 'advanced', component: ProjectSnapshotsTool }
]

export function getTool(id: string) {
  return tools.find(tool => tool.id === id)
}

const categories = [
  { id: 'all', name: 'All Tools', icon: Wrench },
  { id: 'viewer', name: 'View & organize', icon: Eye },
  { id: 'edit', name: 'Edit', icon: Edit },
  { id: 'layout', name: 'Layout', icon: Layout },
  { id: 'convert', name: 'Convert', icon: RefreshCw },
  { id: 'forms', name: 'Forms', icon: FileText },
  { id: 'security', name: 'Security', icon: Shield },
  { id: 'optimize', name: 'Optimize', icon: Zap },
  { id: 'ocr', name: 'OCR', icon: Scan },
  { id: 'advanced', name: 'Advanced', icon: Settings }
]

const multiFileTools = new Set(['merge', 'interleave', 'compress', 'watermark', 'batch'])
const requiresMultipleFiles = new Set(['merge', 'interleave'])

function takesPdf(id: string) {
  return id !== 'convert-to-pdf' && id !== 'project'
}

function acceptsProtectedPdf(id: string) {
  return id === 'decrypt' || id === 'security'
}

function ToolWorkbench({ id, component: ToolComponent, sourceId }: { id: string; component: ComponentType; sourceId?: string }) {
  const files = useAppStore(state => state.files)
  const activeFileId = useAppStore(state => state.activeFileId)
  const selectionVersion = useAppStore(state => state.sessionSelectionVersion)
  const initialSelectionVersion = useRef(selectionVersion)
  const setActiveFile = useAppStore(state => state.setActiveFile)
  const removeFile = useAppStore(state => state.removeFile)
  const [inputVersion, setInputVersion] = useState(0)
  const [manualSource, setManualSource] = useState<{ key: string; selectionVersion: number } | null>(null)
  const [resultIds, setResultIds] = useState<string[]>([])
  const [feedback, setFeedback] = useState('')
  const usesSession = takesPdf(id)
  const available = useMemo(() => files.filter(file => !file.requiresPassword || acceptsProtectedPdf(id)), [files, id])
  const multiple = multiFileTools.has(id) && (!sourceId || requiresMultipleFiles.has(id))
  const useHandoffSource = sourceId && inputVersion === 0 && !manualSource && selectionVersion === initialSelectionVersion.current
  const activeFile = available.find(file => file.id === (useHandoffSource ? sourceId : activeFileId)) ?? available[0]
  const inputs = useMemo(() => {
    if (!usesSession) return []
    if (multiple) {
      return sourceId && activeFile ? [activeFile, ...available.filter(file => file.id !== activeFile.id)] : available
    }
    return activeFile ? [activeFile] : []
  }, [activeFile, available, multiple, sourceId, usesSession])
  const sourceKey = multiple
    ? inputs.filter(file => file.isUpload || file.id === sourceId).map(file => file.id).join(',')
    : inputs[0]?.id ?? ''
  const manualKey = manualSource?.selectionVersion === selectionVersion ? manualSource.key : undefined
  const keyVersion = multiple || (manualSource && manualKey === undefined) ? selectionVersion : 0
  const toolInputKey = manualKey ?? `${keyVersion}:${sourceKey}`
  const resultFiles = resultIds.flatMap(id => {
    const file = files.find(entry => entry.id === id)
    return file ? [file] : []
  })

  const removeSource = (file: PDFFile) => {
    removeFile(file.id)
    setManualSource(null)
    setInputVersion(value => value + 1)
    setFeedback(`Removed ${file.name} from the session.`)
  }

  return (
    <>
      {usesSession && activeFile && (
        <section aria-label="Session files" className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b px-3 py-1.5 sm:px-4">
          {multiple ? (
            <details className="min-w-0 max-w-full text-sm">
              <summary className="min-h-11 cursor-pointer rounded-lg px-2 py-3 font-semibold">Session files ({available.length})</summary>
              <ul className="mt-1 divide-y rounded-lg border bg-[color:var(--bg-elevated)] px-2">
                {available.map(file => (
                  <li key={file.id} className="flex items-center justify-between gap-2">
                    <span className="min-w-0 break-all">{file.name}</span>
                    <RemoveSessionFileButton name={file.name} onRemove={() => removeSource(file)} />
                  </li>
                ))}
              </ul>
            </details>
          ) : (
            <>
              <label htmlFor="tool-session-file" className="text-sm font-semibold text-[color:var(--ink)]">Session PDF</label>
              <select id="tool-session-file" value={activeFile.id} onChange={event => {
                setActiveFile(event.target.value)
                setManualSource(null)
                setInputVersion(value => value + 1)
                setFeedback('')
              }} className="input min-h-11 min-w-0 flex-1 basis-40 truncate py-1 sm:max-w-sm">
                {available.map(file => <option key={file.id} value={file.id}>{file.name}</option>)}
              </select>
              <RemoveSessionFileButton name={activeFile.name} onRemove={() => removeSource(activeFile)} />
            </>
          )}
        </section>
      )}
      <p role="status" className="sr-only">{feedback}</p>
      <WorkbenchStatus key={inputVersion} />
      <ToolResults files={resultFiles} onSelect={setActiveFile} />
      <div className="tool-workbench min-w-0 lg:max-h-[calc(100dvh-11rem)] lg:overflow-auto">
        <ToolResultsContext.Provider value={resultId => setResultIds(ids => [resultId, ...ids.filter(id => id !== resultId)])}>
          <ToolFilesContext.Provider key={`${inputVersion}:${toolInputKey}`} value={{
            files: inputs,
            onManualInput: () => setManualSource({ key: toolInputKey, selectionVersion })
          }}>
            <ToolComponent />
          </ToolFilesContext.Provider>
        </ToolResultsContext.Provider>
      </div>
    </>
  )
}

function WorkbenchStatus() {
  const jobs = useJobsStore(state => state.jobs)
  const [initialJobs] = useState(() => new Set(jobs.map(job => job.id)))
  const job = jobs.filter(entry => !initialJobs.has(entry.id)).slice(-1)[0]
  if (!job) return null

  const progress = job.progress
  const message = typeof progress === 'object' ? progress.message : undefined
  const status = job.status === 'completed' ? 'Completed' : job.status === 'failed' ? 'Failed'
    : job.status === 'cancelled' ? 'Cancelled' : 'Working...'
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[color:var(--line)] bg-[color:var(--bg-elevated)] px-5 py-3 text-sm text-[color:var(--ink)]">
      <div role={job.status === 'failed' ? 'alert' : 'status'} className="min-w-0 [overflow-wrap:anywhere]">
        <strong>{job.name}</strong> {message || status}
        {job.status === 'failed' && job.error && <p className="mt-1">{job.error}</p>}
      </div>
    </div>
  )
}

export function Tools() {
  const [searchParams, setSearchParams] = useSearchParams()
  const sourceParam = searchParams.get('source')
  const sourceFile = useAppStore(state => state.files.find(file => file.id === sourceParam))
  const sourceId = sourceFile?.id
  const setActiveFile = useAppStore(state => state.setActiveFile)
  const categoryParam = searchParams.get('category')
  const selectedCategory = categories.find(category => category.id === categoryParam)?.id ?? 'all'
  const [searchQuery, setSearchQuery] = useState('')
  const selectedTool = searchParams.get('tool')
  const toolParams = (category: string, tool?: string) => ({
    ...(sourceFile && { source: sourceFile.id }),
    ...(category !== 'all' && { category }),
    ...(tool && { tool })
  })
  const selectToolView = (category: string) => setSearchParams(toolParams(category))

  useEffect(() => setSearchQuery(''), [sourceId])
  useEffect(() => {
    if (sourceId) setActiveFile(sourceId)
  }, [selectedTool, setActiveFile, sourceId])

  const filteredTools = useMemo(() => tools.filter((tool) => {
    if (sourceFile && (!takesPdf(tool.id) || (sourceFile.requiresPassword && !acceptsProtectedPdf(tool.id)))) return false
    const matchesCategory = selectedCategory === 'all' || tool.category === selectedCategory
    const terms = searchQuery.trim().toLowerCase().split(/\s+/).filter(Boolean)
    const category = categories.find(entry => entry.id === tool.category)?.name
    const searchable = [tool.name, tool.description, category, ...(tool.searchAliases ?? [])].join(' ').toLowerCase()
    const matchesSearch = terms.every(term => searchable.includes(term))
    return matchesCategory && matchesSearch
  }), [searchQuery, selectedCategory, sourceFile])

  const activeCategory = categories.find((category) => category.id === selectedCategory) || categories[0]
  const implementedCount = tools.filter((tool) => tool.component && !tool.comingSoon).length
  const plannedCount = tools.filter((tool) => tool.comingSoon || !tool.component).length

  const handleBackToTools = () => {
    selectToolView(selectedCategory)
  }

  if (selectedTool) {
    const tool = getTool(selectedTool)
    if (tool?.component && !tool.comingSoon) {
      if (tool.id === 'organize-pages') return <OrganizePages onBack={handleBackToTools} />
      const ToolComponent = tool.component
      return (
        <div className="page-shell">
          <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-1">
            <button type="button" onClick={handleBackToTools} className="btn btn-secondary">
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Browse PDF tools
            </button>
            <p className="min-w-0 flex-1 basis-48 text-sm text-[color:var(--ink-muted)]">{tool.description}</p>
          </div>
          <div className="min-w-0 rounded-2xl border border-[color:var(--line)] bg-[color:var(--bg-elevated)]">
            <ToolWorkbench key={`${tool.id}:${sourceFile?.id ?? ''}`} id={tool.id} component={ToolComponent} sourceId={sourceFile?.id} />
          </div>
        </div>
      )
    }
    return (
      <div className="page-shell">
        <section className="card-strong p-6 sm:p-8">
          <h1 className="text-3xl text-[color:var(--ink)]">{tool ? tool.name : 'Tool not found'}</h1>
          <p className="my-4 text-[color:var(--ink-muted)]">
            {tool ? tool.description : 'This link does not match a PDF tool. Browse the catalog to find an available tool.'}
          </p>
          <button onClick={handleBackToTools} className="btn btn-secondary">Browse PDF tools</button>
        </section>
      </div>
    )
  }


  return (
    <div className="page-shell">
      <header className="grid gap-5 border-b border-[color:var(--line)] pb-5 sm:pb-7 md:grid-cols-[minmax(0,1fr)_minmax(18rem,25rem)] md:items-end">
        <div>
          <h1 className="text-4xl leading-none text-[color:var(--ink)] sm:text-5xl">PDF tools</h1>
          <p className="mt-3 text-sm text-[color:var(--ink-muted)]">Find the right tool for your document.</p>
        </div>
        <div className="min-w-0">
          <label htmlFor="catalog-search" className="block text-sm font-semibold text-[color:var(--ink)]">Search tools</label>
          <div className="relative mt-2">
            <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[color:var(--accent)]" aria-hidden="true" />
            <input
              id="catalog-search"
              type="search"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder="Try merge, compress, or OCR"
              className="input min-h-11 pl-11"
            />
          </div>
        </div>
      </header>
      {sourceFile && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-[color:var(--bg-elevated)] px-3 py-2 text-sm">
          <p className="min-w-0 [overflow-wrap:anywhere]">Choose a tool for <strong>{sourceFile.name}</strong>.</p>
          <button type="button" className="btn btn-secondary" onClick={() => setSearchParams({})}>Browse all tools</button>
        </div>
      )}

      <div className="grid min-w-0 gap-5 pt-4 lg:grid-cols-[13rem_minmax(0,1fr)] lg:gap-8 lg:pt-6">
        <div className="min-w-0 lg:sticky lg:top-20 lg:self-start">
          <p className="mb-3 hidden px-2 text-xs font-semibold uppercase tracking-[0.14em] text-[color:var(--ink-muted)] lg:block">
            Categories
          </p>
          <div role="group" aria-label="Tool categories" className="flex gap-2 overflow-x-auto pb-2 lg:grid lg:gap-1 lg:overflow-visible lg:pb-0">
            {categories.map(category => {
              const Icon = category.icon
              const isSelected = selectedCategory === category.id
              return (
                <button
                  key={category.id}
                  type="button"
                  onClick={() => selectToolView(category.id)}
                  aria-pressed={isSelected}
                  className={`flex min-h-11 shrink-0 items-center gap-2 whitespace-nowrap rounded-lg border px-3 text-left text-sm font-semibold transition-colors focus-visible:-outline-offset-2 lg:w-full ${isSelected
                    ? 'border-[color:var(--accent)] bg-[color:var(--surface-muted)] text-[color:var(--ink)]'
                    : 'border-[color:var(--line)] bg-[color:var(--bg-elevated)] text-[color:var(--ink-muted)] hover:bg-[color:var(--surface-muted)] lg:border-transparent lg:bg-transparent'}`}
                >
                  <Icon className={`h-4 w-4 shrink-0 ${isSelected ? 'text-[color:var(--accent)]' : ''}`} aria-hidden="true" />
                  {category.name}
                </button>
              )
            })}
          </div>
        </div>

        <section aria-labelledby="catalog-results" className="min-w-0">
          <div className="mb-4 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <h2 id="catalog-results" className="text-2xl text-[color:var(--ink)]">{activeCategory.name}</h2>
            <p role="status" className="text-sm font-medium tabular-nums text-[color:var(--ink-muted)]">
              {!sourceFile && selectedCategory === 'all' && !searchQuery.trim()
                ? `${implementedCount} available${plannedCount > 0 ? ` / ${plannedCount} planned` : ''}`
                : `${filteredTools.length} ${filteredTools.length === 1 ? 'tool' : 'tools'}`}
            </p>
          </div>

          {filteredTools.length > 0 ? (
            <ul className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
              {filteredTools.map(tool => {
                const Icon = tool.icon
                const isAvailable = !!tool.component && !tool.comingSoon
                const cardClass = 'group grid h-full w-full grid-cols-[2.25rem_minmax(0,1fr)_1rem] items-start gap-3 rounded-xl border border-[color:var(--line)] bg-[color:var(--bg-elevated)] p-3.5 text-left transition-colors hover:border-[color:var(--accent)] hover:bg-[color:var(--bg-strong)] focus-visible:border-[color:var(--accent)] disabled:cursor-not-allowed disabled:opacity-70'
                const cardContent = (
                  <>
                    <span className="grid h-9 w-9 place-items-center rounded-lg bg-[color:var(--surface-muted)] text-[color:var(--accent)]">
                      <Icon className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-[0.94rem] font-semibold leading-snug text-[color:var(--ink)]">{tool.name}</span>
                      <span className="mt-1 block text-sm leading-snug text-[color:var(--ink-muted)]">{tool.description}</span>
                      {!isAvailable && <span className="mt-2 block text-xs font-semibold text-[color:var(--ink-muted)]">Planned</span>}
                    </span>
                    {isAvailable && <ArrowUpRight className="mt-0.5 h-4 w-4 text-[color:var(--ink-muted)] group-hover:text-[color:var(--accent)]" aria-hidden="true" />}
                  </>
                )
                return (
                  <li key={tool.id} className="min-w-0">
                    {isAvailable ? (
                      <Link to={{ pathname: '/tools', search: new URLSearchParams(toolParams(selectedCategory, tool.id)).toString() }} className={cardClass}>
                        {cardContent}
                      </Link>
                    ) : <button type="button" disabled className={cardClass}>{cardContent}</button>}
                  </li>
                )
              })}
            </ul>
          ) : (
            <div className="rounded-xl border border-dashed border-[color:var(--line-strong)] px-5 py-10 text-center">
              <Search className="mx-auto mb-3 h-6 w-6 text-[color:var(--accent)]" aria-hidden="true" />
              <h3 className="text-2xl text-[color:var(--ink)]">No matching tools</h3>
              <p className="mx-auto mt-2 max-w-md text-sm text-[color:var(--ink-muted)]">Try a shorter search term or choose another category.</p>
              <button className="btn btn-secondary mt-4" type="button" onClick={() => { setSearchQuery(''); selectToolView('all') }}>
                Clear filters
              </button>
            </div>
          )}
        </section>
      </div>
    </div>
  )
}
