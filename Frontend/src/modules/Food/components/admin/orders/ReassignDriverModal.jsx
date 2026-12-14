import { useState, useEffect } from "react"
import { Bike, Loader2, Search } from "lucide-react"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@food/components/ui/dialog"
import { Button } from "@food/components/ui/button"
import { adminAPI } from "@food/api"

export default function ReassignDriverModal({
  isOpen,
  onOpenChange,
  order,
  onConfirm,
  isProcessing,
}) {
  const [partners, setPartners] = useState([])
  const [selectedPartnerId, setSelectedPartnerId] = useState("")
  const [isLoadingPartners, setIsLoadingPartners] = useState(false)
  const [error, setError] = useState("")
  const [search, setSearch] = useState("")
  const [zoneName, setZoneName] = useState("")
  const orderKey = order?.id || order?._id

  useEffect(() => {
    if (!isOpen) {
      setSelectedPartnerId("")
      setError("")
      setSearch("")
      return
    }

    let cancelled = false
    const fetchPartners = async () => {
      setIsLoadingPartners(true)
      setError("")
      try {
        // Only drivers in the zone this order was placed in.
        const response = await adminAPI.getGigAssignableDrivers({ service: "food", id: orderKey })
        if (cancelled) return
        setPartners(response?.data?.data?.drivers || [])
        setZoneName(response?.data?.data?.zone || "")
      } catch {
        if (!cancelled) {
          setError("Failed to load delivery partners")
          setPartners([])
        }
      } finally {
        if (!cancelled) setIsLoadingPartners(false)
      }
    }

    fetchPartners()
    return () => {
      cancelled = true
    }
  }, [isOpen, orderKey])

  const handleConfirm = () => {
    if (!selectedPartnerId) {
      setError("Please select a delivery partner")
      return
    }
    onConfirm(selectedPartnerId)
  }

  const handleClose = () => {
    if (!isProcessing) {
      setSelectedPartnerId("")
      setError("")
      onOpenChange(false)
    }
  }

  if (!order) return null

  const currentDriverId =
    order.deliveryPartnerId ||
    order.dispatch?.deliveryPartnerId?._id ||
    order.dispatch?.deliveryPartnerId

  const query = search.trim().toLowerCase()
  const visiblePartners = partners.filter(
    (p) => !query || p.name.toLowerCase().includes(query) || p.phone.includes(query),
  )

  return (
    <Dialog open={isOpen} onOpenChange={handleClose}>
      <DialogContent className="lg:max-w-md">
        <DialogHeader className="border-b px-6 pb-4 pt-4 text-left">
          <DialogTitle className="flex items-center gap-2 text-lg font-bold text-slate-900">
            <Bike className="w-5 h-5 text-emerald-600" />
            {currentDriverId ? "Reassign Driver" : "Assign Driver"}
          </DialogTitle>
          <DialogDescription className="text-xs text-slate-500">
            Order <span className="font-semibold text-slate-700">{order.orderId}</span>
            {zoneName && <> · drivers in <span className="font-semibold text-slate-700">{zoneName}</span></>}
            {order.deliveryPartnerName && (
              <span className="block mt-1">
                Current driver: <span className="font-medium">{order.deliveryPartnerName}</span>
              </span>
            )}
          </DialogDescription>
        </DialogHeader>

        <div className="flex-1 space-y-3 overflow-y-auto px-6 py-4">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name or phone"
              aria-label="Search drivers"
              className="w-full rounded-xl border border-slate-200 py-2.5 pl-9 pr-3 text-sm outline-none focus:border-slate-900"
            />
          </div>
          {isLoadingPartners ? (
            <div className="flex items-center justify-center gap-2 py-8 text-sm text-slate-500">
              <Loader2 className="w-4 h-4 animate-spin" />
              Loading drivers...
            </div>
          ) : visiblePartners.length === 0 ? (
            <p className="py-8 text-center text-sm text-slate-500">
              {partners.length ? "No driver matches this search" : "No drivers in this order's zone right now"}
            </p>
          ) : (
            <div className="max-h-[45vh] divide-y overflow-y-auto rounded-xl border border-slate-200">
              {visiblePartners.map((partner) => {
                const isCurrent = String(partner._id) === String(currentDriverId)
                const picked = selectedPartnerId === partner._id
                return (
                  <button
                    key={partner._id}
                    type="button"
                    disabled={isCurrent || isProcessing}
                    aria-pressed={picked}
                    onClick={() => {
                      setSelectedPartnerId(partner._id)
                      setError("")
                    }}
                    className={`flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left disabled:opacity-50 ${picked ? "bg-slate-900 text-white" : "hover:bg-slate-50"}`}
                  >
                    <span>
                      <span className="flex items-center gap-2 text-sm font-bold">
                        <span className={`h-2 w-2 rounded-full ${partner.online ? "bg-emerald-500" : "bg-slate-300"}`} />
                        {partner.name}
                      </span>
                      <span className={`block text-xs ${picked ? "text-slate-300" : "text-slate-500"}`}>
                        {partner.phone}
                        {partner.vehicle ? ` · ${partner.vehicle}` : ""}
                      </span>
                    </span>
                    <span className="shrink-0 text-[11px] font-semibold">
                      {isCurrent ? "Current" : partner.online ? "Online" : "Offline"}
                    </span>
                  </button>
                )
              })}
            </div>
          )}
          {error && <p className="text-sm text-red-600">{error}</p>}
        </div>

        <div className="flex justify-end gap-2 border-t px-6 py-3">
          <Button variant="outline" onClick={handleClose} disabled={isProcessing}>
            Cancel
          </Button>
          <Button
            onClick={handleConfirm}
            disabled={isProcessing || isLoadingPartners || !selectedPartnerId}
            className="bg-emerald-600 hover:bg-emerald-700"
          >
            {isProcessing ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin mr-2" />
                Assigning...
              </>
            ) : (
              "Assign Driver"
            )}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
