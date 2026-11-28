import React, { useEffect, useMemo, useState, useRef } from 'react'
import { Trash2, Copy, ChevronUp, ChevronDown, Undo2, Redo2 } from 'lucide-react'
import type { PDFDocumentProxy } from 'pdfjs-dist'

import { getPageThumbnail, loadPDFDocument } from '../lib/pdf'

interface PageOrganizerProps {
  file?: File
  className?: string
  isSaving?: boolean
  onPagesChange?: (pages: number[]) => Promise<void>
  onSelectionChange?: (selectedPages: number[]) => void
  onUndo?: () => void
  onRedo?: () => void
}

export const PageOrganizer: React.FC<PageOrganizerProps> = ({
  file,
  className = '',
  isSaving = false,
  onPagesChange,
  onSelectionChange,
  onUndo,
  onRedo
}) => {
  const [loaded, setLoaded] = useState<{ file: File; pdf?: PDFDocumentProxy }>()
  const [thumbnails, setThumbnails] = useState<Record<number, string | null>>({})
  const [selectedPages, setSelectedPages] = useState<Set<number>>(new Set())
  const [draggedPage, setDraggedPage] = useState<number | null>(null)
  const [editError, setEditError] = useState('')
  const gridRef = useRef<HTMLDivElement>(null)
  const pdf = loaded?.file === file ? loaded?.pdf : undefined
  const pageCount = pdf?.numPages ?? 0
  const pages = useMemo(() => Array.from({ length: pageCount }, (_, index) => index + 1), [pageCount])

  useEffect(() => {
    if (!file) return
    let cancelled = false
    let document: PDFDocumentProxy | undefined
    setSelectedPages(new Set())
    setDraggedPage(null)
    setThumbnails({})
    setEditError('')

    const load = async () => {
      try {
        document = await loadPDFDocument(new Uint8Array(await file.arrayBuffer()))
        if (cancelled) await document.destroy()
        else setLoaded({ file, pdf: document })
      } catch (error) {
        if (!cancelled) {
          console.error('Error opening PDF for page organization:', error)
          setLoaded({ file })
        }
      }
    }
    void load()
    return () => {
      cancelled = true
      void document?.destroy().catch(() => undefined)
    }
  }, [file])

  useEffect(() => {
    const grid = gridRef.current
    if (!pdf || !grid) return

    let cancelled = false
    let rendering = false
    const queued = new Set<number>()
    const renderQueued = async () => {
      if (rendering) return
      rendering = true
      while (!cancelled && queued.size) {
        const pageNum = queued.values().next().value
        if (pageNum === undefined) break
        queued.delete(pageNum)
        observer.unobserve(tiles[pageNum - 1])
        let image: string | null = null
        try {
          const page = await pdf.getPage(pageNum)
          try {
            image = await getPageThumbnail(page)
          } finally {
            page.cleanup()
          }
        } catch (error) {
          if (!cancelled) console.error(`Error rendering thumbnail for page ${pageNum}:`, error)
        }
        if (!cancelled) setThumbnails(previous => ({ ...previous, [pageNum]: image }))
      }
      rendering = false
    }

    const tiles = Array.from(grid.querySelectorAll<HTMLElement>('[data-page-number]'))
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        const pageNum = Number((entry.target as HTMLElement).dataset.pageNumber)
        if (entry.isIntersecting) queued.add(pageNum)
        else queued.delete(pageNum)
      }
      void renderQueued()
    })
    tiles.forEach(tile => observer.observe(tile))
    return () => {
      cancelled = true
      observer.disconnect()
    }
  }, [pdf])

  const handlePageClick = (pageNum: number, event: React.MouseEvent) => {
    if (isSaving) return
    const next = new Set(selectedPages)
    if (event.ctrlKey || event.metaKey) {
      if (next.has(pageNum)) next.delete(pageNum)
      else next.add(pageNum)
    } else if (event.shiftKey && next.size) {
      const anchor = Math.max(...next)
      next.clear()
      for (let page = Math.min(anchor, pageNum); page <= Math.max(anchor, pageNum); page++) next.add(page)
    } else {
      next.clear()
      next.add(pageNum)
    }
    setSelectedPages(next)
    onSelectionChange?.([...next])
  }

  const applyPageOrder = async (nextPages: number[]) => {
    if (!onPagesChange || isSaving || !nextPages.length) return
    if (nextPages.length === pageCount && nextPages.every((page, index) => page === index + 1)) return
    setEditError('')
    try {
      await onPagesChange(nextPages.map(page => page - 1))
    } catch (error) {
      console.error('Error updating PDF pages:', error)
      setEditError('Could not update this PDF. Your current file is still available.')
    }
  }

  const handleDeleteSelected = () => {
    void applyPageOrder(pages.filter(page => !selectedPages.has(page)))
  }

  const handleDuplicateSelected = () => {
    void applyPageOrder(pages.flatMap(page => selectedPages.has(page) ? [page, page] : [page]))
  }

  const handleMovePages = (direction: 'up' | 'down') => {
    const nextPages = [...pages]
    const movement = direction === 'up' ? -1 : 1
    const start = movement < 0 ? 1 : nextPages.length - 2
    for (let index = start; index >= 0 && index < nextPages.length; index -= movement) {
      const target = index + movement
      if (target >= 0 && target < nextPages.length && selectedPages.has(nextPages[index]) && !selectedPages.has(nextPages[target])) {
        [nextPages[index], nextPages[target]] = [nextPages[target], nextPages[index]]
      }
    }
    void applyPageOrder(nextPages)
  }

  const handleDrop = (targetPage: number, event: React.DragEvent) => {
    event.preventDefault()
    const page = draggedPage
    setDraggedPage(null)
    if (page === null || page === targetPage) return
    const nextPages = [...pages]
    nextPages.splice(page - 1, 1)
    nextPages.splice(targetPage - 1, 0, page)
    void applyPageOrder(nextPages)
  }

  if (!file) {
    return (
      <div className={`flex items-center justify-center h-full bg-gray-50 dark:bg-gray-900 ${className}`}>
        <div className="text-center">
          <div className="text-gray-400 text-lg mb-2">No PDF loaded</div>
          <div className="text-gray-500 text-sm">Upload a PDF file to organize its pages</div>
        </div>
      </div>
    )
  }

  if (loaded?.file !== file) {
    return (
      <div className={`flex items-center justify-center h-full bg-gray-50 dark:bg-gray-900 ${className}`}>
        <div role="status" className="text-center">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600 mx-auto mb-2"></div>
          <div className="text-gray-600 dark:text-gray-300">Opening PDF pages...</div>
        </div>
      </div>
    )
  }

  if (!pdf) {
    return (
      <div className={`flex items-center justify-center h-full bg-gray-50 dark:bg-gray-900 ${className}`}>
        <div role="alert" className="text-center">
          <div className="text-red-500 text-lg mb-2">Error</div>
          <div className="text-gray-600 dark:text-gray-300">Could not open this PDF. Try a readable copy.</div>
        </div>
      </div>
    )
  }

  return (
    <div className={`flex flex-col h-full bg-white dark:bg-gray-800 ${className}`}>
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 p-3 border-b border-gray-200 dark:border-gray-700">
        <div className="flex items-center space-x-2">
          <span className="text-sm font-medium text-gray-700 dark:text-gray-300">
            {selectedPages.size > 0 ? `${selectedPages.size} page(s) selected` : `${pageCount} pages`}
          </span>
        </div>

        <div className="flex items-center space-x-2">
          <button
            type="button"
            onClick={onUndo}
            disabled={isSaving || !onUndo}
            className="p-1 rounded hover:bg-gray-100 dark:hover:bg-gray-700 disabled:opacity-50 disabled:cursor-not-allowed"
            title="Undo page edit"
            aria-label="Undo page edit"
          >
            <Undo2 className="w-4 h-4" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={onRedo}
            disabled={isSaving || !onRedo}
            className="p-1 rounded hover:bg-gray-100 dark:hover:bg-gray-700 disabled:opacity-50 disabled:cursor-not-allowed"
            title="Redo page edit"
            aria-label="Redo page edit"
          >
            <Redo2 className="w-4 h-4" aria-hidden="true" />
          </button>

          <button
            onClick={() => handleMovePages('up')}
            disabled={isSaving || !onPagesChange || selectedPages.size === 0}
            className="p-1 rounded hover:bg-gray-100 dark:hover:bg-gray-700 disabled:opacity-50 disabled:cursor-not-allowed"
            title="Move up"
          >
            <ChevronUp className="w-4 h-4" />
          </button>

          <button
            onClick={() => handleMovePages('down')}
            disabled={isSaving || !onPagesChange || selectedPages.size === 0}
            className="p-1 rounded hover:bg-gray-100 dark:hover:bg-gray-700 disabled:opacity-50 disabled:cursor-not-allowed"
            title="Move down"
          >
            <ChevronDown className="w-4 h-4" />
          </button>

          <button
            onClick={handleDuplicateSelected}
            disabled={isSaving || !onPagesChange || selectedPages.size === 0}
            className="p-1 rounded hover:bg-gray-100 dark:hover:bg-gray-700 disabled:opacity-50 disabled:cursor-not-allowed"
            title="Duplicate"
          >
            <Copy className="w-4 h-4" />
          </button>

          <button
            onClick={handleDeleteSelected}
            disabled={isSaving || !onPagesChange || selectedPages.size === 0 || selectedPages.size === pageCount}
            className="p-1 rounded hover:bg-gray-100 dark:hover:bg-gray-700 disabled:opacity-50 disabled:cursor-not-allowed text-red-600 dark:text-red-400"
            title="Delete"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </div>

      {isSaving && <p role="status" className="px-3 py-2 text-sm">Updating PDF pages...</p>}
      {editError && <p role="alert" className="px-3 py-2 text-sm text-red-700 dark:text-red-300">{editError}</p>}

      {/* Thumbnails Grid */}
      <div
        className="flex-1 overflow-auto p-4"
      >
        <div ref={gridRef} className="grid grid-cols-2 gap-4">
          {pages.map(pageNum => (
            <button
              type="button"
              aria-label={`Select page ${pageNum}`}
              aria-pressed={selectedPages.has(pageNum)}
              key={pageNum}
              data-page-number={pageNum}
              className={`relative group cursor-pointer rounded-lg border-2 transition-all duration-200 ${
                selectedPages.has(pageNum)
                  ? 'border-blue-500 bg-blue-50 dark:bg-blue-900/20'
                  : 'border-transparent hover:border-gray-300 dark:hover:border-gray-600'
              } ${draggedPage === pageNum ? 'opacity-50' : ''}`}
              onClick={(e) => handlePageClick(pageNum, e)}
              draggable={!isSaving && !!onPagesChange}
              onDragStart={(event) => {
                setDraggedPage(pageNum)
                event.dataTransfer.effectAllowed = 'move'
                event.dataTransfer.setData('text/plain', String(pageNum))
              }}
              onDragEnd={() => setDraggedPage(null)}
              onDragOver={(event) => event.preventDefault()}
              onDrop={(e) => handleDrop(pageNum, e)}
            >
              <div className="p-2">
                <div className="relative grid aspect-[3/4] place-items-center rounded border bg-gray-50 dark:bg-gray-900">
                  {thumbnails[pageNum] && <img src={thumbnails[pageNum]} alt="" className="absolute inset-0 h-full w-full object-contain" />}
                  {thumbnails[pageNum] === null && <span className="px-1 text-xs text-gray-600 dark:text-gray-400">Preview unavailable</span>}
                </div>
                <div className="text-center text-xs text-gray-600 dark:text-gray-400 mt-1">
                  Page {pageNum}
                </div>
              </div>

              {/* Selection indicator */}
              {selectedPages.has(pageNum) && (
                <div className="absolute top-1 right-1 w-5 h-5 bg-blue-500 rounded-full flex items-center justify-center">
                  <div className="w-3 h-3 bg-white rounded-full"></div>
                </div>
              )}
            </button>
          ))}
        </div>
      </div>

      {/* Instructions */}
      <div className="p-3 border-t border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-900">
        <div className="text-xs text-gray-500 dark:text-gray-400 text-center">
          Select pages with a click or Space. Use Ctrl+Click for multiple pages, Shift+Click for a range, or drag to reorder.
        </div>
      </div>
    </div>
  )
}

export default PageOrganizer
