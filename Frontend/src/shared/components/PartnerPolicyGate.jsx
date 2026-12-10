import { useEffect, useRef, useState } from "react"
import apiClient from "@/services/api/axios"

/**
 * Last step of partner onboarding: shows the terms the admin wrote and asks for acceptance.
 * Calls onAccept({ version }) once accepted, or onAccept(null) straight away when no policy is active.
 * The checkbox unlocks only after the partner has scrolled to the end of the text.
 */
export default function PartnerPolicyGate({ audience, open, contextModule, onAccept, onClose }) {
  const [policy, setPolicy] = useState(null)
  const [error, setError] = useState("")
  const [checked, setChecked] = useState(false)
  const [readAll, setReadAll] = useState(false)
  const boxRef = useRef(null)
  const acceptRef = useRef(onAccept)
  acceptRef.current = onAccept

  useEffect(() => {
    if (!open) return undefined
    let cancelled = false
    setPolicy(null)
    setError("")
    setChecked(false)
    setReadAll(false)
    apiClient
      .get(`/partner-policy/${audience}`, { contextModule })
      .then((res) => {
        if (cancelled) return
        const data = res?.data?.data
        if (data?.active) setPolicy(data)
        else acceptRef.current(null)
      })
      .catch(() => !cancelled && setError("Could not load the terms. Please try again."))
    return () => {
      cancelled = true
    }
  }, [open, audience, contextModule])

  // Short text that needs no scrolling counts as read.
  useEffect(() => {
    const el = boxRef.current
    if (policy && el && el.scrollHeight <= el.clientHeight + 4) setReadAll(true)
  }, [policy])

  if (!open) return null

  const onScroll = (e) => {
    const el = e.currentTarget
    if (el.scrollTop + el.clientHeight >= el.scrollHeight - 8) setReadAll(true)
  }

  return (
    <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-black/60 p-3">
      <div className="flex max-h-[92vh] w-full max-w-2xl flex-col rounded-2xl bg-white shadow-xl">
        <div className="flex items-center justify-between border-b px-4 py-3">
          <h2 className="text-base font-bold text-slate-900">{policy?.title || "Terms & Conditions"}</h2>
          <button type="button" onClick={onClose} className="text-sm font-semibold text-slate-500" aria-label="Close">
            ✕
          </button>
        </div>

        {error ? (
          <p className="p-6 text-center text-sm text-red-600">{error}</p>
        ) : !policy ? (
          <p className="p-6 text-center text-sm text-slate-500">Loading…</p>
        ) : (
          <>
            <div ref={boxRef} onScroll={onScroll} className="min-h-[200px] flex-1 overflow-y-auto whitespace-pre-wrap px-4 py-3 text-sm leading-relaxed text-slate-700">
              {policy.content}
            </div>
            <div className="space-y-3 border-t px-4 py-3">
              {!readAll ? <p className="text-xs text-amber-700">Scroll to the end of the terms to continue.</p> : null}
              <label className={`flex items-start gap-2 text-sm ${readAll ? "text-slate-800" : "text-slate-400"}`}>
                <input type="checkbox" className="mt-0.5" disabled={!readAll} checked={checked} onChange={(e) => setChecked(e.target.checked)} />
                <span>{policy.checkboxText}</span>
              </label>
              <button
                type="button"
                disabled={!checked || !readAll}
                onClick={() => onAccept({ version: policy.version })}
                className="w-full rounded-xl bg-green-600 py-3 text-sm font-bold text-white disabled:cursor-not-allowed disabled:opacity-40"
              >
                {policy.buttonText}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
