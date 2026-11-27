import { useEffect } from 'react'
import { create } from 'zustand'
import { X, CheckCircle, AlertCircle, Info, AlertTriangle } from 'lucide-react'

export type ToastType = 'success' | 'error' | 'warning' | 'info'

export interface ToastMessage {
  id: string
  type: ToastType
  title: string
  message?: string
  duration?: number
  action?: {
    label: string
    onClick: () => void
  }
}

interface ToastState {
  toasts: ToastMessage[]
  addToast: (toast: Omit<ToastMessage, 'id'>) => void
  removeToast: (id: string) => void
  clearAll: () => void
}

export const useToastStore = create<ToastState>((set, get) => ({
  toasts: [],
  
  addToast: (toast) => {
    const id = Math.random().toString(36).substring(2)
    const newToast: ToastMessage = {
      ...toast,
      id,
      duration: toast.duration ?? (toast.type === 'error' ? 0 : 5000) // Error toasts persist until dismissed
    }
    
    set(state => ({
      toasts: [...state.toasts, newToast]
    }))
    
    // Auto-remove after duration
    if (newToast.duration && newToast.duration > 0) {
      setTimeout(() => {
        get().removeToast(id)
      }, newToast.duration)
    }
  },
  
  removeToast: (id) => {
    set(state => ({
      toasts: state.toasts.filter(toast => toast.id !== id)
    }))
  },
  
  clearAll: () => {
    set({ toasts: [] })
  }
}))

// Hook for easy toast usage
export function useToast() {
  const { addToast, removeToast, clearAll } = useToastStore()
  
  return {
    toast: {
      success: (title: string, message?: string, options?: Partial<ToastMessage>) =>
        addToast({ type: 'success', title, message, ...options }),
      error: (title: string, message?: string, options?: Partial<ToastMessage>) =>
        addToast({ type: 'error', title, message, ...options }),
      warning: (title: string, message?: string, options?: Partial<ToastMessage>) =>
        addToast({ type: 'warning', title, message, ...options }),
      info: (title: string, message?: string, options?: Partial<ToastMessage>) =>
        addToast({ type: 'info', title, message, ...options })
    },
    dismissToast: removeToast,
    clearToasts: clearAll
  }
}

function ToastItem({ toast, onDismiss }: { toast: ToastMessage; onDismiss: () => void }) {
  const icons = {
    success: CheckCircle,
    error: AlertCircle,
    warning: AlertTriangle,
    info: Info
  }
  
  const colors = {
    success: 'bg-green-50 dark:bg-green-950 border-green-200 dark:border-green-800 text-green-800 dark:text-green-300',
    error: 'bg-red-50 dark:bg-red-950 border-red-200 dark:border-red-800 text-red-800 dark:text-red-300',
    warning: 'bg-yellow-50 dark:bg-yellow-950 border-yellow-200 dark:border-yellow-800 text-yellow-800 dark:text-yellow-300',
    info: 'bg-blue-50 dark:bg-blue-950 border-blue-200 dark:border-blue-800 text-blue-800 dark:text-blue-300'
  }
  
  const Icon = icons[toast.type]
  
  return (
    <div className={`pointer-events-auto flex w-full items-start gap-2 rounded-xl border py-2 pl-3 pr-2 shadow-lg ${colors[toast.type]}`}>
      <Icon aria-hidden="true" className="mt-1.5 h-4 w-4 shrink-0" />
      <div className="min-w-0 flex-1 py-0.5">
        <div role={toast.type === 'error' ? 'alert' : 'status'} className="break-words text-sm leading-5">
          <p className="font-semibold">{toast.title}</p>
          {toast.message && <p className="mt-0.5">{toast.message}</p>}
        </div>
        {toast.action && (
          <button
            type="button"
            onClick={toast.action.onClick}
            className="inline-flex min-h-11 items-center rounded-md text-sm font-medium underline hover:no-underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
          >
            {toast.action.label}
          </button>
        )}
      </div>
      <button
        type="button"
        aria-label="Dismiss notification"
        onClick={onDismiss}
        className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-md hover:bg-black/5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 dark:hover:bg-white/10"
      >
        <X aria-hidden="true" className="h-4 w-4" />
      </button>
    </div>
  )
}

export function Toast() {
  const { toasts, removeToast } = useToastStore()
  
  // Keyboard shortcut to clear all toasts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && toasts.length > 0) {
        useToastStore.getState().clearAll()
      }
    }
    
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [toasts.length])
  
  if (toasts.length === 0) return null
  
  return (
    <div className="pointer-events-none fixed inset-x-3 top-[7.75rem] z-50 flex flex-col gap-2 sm:left-auto sm:right-4 sm:w-[22rem] md:top-20">
      {toasts.map((toast) => (
        <ToastItem
          key={toast.id}
          toast={toast}
          onDismiss={() => removeToast(toast.id)}
        />
      ))}
    </div>
  )
}
