import { useState, useMemo, useEffect, useCallback, useRef } from "react"
import { Search, CheckCircle2, XCircle, Eye, Clock, Loader2 } from "lucide-react"
import { Card } from "@food/components/ui/card"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@food/components/ui/dialog"
import { adminAPI } from "@food/api"
import { toast } from "sonner"
const debugLog = (...args) => {}
const debugWarn = (...args) => {}
const debugError = (...args) => {}

const formatDetailDate = (value) => {
  if (!value) return "—"
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString()
}

const displayDetailValue = (value) => {
  if (value === null || value === undefined || value === "") return "—"
  if (typeof value === "boolean") return value ? "Yes" : "No"
  return String(value)
}

function DetailField({ label, value, full = false }) {
  return (
    <div className={full ? "col-span-full" : ""}>
      <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-gray-400">{label}</label>
      <p className="break-all whitespace-pre-wrap text-sm text-gray-900">{displayDetailValue(value)}</p>
    </div>
  )
}

function ImagePreviewRow({ images = [] }) {
  const list = (Array.isArray(images) ? images : []).filter((img) => img && typeof img === "string")
  if (!list.length) return null
  return (
    <div className="flex flex-wrap gap-3">
      {list.map((img, idx) => (
        <img
          key={idx}
          src={img}
          alt="Preview"
          className="h-20 w-20 cursor-zoom-in rounded-xl border border-gray-100 object-cover shadow-sm"
          onClick={() => window.open(img, "_blank")}
          onError={(e) => { e.target.style.display = "none" }}
        />
      ))}
    </div>
  )
}

