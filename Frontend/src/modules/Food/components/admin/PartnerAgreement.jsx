import { useState } from "react";
import apiClient from "@/services/api/axios";

/** Admin view of the partner terms a restaurant / seller ticked on the last onboarding step. */
export default function PartnerAgreement({ audience, acceptance }) {
  const [policy, setPolicy] = useState(null);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");

  if (!acceptance?.acceptedAt) {
    return (
      <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs font-semibold text-amber-800">
        Partner terms: no agreement recorded (submitted before the policy was turned on, or added by admin).
      </div>
    );
  }

  const toggle = async () => {
    setOpen(!open);
    if (open || policy) return;
    // The saved copy is what they agreed to. Older records have only the version number.
    if (acceptance.content) return setPolicy(acceptance);
    try {
      const res = await apiClient.get(`/partner-policy/${audience}`, { contextModule: "admin" });
      const current = res?.data?.data || {};
      if (current.active && current.version === acceptance.version) setPolicy(current);
      else setError("The policy text has changed since then and the old copy was not saved.");
    } catch {
      setError("Could not load the policy text.");
    }
  };

  return (
    <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-semibold text-emerald-800">
          ✓ Agreed to partner terms (version {acceptance.version}) on {new Date(acceptance.acceptedAt).toLocaleString("en-IN")}
        </p>
        <button type="button" onClick={toggle} aria-expanded={open} className="font-bold text-blue-600 hover:text-blue-700">
          {open ? "Hide policy" : "View policy"}
        </button>
      </div>
      {open && (
        <div className="mt-2 max-h-72 overflow-y-auto rounded-lg border border-emerald-100 bg-white p-3 text-slate-700">
          {policy ? (
            <>
              <p className="font-bold text-slate-900">{policy.title}</p>
              <p className="mt-2 whitespace-pre-wrap">{policy.content}</p>
              <p className="mt-3 font-semibold text-slate-900">☑ {policy.checkboxText}</p>
            </>
          ) : (
            <p>{error || "Loading..."}</p>
          )}
        </div>
      )}
    </div>
  );
}
