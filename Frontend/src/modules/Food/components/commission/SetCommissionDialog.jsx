import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@food/components/ui/dialog"
import SetCommissionForm from "./SetCommissionForm"

/** `items` = rows of the Food / Add-on list ({ id, name, commission }); null = closed. */
export default function SetCommissionDialog({ items, onClose, onSaved }) {
  const one = items?.length === 1 ? items[0] : null
  return (
    <Dialog open={Boolean(items)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="bg-white p-6 sm:max-w-xl">
        <DialogHeader className="pr-12">
          <DialogTitle>Set commission: {one ? one.name : `${items?.length || 0} items`}</DialogTitle>
        </DialogHeader>
        {items && (
          <div className="space-y-3 py-2">
            <SetCommissionForm
              itemIds={items.map((i) => i.id)}
              initial={one?.commission?.own ? one.commission : null}
              onSaved={async () => { onClose(); await onSaved() }}
            />
            <p className="text-xs text-slate-500">
              Applies to new orders only. Items without their own commission use the restaurant's commission.
              If a restaurant's commission is switched off, no commission is taken on any of its items.
            </p>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
