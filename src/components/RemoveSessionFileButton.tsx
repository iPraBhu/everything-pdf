import { X } from 'lucide-react'

export function RemoveSessionFileButton({ name, onRemove }: { name: string; onRemove: () => void }) {
  return (
    <button type="button" aria-label={`Remove ${name} from session`} onClick={onRemove}
      className="btn btn-ghost shrink-0 gap-1.5 whitespace-nowrap px-2 text-xs">
      <X className="size-4" aria-hidden="true" />
      Remove
    </button>
  )
}
