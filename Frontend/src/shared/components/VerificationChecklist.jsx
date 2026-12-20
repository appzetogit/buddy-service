import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { uploadAPI } from "@food/api";
import apiClient from "@food/api/axios";

const NUMBER_LABEL = { fssai: "FSSAI number", shopLicense: "Licence number", pan: "PAN number", gst: "GSTIN", aadhaar: "Aadhaar number", drivingLicense: "Licence number" };

/**
 * Document checklist for a restaurant / seller / driver.
 *
 * Admin views pass `admin` and `url` = ".../<id>" and get the Full Approve button.
 * Partner panels pass their own `url`; the card only appears while something legal is pending.
 */
export default function VerificationChecklist({ url, fullApproveUrl, admin = false, client = apiClient, module, className = "", onOpen }) {
  const [data, setData] = useState(null);
  const [openKey, setOpenKey] = useState("");
  const [number, setNumber] = useState("");
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const config = module ? { contextModule: module } : {};

  const load = useCallback(async () => {
    try {
      const res = await client.get(`${url}/verification`, module ? { contextModule: module } : {});
      setData(res.data?.data || null);
    } catch {
      setData(null);
    }
  }, [client, url, module]);

  useEffect(() => {
    setData(null);
    setOpenKey("");
    load();
  }, [load]);

  if (!data) return null;
  const held = data.docsHold;
  const pending = data.pending || [];
  if (!admin && !held && pending.length === 0) return null;

  // Small one-line version for screens with no room (driver home): tap to open the full list.
  if (onOpen) {
    return (
      <button type="button" onClick={onOpen} className={`w-full rounded-xl bg-amber-100 px-3 py-2 text-left text-xs font-semibold text-amber-900 ${className}`}>
        {held ? "Account on hold. You cannot take new orders until admin's final approval." : "Some documents are pending."} Tap to view.
      </button>
    );
  }

  const fail = (error) => toast.error(error?.response?.data?.message || error?.message || "Something went wrong");

  const save = async (item) => {
    setBusy(true);
    try {
      let fileUrl = "";
      if (file) {
        const res = await uploadAPI.uploadMedia(file, { folder: "documents" });
        fileUrl = res.data?.data?.url || res.data?.url || "";
        if (!fileUrl) throw new Error("Upload failed, please try again");
      }
      const res = await client.put(`${url}/verification/${item.key}`, { number, url: fileUrl }, config);
      setData(res.data?.data || data);
      setOpenKey("");
      toast.success(`${item.label} saved`);
      window.dispatchEvent(new Event("verification-changed"));
    } catch (error) {
      fail(error);
    } finally {
      setBusy(false);
    }
  };

  const fullApprove = async () => {
    const warning = pending.length ? `Still missing: ${pending.join(", ")}.\n\n` : "";
    if (!window.confirm(`${warning}Full Approve? This makes them live for customers / orders.`)) return;
    setBusy(true);
    try {
      const res = await client.post(fullApproveUrl || `${url}/full-approve`, {}, config);
      setData(res.data?.data || data);
      toast.success("Fully approved");
      window.dispatchEvent(new Event("verification-changed"));
    } catch (error) {
      fail(error);
    } finally {
      setBusy(false);
    }
  };

  const holdAccount = async () => {
    if (!window.confirm("Put on hold? Customers stop seeing them and no new orders will come. Running orders continue; orders waiting for a switched-off restaurant are cancelled and refunded.")) return;
    setBusy(true);
    try {
      const res = await client.post(`${url}/hold`, {}, config);
      setData(res.data?.data || data);
      toast.success("Put on hold");
      window.dispatchEvent(new Event("verification-changed"));
    } catch (error) {
      fail(error);
    } finally {
      setBusy(false);
    }
  };

  const full = data.approved && !held;

  return (
    <section className={`rounded-xl border border-slate-200 bg-white p-4 text-left text-slate-900 ${className}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-bold">Document verification</h3>
        <div className="flex flex-wrap gap-2 text-[11px] font-semibold">
          <span className={`rounded-full px-2.5 py-1 ${full ? "bg-green-100 text-green-700" : "bg-amber-100 text-amber-800"}`}>
            {full ? "Full approved" : data.approved ? "On hold" : "Not approved yet"}
          </span>
          <span className="rounded-full bg-slate-100 px-2.5 py-1 text-slate-600">{data.percent}% complete</span>
        </div>
      </div>

      {!admin && (
        <p className="mt-2 rounded-lg bg-amber-50 p-2.5 text-xs text-amber-900">
          {held && pending.length === 0
            ? "Your account is on hold. Customers cannot see you and no new orders will come until admin approves it again."
            : held
            ? "You can set up your account, but customers cannot see you and no orders will come until the pending documents are uploaded and admin gives final approval."
            : "Please upload the pending documents."}
        </p>
      )}

      <ul className="mt-3 divide-y divide-slate-100">
        {data.items.map((item) => (
          <li key={item.key} className="py-2.5">
            <div className="flex items-center gap-2.5">
              <input type="checkbox" checked={item.done} readOnly tabIndex={-1} aria-label={`${item.label} ${item.done ? "done" : "missing"}`} className="h-4 w-4 accent-green-600" />
              <span className="min-w-0 flex-1 text-sm">
                {item.label}
                <span className="ml-2 text-[11px] text-slate-500">{item.required ? "required" : "optional"}</span>
                {item.number && <span className="block truncate text-[11px] text-slate-500">{item.number}</span>}
              </span>
              <span className={`text-[11px] font-semibold ${item.done ? "text-green-700" : item.required ? "text-red-600" : "text-slate-400"}`}>
                {item.done ? "Done" : "Missing"}
              </span>
              {item.image && (
                <a href={item.image} target="_blank" rel="noreferrer" className="text-[11px] font-semibold text-blue-600 underline">View</a>
              )}
              {(admin || !item.done || held) && (
                <button
                  type="button"
                  className="rounded-md border border-slate-200 px-2.5 py-1 text-[11px] font-semibold hover:bg-slate-50"
                  onClick={() => {
                    setOpenKey(openKey === item.key ? "" : item.key);
                    setNumber(item.number);
                    setFile(null);
                  }}
                >
                  {openKey === item.key ? "Close" : item.done ? "Change" : "Add"}
                </button>
              )}
            </div>

            {openKey === item.key && (
              <div className="mt-2 flex flex-wrap items-center gap-2 pl-6">
                {item.needsNumber && (
                  <input
                    value={number}
                    onChange={(e) => setNumber(e.target.value.toUpperCase())}
                    placeholder={NUMBER_LABEL[item.key]}
                    aria-label={NUMBER_LABEL[item.key]}
                    className="min-w-[160px] flex-1 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm"
                  />
                )}
                {item.needsImage && (
                  <input type="file" accept="image/*,application/pdf" aria-label={`${item.label} photo or PDF`} onChange={(e) => setFile(e.target.files?.[0] || null)} className="max-w-full text-xs" />
                )}
                <button type="button" disabled={busy} onClick={() => save(item)} className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50">
                  {busy ? "Saving..." : "Save"}
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>

      {admin && data.approved && held && (
        <button type="button" disabled={busy} onClick={fullApprove} className="mt-3 w-full rounded-lg bg-green-600 py-2 text-sm font-bold text-white hover:bg-green-700 disabled:opacity-50">
          Full Approve
        </button>
      )}
      {admin && full && (
        <button type="button" disabled={busy} onClick={holdAccount} className="mt-3 w-full rounded-lg border border-red-200 py-2 text-sm font-bold text-red-600 hover:bg-red-50 disabled:opacity-50">
          Put on hold
        </button>
      )}
      {admin && !data.approved && (
        <p className="mt-2 text-xs text-slate-500">
          Approve the joining request first. If a required document is missing, they get limited approval until you press Full Approve.
        </p>
      )}
    </section>
  );
}
