import { useEffect, useState } from "react";
import { toast } from "sonner";
import api from "@food/api";
import { Textarea } from "@food/components/ui/textarea";
import { legalHtmlToPlainText, plainTextToLegalHtml } from "@food/utils/legalContentFormat";

const URL = "/food/admin/pages-social-media/support_seller";
const field = "w-full px-4 py-2 border border-slate-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-orange-500/20";

/** What sellers see on /seller/legal/support. */
export default function SellerSupport() {
  const [form, setForm] = useState({ title: "Seller Support", contactNumber: "", email: "", content: "" });
  const [busy, setBusy] = useState(true);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    api.get(URL, { contextModule: "admin" })
      .then((res) => {
        const d = res.data?.data;
        if (d) setForm({ title: d.title || "Seller Support", contactNumber: d.contactNumber || "", email: d.email || "", content: legalHtmlToPlainText(d.content || "") });
        setLoaded(true);
      })
      // Save stays disabled, so a failed load can never overwrite the saved page with blanks.
      .catch(() => toast.error("Failed to load seller support"))
      .finally(() => setBusy(false));
  }, []);

  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api.put(URL, { ...form, content: plainTextToLegalHtml(form.content) }, { contextModule: "admin" });
      toast.success("Seller support saved");
    } catch (error) {
      toast.error(error.response?.data?.message || "Failed to save");
    } finally {
      setBusy(false);
    }
  };

  const input = (key, label, type = "text") => (
    <label className="block">
      <span className="block text-xs font-bold text-slate-500 uppercase mb-1">{label}</span>
      <input type={type} value={form[key]} onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))} className={field} />
    </label>
  );

  return (
    <div className="p-4 lg:p-6">
      <form onSubmit={save} className="max-w-3xl mx-auto bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Seller Support</h1>
          <p className="text-sm text-slate-600">Shown to sellers without login at /seller/legal/support</p>
        </div>
        {input("title", "Page title")}
        {input("contactNumber", "Support phone", "tel")}
        {input("email", "Support email", "email")}
        <label className="block">
          <span className="block text-xs font-bold text-slate-500 uppercase mb-1">Details</span>
          <Textarea value={form.content} onChange={(e) => setForm((f) => ({ ...f, content: e.target.value }))} className="min-h-[240px]" />
        </label>
        <button type="submit" disabled={busy || !loaded} className="px-6 py-2.5 rounded-xl bg-orange-500 text-white font-bold disabled:opacity-50">
          {busy ? "Please wait…" : "Save Changes"}
        </button>
      </form>
    </div>
  );
}
