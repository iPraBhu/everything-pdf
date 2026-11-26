import React, { useEffect, useState, useRef } from 'react'
import { Trash2, Copy, ChevronUp, ChevronDown } from 'lucide-react'

import { getPageThumbnail, loadPDFDocument } from '../lib/pdf'

interface PageThumbnail {
  pageNum: number
  image: string
}

interface PageOrganizerProps {
  file?: File
  className?: string
  onPagesChange?: (pages: number[]) => Promise<void>
  onSelectionChange?: (selectedPages: number[]) => void
}

export const PageOrganizer: React.FC<PageOrganizerProps> = ({
  file,
  className = '',
  onPagesChange,
  onSelectionChange
}) => {
  const [loadedFile, setLoadedFile] = useState<File>()
  const [thumbnails, setThumbnails] = useState<PageThumbnail[]>([])
  const [selectedPages, setSelectedPages] = useState<Set<number>>(new Set())
  const [draggedPage, setDraggedPage] = useState<number | null>(null)
  const [loadError, setLoadError] = useState('')
  const [editError, setEditError] = useState('')
  const [isSaving, setIsSaving] = useState(false)
  const saving = useRef(false)

  useEffect(() => {
    if (!file) return
    let cancelled = false
    setSelectedPages(new Set())
    setLoadError('')
    setEditError('')

    const load = async () => {
      try {
        const document = await loadPDFDocument(new Uint8Array(await file.arrayBuffer()))
        try {
          const images: PageThumbnail[] = []
          for (let pageNum = 1; pageNum <= document.numPages && !cancelled; pageNum++) {
            images.push({ pageNum, image: await getPageThumbnail(await document.getPage(pageNum)) })
          }
          if (!cancelled) setThumbnails(images)
        } finally {
          await document.destroy()
        }
      } catch (error) {
        if (!cancelled) {
          console.error('Error loading thumbnails:', error)
          setLoadError('Could not load page thumbnails. Reopen a readable PDF to try again.')
        }
      } finally {
        if (!cancelled) setLoadedFile(file)
      }
    }
    void load()
    return () => { cancelled = true }
  }, [file])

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

  const applyPageOrder = async (pages: number[]) => {
    if (!onPagesChange || saving.current || !pages.length) return
    if (pages.length === thumbnails.length && pages.every((page, index) => page === index + 1)) return
    saving.current = true
    setIsSaving(true)
    setEditError('')
    try {
      await onPagesChange(pages.map(page => page - 1))
    } catch (error) {
      console.error('Error updating PDF pages:', error)
      setEditError('Could not update this PDF. Your current file is still available.')
    } finally {
      saving.current = false
      setIsSaving(false)
    }
  }

  const handleDeleteSelected = () => {
    void applyPageOrder(thumbnails.map(page => page.pageNum).filter(page => !selectedPages.has(page)))
  }

  const handleDuplicateSelected = () => {
    void applyPageOrder(thumbnails.flatMap(({ pageNum }) => selectedPages.has(pageNum) ? [pageNum, pageNum] : [pageNum]))
  }

  const handleMovePages = (direction: 'up' | 'down') => {
    const pages = thumbnails.map(page => page.pageNum)
    const movement = direction === 'up' ? -1 : 1
    const start = movement < 0 ? 1 : pages.length - 2
    for (let index = start; index >= 0 && index < pages.length; index -= movement) {
      const target = index + movement
      if (target >= 0 && target < pages.length && selectedPages.has(pages[index]) && !selectedPages.has(pages[target])) {
        [pages[index], pages[target]] = [pages[target], pages[index]]
      }
    }
    void applyPageOrder(pages)
  }

  const handleDrop = (targetPage: number, event: React.DragEvent) => {
    event.preventDefault()
    const page = draggedPage
    setDraggedPage(null)
    if (page === null || page === targetPage) return
    const pages = thumbnails.map(item => item.pageNum)
    pages.splice(page - 1, 1)
    pages.splice(targetPage - 1, 0, page)
    void applyPageOrder(pages)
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

  if (loadedFile !== file) {
    return (
      <div className={`flex items-center justify-center h-full bg-gray-50 dark:bg-gray-900 ${className}`}>
        <div role="status" className="text-center">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600 mx-auto mb-2"></div>
          <div className="text-gray-600 dark:text-gray-300">Loading page thumbnails...</div>
        </div>
      </div>
    )
  }

  if (loadError) {
    return (
      <div className={`flex items-center justify-center h-full bg-gray-50 dark:bg-gray-900 ${className}`}>
        <div role="alert" className="text-center">
          <div className="text-red-500 text-lg mb-2">Error</div>
          <div className="text-gray-600 dark:text-gray-300">{loadError}</div>
        </div>
      </div>
    )
  }

  return (
    <div className={`flex flex-col h-full bg-white dark:bg-gray-800 ${className}`}>
      {/* Toolbar */}
      <div className="flex items-center justify-between p-3 border-b border-gray-200 dark:border-gray-700">
        <div className="flex items-center space-x-2">
          <span className="text-sm font-medium text-gray-700 dark:text-gray-300">
            {selectedPages.size > 0 ? `${selectedPages.size} page(s) selected` : `${thumbnails.length} pages`}
          </span>
        </div>

        <div className="flex items-center space-x-2">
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
            disabled={isSaving || !onPagesChange || selectedPages.size === 0 || selectedPages.size === thumbnails.length}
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
        <div className="grid grid-cols-2 gap-4">
          {thumbnails.map((thumbnail) => (
            <button
              type="button"
              aria-label={`Select page ${thumbnail.pageNum}`}
              aria-pressed={selectedPages.has(thumbnail.pageNum)}
              key={thumbnail.pageNum}
              className={`relative group cursor-pointer rounded-lg border-2 transition-all duration-200 ${
                selectedPages.has(thumbnail.pageNum)
                  ? 'border-blue-500 bg-blue-50 dark:bg-blue-900/20'
                  : 'border-transparent hover:border-gray-300 dark:hover:border-gray-600'
              } ${draggedPage === thumbnail.pageNum ? 'opacity-50' : ''}`}
              onClick={(e) => handlePageClick(thumbnail.pageNum, e)}
              draggable={!isSaving && !!onPagesChange}
              onDragStart={(event) => {
                setDraggedPage(thumbnail.pageNum)
                event.dataTransfer.effectAllowed = 'move'
                event.dataTransfer.setData('text/plain', String(thumbnail.pageNum))
              }}
              onDragEnd={() => setDraggedPage(null)}
              onDragOver={(event) => event.preventDefault()}
              onDrop={(e) => handleDrop(thumbnail.pageNum, e)}
            >
              <div className="p-2">
                <img src={thumbnail.image} alt="" className="mx-auto max-w-full rounded border" />
                <div className="text-center text-xs text-gray-600 dark:text-gray-400 mt-1">
                  Page {thumbnail.pageNum}
                </div>
              </div>

              {/* Selection indicator */}
              {selectedPages.has(thumbnail.pageNum) && (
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