export default function FoodApproval() {
  const [foodRequests, setFoodRequests] = useState([])
  const [loading, setLoading] = useState(true)
  const [searchQuery, setSearchQuery] = useState("")
  const [selectedRequest, setSelectedRequest] = useState(null)
  const [showDetailModal, setShowDetailModal] = useState(false)
  const [showRejectModal, setShowRejectModal] = useState(false)
  const [rejectReason, setRejectReason] = useState("")
  const [processing, setProcessing] = useState(false)
  const isMountedRef = useRef(true)
  const [restaurantFilter, setRestaurantFilter] = useState("")
  const [selectedIds, setSelectedIds] = useState(() => new Set())

  // Fetch pending food approval requests
  const fetchFoodRequests = useCallback(async ({ silent = false } = {}) => {
    try {
      if (!silent) {
        setLoading(true)
      }
      const response = await adminAPI.getPendingFoodApprovals({ limit: 1000 }) // default is 200
      const data = response?.data?.data?.requests || response?.data?.requests || []
      if (!isMountedRef.current) return
      setFoodRequests(data)
    } catch (error) {
      debugError('Error fetching food approval requests:', error)
      if (!isMountedRef.current) return
      if (!silent) {
        toast.error('Failed to load food approval requests')
      }
      setFoodRequests([])
    } finally {
      if (!silent && isMountedRef.current) {
        setLoading(false)
      }
    }
  }, [])

  useEffect(() => {
    isMountedRef.current = true
    fetchFoodRequests()

    const onFocus = () => fetchFoodRequests({ silent: true })
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        fetchFoodRequests({ silent: true })
      }
    }
    const onPageShow = () => fetchFoodRequests({ silent: true })

    const intervalId = setInterval(() => {
      if (document.visibilityState === "visible") {
        fetchFoodRequests({ silent: true })
      }
    }, 30000)

    window.addEventListener("focus", onFocus)
    window.addEventListener("pageshow", onPageShow)
    document.addEventListener("visibilitychange", onVisibility)

    return () => {
      isMountedRef.current = false
      clearInterval(intervalId)
      window.removeEventListener("focus", onFocus)
      window.removeEventListener("pageshow", onPageShow)
      document.removeEventListener("visibilitychange", onVisibility)
    }
  }, [fetchFoodRequests])

  // Restaurants that have something pending, with how many
  const restaurantOptions = useMemo(() => {
    const map = new Map()
    foodRequests.forEach((r) => {
      const entry = map.get(r.restaurantMongoId) || { id: r.restaurantMongoId, name: r.restaurantName || "Unknown", count: 0 }
      entry.count += 1
      map.set(r.restaurantMongoId, entry)
    })
    return [...map.values()].sort((a, b) => a.name.localeCompare(b.name))
  }, [foodRequests])

  // Filter requests based on restaurant and search query
  const filteredRequests = useMemo(() => {
    const inRestaurant = restaurantFilter
      ? foodRequests.filter((r) => r.restaurantMongoId === restaurantFilter)
      : foodRequests
    if (!searchQuery.trim()) {
      return inRestaurant
    }
    const query = searchQuery.toLowerCase().trim()
    return inRestaurant.filter((request) =>
      request.itemName?.toLowerCase().includes(query) ||
      request.category?.toLowerCase().includes(query) ||
      request.restaurantName?.toLowerCase().includes(query) ||
      request.restaurantId?.toLowerCase().includes(query) ||
      request.approvalStatus?.toLowerCase().includes(query) ||
      request.entityType?.toLowerCase().includes(query)
    )
  }, [foodRequests, searchQuery, restaurantFilter])

  const totalRequests = filteredRequests.length

  // Only rows that are on screen can be approved in bulk
  const actionable = filteredRequests.filter((r) => r.isActionable)
  const selected = actionable.filter((r) => selectedIds.has(String(r._id || r.id)))
  const allSelected = actionable.length > 0 && selected.length === actionable.length

  const toggleOne = (id) =>
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (!next.delete(id)) next.add(id)
      return next
    })
  const toggleAll = () =>
    setSelectedIds(allSelected ? new Set() : new Set(actionable.map((r) => String(r._id || r.id))))

  const handleBulkApprove = async () => {
    if (!selected.length || !window.confirm(`Approve ${selected.length} item(s)?`)) return
    try {
      setProcessing(true)
      const idsOf = (type) => selected.filter((r) => (r.entityType === "addon") === (type === "addon")).map((r) => String(r._id || r.id))
      const res = await adminAPI.bulkApproveFoodItems({ foodIds: idsOf("food"), addonIds: idsOf("addon") })
      toast.success(res?.data?.message || "Items approved")
      setSelectedIds(new Set())
      await fetchFoodRequests()
    } catch (error) {
      toast.error(error?.response?.data?.message || "Failed to approve the selected items")
    } finally {
      setProcessing(false)
    }
  }

  // Handle approve food item or addon
  const handleApprove = async (request) => {
    if (!request?.isActionable) return
    try {
      setProcessing(true)
      const id = request._id || request.id
      
      if (request.entityType === 'addon') {
        await adminAPI.approveRestaurantAddon(id)
        toast.success('Add-on approved successfully')
      } else {
        await adminAPI.approveFoodItem(id)
        toast.success('Food item approved successfully')
      }
      
      await fetchFoodRequests()
      setShowDetailModal(false)
      setSelectedRequest(null)
    } catch (error) {
      debugError('Error approving item:', error)
      toast.error(error?.response?.data?.message || 'Failed to approve item')
    } finally {
      setProcessing(false)
    }
  }

  // Handle reject food item or addon
  const handleReject = async () => {
    if (!selectedRequest?.isActionable) {
      setShowRejectModal(false)
      return
    }
    if (!rejectReason.trim()) {
      toast.error('Please provide a rejection reason')
      return
    }

    try {
      setProcessing(true)
      const id = selectedRequest._id || selectedRequest.id
      
      if (selectedRequest.entityType === 'addon') {
        await adminAPI.rejectRestaurantAddon(id, rejectReason)
        toast.success('Add-on rejected')
      } else {
        await adminAPI.rejectFoodItem(id, rejectReason)
        toast.success('Food item rejected')
      }
      
      await fetchFoodRequests()
      setShowRejectModal(false)
      setShowDetailModal(false)
      setSelectedRequest(null)
      setRejectReason("")
    } catch (error) {
      debugError('Error rejecting item:', error)
      toast.error(error?.response?.data?.message || 'Failed to reject item')
    } finally {
      setProcessing(false)
    }
  }

  // View food item details
  const handleViewDetails = (request) => {
    setSelectedRequest(request)
    setShowDetailModal(true)
  }

  // Open reject modal
  const handleRejectClick = (request) => {
    if (!request?.isActionable) return
    setSelectedRequest(request)
    setShowRejectModal(true)
  }

  return (
    <div className="p-6 space-y-4">
      {/* Page Header */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-2">
        <div className="flex items-center gap-2">
          <CheckCircle2 className="w-5 h-5 text-green-500" />
          <h1 className="text-lg sm:text-xl font-semibold text-gray-900">
            Food Approval
          </h1>
        </div>
      </div>

      {/* Food Approval List Section */}
      <Card className="border border-gray-200 shadow-sm">
        <div className="p-4">
          {/* Section Header */}
          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3 mb-4">
            <div className="flex items-center gap-2">
              <h2 className="text-base font-semibold text-gray-900">Pending Food & Add-on Approvals</h2>
              <span className="inline-flex items-center rounded-full bg-orange-100 px-3 py-1 text-xs font-medium text-orange-600">
                {totalRequests}
              </span>
            </div>
          </div>

          {/* Restaurant filter + search + bulk approve */}
          <div className="mb-4 flex flex-col gap-3 md:flex-row md:items-center">
            <select
              value={restaurantFilter}
              onChange={(e) => { setRestaurantFilter(e.target.value); setSelectedIds(new Set()) }}
              aria-label="Filter by restaurant"
              className="rounded-md border border-gray-300 bg-white px-3 py-1.5 text-sm md:w-64 focus:outline-none focus:border-[#16a34a]"
            >
              <option value="">All restaurants ({foodRequests.length})</option>
              {restaurantOptions.map((r) => (
                <option key={r.id} value={r.id}>{r.name} ({r.count})</option>
              ))}
            </select>
            <div className="relative flex-1">
              <span className="absolute inset-y-0 left-2.5 flex items-center text-gray-400">
                <Search className="w-4 h-4" />
              </span>
              <input
                type="text"
                placeholder="Search by name, category, restaurant or status"
                value={searchQuery}
                onChange={(e) => { setSearchQuery(e.target.value); setSelectedIds(new Set()) }}
                className="w-full rounded-md border border-gray-300 bg-white py-1.5 pl-9 pr-3 text-sm focus:outline-none focus:border-[#16a34a] focus:ring-1 focus:ring-[#16a34a]"
              />
            </div>
            <button
              type="button"
              onClick={handleBulkApprove}
              disabled={processing || !selected.length}
              className="inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-md bg-green-600 px-4 py-1.5 text-sm font-semibold text-white hover:bg-green-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {processing ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
              Approve selected ({selected.length})
            </button>
          </div>

          {/* Table */}
          {loading ? (
            <div className="flex items-center justify-center py-12">
              <Loader2 className="w-8 h-8 animate-spin text-[#16a34a]" />
            </div>
          ) : (
            <div className="border-t border-gray-200">
              <div className="w-full overflow-x-auto">
                <table className="min-w-full divide-y divide-gray-200 text-sm">
                  <thead style={{ backgroundColor: "rgba(0, 111, 189, 0.1)" }}>
                    <tr>
                      <th className="px-3 py-3 text-left">
                        <input type="checkbox" checked={allSelected} onChange={toggleAll} disabled={!actionable.length} aria-label="Select all" className="h-4 w-4 cursor-pointer accent-green-600" />
                      </th>
                      <th className="px-3 py-3 text-left text-xs font-semibold text-gray-700 uppercase tracking-wider">
                        S.No
                      </th>
                      <th className="px-3 py-3 text-left text-xs font-semibold text-gray-700 uppercase tracking-wider">
                        Restaurant
                      </th>
                      <th className="px-3 py-3 text-left text-xs font-semibold text-gray-700 uppercase tracking-wider">
                        Category
                      </th>
                      <th className="px-3 py-3 text-left text-xs font-semibold text-gray-700 uppercase tracking-wider">
                        Item Name
                      </th>
                      <th className="px-3 py-3 text-left text-xs font-semibold text-gray-700 uppercase tracking-wider">
                        Type
                      </th>
                      <th className="px-3 py-3 text-left text-xs font-semibold text-gray-700 uppercase tracking-wider">
                        Status
                      </th>
                      <th className="px-3 py-3 text-left text-xs font-semibold text-gray-700 uppercase tracking-wider">
                        Price
                      </th>
                      <th className="px-3 py-3 text-left text-xs font-semibold text-gray-700 uppercase tracking-wider">
                        Requested Date
                      </th>
                      <th className="px-3 py-3 text-right text-xs font-semibold text-gray-700 uppercase tracking-wider">
                        Action
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-200 bg-white">
                    {filteredRequests.length === 0 ? (
                      <tr>
                        <td colSpan="10" className="px-3 py-8 text-center text-sm text-gray-500">
                          {loading ? "Loading..." : "No food or add-on records found."}
                        </td>
                      </tr>
                    ) : (
                      filteredRequests.map((request, index) => (
                        <tr key={request._id || request.id} className="hover:bg-gray-50">
                          <td className="px-3 py-3">
                            <input
                              type="checkbox"
                              checked={selectedIds.has(String(request._id || request.id))}
                              onChange={() => toggleOne(String(request._id || request.id))}
                              disabled={!request.isActionable}
                              aria-label={`Select ${request.itemName}`}
                              className="h-4 w-4 cursor-pointer accent-green-600"
                            />
                          </td>
                          <td className="px-3 py-3 whitespace-nowrap text-sm text-gray-700 font-semibold">
                            {index + 1}
                          </td>
                          <td className="px-3 py-3 whitespace-nowrap">
                            <div className="text-sm">
                              <div className="font-semibold text-gray-900">{request.restaurantName || '-'}</div>
                              <div className="text-gray-500 text-xs">{request.restaurantId || '-'}</div>
                            </div>
                          </td>
                          <td className="px-3 py-3 whitespace-nowrap text-sm text-gray-700">
                            {request.category || '-'}
                          </td>
                          <td className="px-3 py-3 whitespace-nowrap text-sm text-gray-700 font-semibold">
                            {request.itemName || '-'}
                          </td>
                          <td className="px-3 py-3 whitespace-nowrap text-sm text-gray-700 capitalize text-center">
                            <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${request.entityType === 'addon' ? 'bg-purple-100 text-purple-700' : 'bg-blue-100 text-blue-700'}`}>
                                {request.entityType || 'food'}
                            </span>
                          </td>
                          <td className="px-3 py-3 whitespace-nowrap text-sm">
                            <span className={`inline-flex items-center rounded-full px-2.5 py-1 text-xs font-medium capitalize ${
                              request.isActionable
                                ? 'bg-amber-100 text-amber-700'
                                : String(request.approvalStatus || '').toLowerCase() === 'approved'
                                  ? 'bg-green-100 text-green-700'
                                  : 'bg-gray-100 text-gray-700'
                            }`}>
                              {request.approvalStatus || (request.isActionable ? 'pending' : 'active')}
                            </span>
                          </td>
                          <td className="px-3 py-3 whitespace-nowrap text-sm text-gray-700 font-semibold">
                            {request.price !== null && request.price !== undefined ? `Rs ${request.price}` : '-'}
                          </td>
                          <td className="px-3 py-3 whitespace-nowrap text-sm text-gray-500">
                            {request.requestedAt ? new Date(request.requestedAt).toLocaleDateString() : '-'}
                          </td>
                          <td className="px-3 py-3 whitespace-nowrap text-right text-sm">
                            <div className="flex justify-end gap-1.5">
                              <button
                                onClick={() => handleViewDetails(request)}
                                className="inline-flex h-7 w-7 items-center justify-center rounded-md text-white transition-colors"
                                style={{ backgroundColor: "#16a34a" }}
                                title="View Details"
                              >
                                <Eye className="w-4 h-4" />
                              </button>
                              <button
                                onClick={() => handleApprove(request)}
                                disabled={processing || !request.isActionable}
                                className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-green-600 text-white hover:bg-green-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                                title="Approve"
                              >
                                <CheckCircle2 className="w-4 h-4" />
                              </button>
                              <button
                                onClick={() => handleRejectClick(request)}
                                disabled={processing || !request.isActionable}
                                className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-red-600 text-white hover:bg-red-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                                title="Reject"
                              >
                                <XCircle className="w-4 h-4" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </Card>

      {/* Item Details Modal */}
      <Dialog open={showDetailModal} onOpenChange={setShowDetailModal}>
        <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto p-0 bg-white shadow-2xl rounded-2xl border-none">
          <DialogHeader className="p-6 pb-4 border-b border-gray-100 bg-slate-50/50">
            <DialogTitle className="text-xl font-bold text-gray-900">
              {selectedRequest?.entityType === 'addon' ? 'Add-on Details' : 'Food Item Details'}
            </DialogTitle>
            <DialogDescription className="text-sm text-gray-500 mt-1">
              Review item details before approval.
            </DialogDescription>
          </DialogHeader>
          {selectedRequest && (
            <div className="p-6 space-y-6">
              <div className="p-4 bg-blue-50/50 rounded-xl border border-blue-100/50 flex items-center justify-between gap-3">
                <div>
                  <h3 className="font-bold text-xs text-blue-700 uppercase tracking-wider mb-1">Restaurant</h3>
                  <p className="text-sm font-semibold text-gray-900">{selectedRequest.restaurantName || "—"}</p>
                  <p className="text-xs text-gray-500">Restaurant ID: {selectedRequest.restaurantId || "—"}</p>
                </div>
                <div className="px-3 py-1 bg-white rounded-full border border-blue-100 text-[10px] font-bold text-blue-600">
                  {selectedRequest.entityType === "addon" ? "Add-on" : "Food Item"}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <DetailField label="Item Name" value={selectedRequest.itemName || selectedRequest.name} />
                <DetailField label="Category" value={selectedRequest.category || selectedRequest.categoryName} />
                <DetailField label="Food Type" value={selectedRequest.foodType} />
                <DetailField label="Approval Status" value={selectedRequest.approvalStatus} />
                <DetailField
                  label="Price"
                  value={selectedRequest.price !== null && selectedRequest.price !== undefined ? `₹${selectedRequest.price}` : "—"}
                />
                <DetailField label="Available" value={selectedRequest.isAvailable !== false ? "Yes" : "No"} />
                <DetailField label="Preparation Time" value={selectedRequest.preparationTime} />
                <DetailField label="Requested On" value={formatDetailDate(selectedRequest.requestedAt)} />
                {selectedRequest.rejectionReason ? (
                  <DetailField label="Rejection Reason" value={selectedRequest.rejectionReason} full />
                ) : null}
                {selectedRequest.description ? (
                  <DetailField label="Description" value={selectedRequest.description} full />
                ) : null}
              </div>

              {Array.isArray(selectedRequest.variants) && selectedRequest.variants.length > 0 ? (
                <div>
                  <label className="mb-2 block text-[10px] font-bold uppercase tracking-wider text-gray-400">
                    Variants ({selectedRequest.variants.length})
                  </label>
                  <div className="overflow-x-auto rounded-xl border border-gray-100">
                    <table className="min-w-full text-sm">
                      <thead className="bg-slate-50 text-left text-xs uppercase text-gray-500">
                        <tr>
                          <th className="px-3 py-2">Name</th>
                          <th className="px-3 py-2">Price</th>
                          <th className="px-3 py-2">Unit</th>
                        </tr>
                      </thead>
                      <tbody>
                        {selectedRequest.variants.map((variant, idx) => (
                          <tr key={variant?.id || idx} className="border-t border-gray-100">
                            <td className="px-3 py-2">{variant?.name || "—"}</td>
                            <td className="px-3 py-2">₹{Number(variant?.price || 0)}</td>
                            <td className="px-3 py-2">{variant?.unit || "—"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : null}

              {selectedRequest.entityType === "addon" ? (
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div className="rounded-xl border border-purple-100 bg-purple-50/40 p-4">
                    <p className="mb-3 text-xs font-bold uppercase tracking-wider text-purple-700">Pending Submission</p>
                    <div className="space-y-3">
                      <DetailField label="Name" value={selectedRequest.draft?.name} />
                      <DetailField label="Price" value={selectedRequest.draft?.price !== undefined ? `₹${selectedRequest.draft.price}` : "—"} />
                      {selectedRequest.draft?.description ? (
                        <DetailField label="Description" value={selectedRequest.draft.description} full />
                      ) : null}
                      <ImagePreviewRow
                        images={[
                          ...(Array.isArray(selectedRequest.draft?.images) ? selectedRequest.draft.images : []),
                          ...(selectedRequest.draft?.image ? [selectedRequest.draft.image] : []),
                        ]}
                      />
                    </div>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4">
                    <p className="mb-3 text-xs font-bold uppercase tracking-wider text-slate-600">Currently Live</p>
                    <div className="space-y-3">
                      <DetailField label="Name" value={selectedRequest.published?.name} />
                      <DetailField label="Price" value={selectedRequest.published?.price !== undefined ? `₹${selectedRequest.published.price}` : "—"} />
                      {selectedRequest.published?.description ? (
                        <DetailField label="Description" value={selectedRequest.published.description} full />
                      ) : null}
                      <ImagePreviewRow
                        images={[
                          ...(Array.isArray(selectedRequest.published?.images) ? selectedRequest.published.images : []),
                          ...(selectedRequest.published?.image ? [selectedRequest.published.image] : []),
                        ]}
                      />
                    </div>
                  </div>
                </div>
              ) : null}

              {(() => {
                const allImages = (selectedRequest.images || []).filter((img) => img && typeof img === "string")
                if (selectedRequest.image && !allImages.includes(selectedRequest.image)) {
                  allImages.unshift(selectedRequest.image)
                }

                return allImages.length > 0 ? (
                  <div>
                    <label className="mb-2 block text-[10px] font-bold uppercase tracking-wider text-gray-400">
                      Images ({allImages.length})
                    </label>
                    <div className="flex flex-wrap gap-3">
                      {allImages.map((img, idx) => (
                        <img
                          key={idx}
                          src={img}
                          alt="Item preview"
                          className="h-24 w-24 cursor-zoom-in rounded-xl border border-gray-100 object-cover shadow-sm transition-transform hover:scale-105"
                          onClick={() => window.open(img, "_blank")}
                          onError={(e) => { e.target.style.display = "none" }}
                        />
                      ))}
                    </div>
                  </div>
                ) : null
              })()}
            </div>
          )}
          <DialogFooter className="p-6 pt-4 border-t border-gray-100 bg-slate-50/50 flex gap-2">
            <button
              type="button"
              onClick={() => setShowDetailModal(false)}
              className="px-6 py-2 text-sm font-semibold text-gray-600 bg-white border border-gray-200 rounded-xl hover:bg-gray-50 transition-colors"
            >
              Close
            </button>
            {selectedRequest?.isActionable && (
              <>
                <button
                  type="button"
                  onClick={() => handleRejectClick(selectedRequest)}
                  className="px-6 py-2 text-sm font-semibold text-white bg-red-500 rounded-xl hover:bg-red-600 shadow-lg shadow-red-200 transition-all active:scale-95"
                >
                  Reject
                </button>
                <button
                  type="button"
                  onClick={() => handleApprove(selectedRequest)}
                  disabled={processing}
                  className="px-6 py-2 text-sm font-semibold text-white bg-green-500 rounded-xl hover:bg-green-600 shadow-lg shadow-green-200 transition-all active:scale-95 disabled:opacity-50"
                >
                  {processing ? "Processing..." : "Approve Item"}
                </button>
              </>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Reject Confirmation Modal */}
      <Dialog open={showRejectModal} onOpenChange={setShowRejectModal}>
        <DialogContent className="max-w-md p-0 bg-white rounded-2xl border-none shadow-2xl">
          <DialogHeader className="p-6 pb-4 border-b border-gray-100 bg-red-50/30">
            <DialogTitle className="text-xl font-bold text-red-700 flex items-center gap-2">
                <XCircle className="w-5 h-5" />
                Reject Item
            </DialogTitle>
            <DialogDescription className="text-sm text-gray-500 mt-1">
              Please provide a clear reason for rejecting this {selectedRequest?.entityType || 'item'}.
            </DialogDescription>
          </DialogHeader>
          <div className="p-6">
            <div className="space-y-4">
              <div>
                <label htmlFor="rejectReason" className="block text-xs font-bold text-gray-400 uppercase tracking-wider mb-2">
                  Rejection Reason <span className="text-red-500">*</span>
                </label>
                <textarea
                  id="rejectReason"
                  value={rejectReason}
                  onChange={(e) => setRejectReason(e.target.value)}
                  placeholder="Tell the restaurant why this item was rejected..."
                  required
                  rows={4}
                  className="w-full rounded-xl border border-gray-200 bg-slate-50 px-4 py-3 text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-red-500/20 focus:border-red-500 transition-all"
                />
              </div>
            </div>
            <DialogFooter className="mt-6 flex gap-2">
              <button
                type="button"
                onClick={() => setShowRejectModal(false)}
                className="flex-1 px-4 py-2.5 text-sm font-bold text-gray-500 bg-white border border-gray-200 rounded-xl hover:bg-gray-50 transition-all"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleReject}
                disabled={processing || !rejectReason.trim()}
                className="flex-1 px-4 py-2.5 text-sm font-bold text-white bg-red-600 rounded-xl hover:bg-red-700 shadow-lg shadow-red-100 transition-all active:scale-95 disabled:opacity-50"
              >
                {processing ? "Processing..." : "Confirm Rejection"}
              </button>
            </DialogFooter>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}

