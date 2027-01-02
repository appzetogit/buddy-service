import { useEffect, useState } from "react";
import { BellRing, Loader2, Search, Send, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { adminAPI } from "@food/api";

const TARGET_OPTIONS = [
  { value: "ALL", label: "All" },
  { value: "USER", label: "Users" },
  { value: "RESTAURANT", label: "Restaurants" },
  { value: "DELIVERY", label: "Delivery Partners" },
  { value: "SELLER", label: "Sellers" },
  { value: "CUSTOM", label: "Particular Persons" },
];

const PERSON_LABEL = {
  USER: "User",
  DELIVERY_PARTNER: "Delivery Partner",
  RESTAURANT: "Restaurant",
  SELLER: "Seller",
};

const errorOf = (error, fallback) => error?.response?.data?.message || fallback;

const targetText = (item) => {
  const names = (item?.targets || []).map((t) => `${t.label || "No name"} (${PERSON_LABEL[t.ownerType] || t.ownerType})`);
  if (item?.targetType !== "CUSTOM" || !names.length) return item?.targetLabel || item?.targetType;
  return names.slice(0, 3).join(", ") + (names.length > 3 ? ` +${names.length - 3} more` : "");
};

const toDateLabel = (value) => {
  const date = value ? new Date(value) : null;
  if (!date || Number.isNaN(date.getTime())) return "N/A";
  return date.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });
};

export default function NotificationBroadcast({
  targetOptions = TARGET_OPTIONS,
  personTypes = ["USER", "DELIVERY_PARTNER", "RESTAURANT", "SELLER"],
}) {
  const allTarget = targetOptions[0].value;
  const [form, setForm] = useState({
    title: "",
    message: "",
    targetType: allTarget,
  });
  const [history, setHistory] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [recipientLoading, setRecipientLoading] = useState(false);
  const [search, setSearch] = useState("");
  const [personType, setPersonType] = useState(personTypes[0]);
  const [recipients, setRecipients] = useState([]);
  const [selectedRecipients, setSelectedRecipients] = useState([]);

  const loadHistory = async () => {
    try {
      setHistoryLoading(true);
      const response = await adminAPI.getBroadcastNotifications({ page: 1, limit: 50 });
      setHistory(response?.data?.data?.items || []);
    } catch (error) {
      setHistory([]);
      toast.error(errorOf(error, "Could not load the history"));
    } finally {
      setHistoryLoading(false);
    }
  };

  useEffect(() => {
    loadHistory();
  }, []);

  // The server searches, so everyone can be found, not only the first page of each list.
  useEffect(() => {
    if (form.targetType !== "CUSTOM") return undefined;
    let alive = true;
    setRecipientLoading(true);
    const timer = setTimeout(async () => {
      try {
        const res = await adminAPI.searchBroadcastRecipients({ ownerType: personType, search: search.trim() });
        if (alive) setRecipients(res?.data?.data?.items || []);
      } catch (error) {
        if (!alive) return;
        setRecipients([]);
        toast.error(errorOf(error, "Could not load the list"));
      } finally {
        if (alive) setRecipientLoading(false);
      }
    }, 300);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [form.targetType, personType, search]);

  useEffect(() => {
    if (form.targetType !== "CUSTOM") {
      setSelectedRecipients([]);
      setSearch("");
    }
  }, [form.targetType]);

  const selectedKeys = new Set(selectedRecipients.map((item) => `${item.ownerType}:${item.ownerId}`));

  const toggleRecipient = (recipient) => {
    const key = `${recipient.ownerType}:${recipient.ownerId}`;
    setSelectedRecipients((prev) =>
      prev.some((item) => `${item.ownerType}:${item.ownerId}` === key)
        ? prev.filter((item) => `${item.ownerType}:${item.ownerId}` !== key)
        : [...prev, recipient]
    );
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (!form.title.trim() || !form.message.trim()) {
      toast.error("Write a title and a message first");
      return;
    }
    if (form.targetType === "CUSTOM" && selectedRecipients.length === 0) {
      toast.error("Select at least one person");
      return;
    }

    try {
      setSubmitting(true);
      const res = await adminAPI.createBroadcastNotification({
        title: form.title.trim(),
        message: form.message.trim(),
        targetType: form.targetType,
        targets: selectedRecipients.map(({ ownerType, ownerId }) => ({ ownerType, ownerId })),
      });
      const sent = res?.data?.data?.broadcast?.targetCount || 0;
      toast.success(`Notification sent to ${sent} ${sent === 1 ? "person" : "people"}`);
      setForm({ title: "", message: "", targetType: allTarget });
      setSelectedRecipients([]);
      setSearch("");
      window.dispatchEvent(new Event("adminBroadcastUpdated"));
      await loadHistory();
    } catch (error) {
      toast.error(errorOf(error, "Notification could not be sent"));
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (id) => {
    if (!id) return;
    try {
      await adminAPI.deleteBroadcastNotification(id);
      window.dispatchEvent(new Event("adminBroadcastUpdated"));
      await loadHistory();
      toast.success("Notification deleted");
    } catch (error) {
      toast.error(errorOf(error, "Could not delete the notification"));
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-3xl border border-slate-200 shadow-sm p-6">
        <div className="flex items-start gap-4 mb-6">
          <div className="w-12 h-12 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center">
            <BellRing className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-slate-900">Broadcast Notification</h1>
            <p className="text-sm text-slate-500 mt-1">
              Send one notification to all, role-based, or selected recipients. It is deleted for everyone after 48 hours.
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <label className="block">
              <span className="text-sm font-semibold text-slate-700">Title</span>
              <input
                value={form.title}
                onChange={(event) => setForm((prev) => ({ ...prev, title: event.target.value }))}
                placeholder="Enter notification title"
                className="mt-2 w-full rounded-2xl border border-slate-200 px-4 py-3 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
              />
            </label>

            <label className="block">
              <span className="text-sm font-semibold text-slate-700">Target Type</span>
              <select
                value={form.targetType}
                onChange={(event) => setForm((prev) => ({ ...prev, targetType: event.target.value }))}
                className="mt-2 w-full rounded-2xl border border-slate-200 px-4 py-3 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
              >
                {targetOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <label className="block">
            <span className="text-sm font-semibold text-slate-700">Message</span>
            <textarea
              value={form.message}
              onChange={(event) => setForm((prev) => ({ ...prev, message: event.target.value }))}
              placeholder="Enter notification message"
              rows={5}
              className="mt-2 w-full rounded-2xl border border-slate-200 px-4 py-3 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 resize-y"
            />
          </label>

          {form.targetType === "CUSTOM" && (
            <div className="rounded-3xl border border-slate-200 bg-slate-50/80 p-4 space-y-4">
              <div className="flex flex-wrap gap-2">
                {personTypes.map((type) => (
                  <button
                    key={type}
                    type="button"
                    aria-pressed={personType === type}
                    onClick={() => setPersonType(type)}
                    className={`rounded-lg border px-4 py-2 text-sm font-semibold ${personType === type ? "border-green-700 bg-green-700 text-white" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"}`}
                  >
                    {PERSON_LABEL[type]}s
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3">
                <Search className="w-4 h-4 text-slate-400" />
                <input
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder={`Search ${PERSON_LABEL[personType].toLowerCase()} by name, phone or email`}
                  className="w-full text-sm bg-transparent outline-none"
                />
              </div>

              <div className="text-xs font-medium text-slate-500">
                Selected recipients: {selectedRecipients.length}
              </div>
              {selectedRecipients.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {selectedRecipients.map((item) => (
                    <button
                      key={`${item.ownerType}:${item.ownerId}`}
                      type="button"
                      onClick={() => toggleRecipient(item)}
                      aria-label={`Remove ${item.label}`}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700"
                    >
                      {item.label} ({PERSON_LABEL[item.ownerType]}) <X className="h-3.5 w-3.5" />
                    </button>
                  ))}
                </div>
              )}

              <div className="max-h-72 overflow-y-auto rounded-2xl border border-slate-200 bg-white divide-y divide-slate-100">
                {recipientLoading ? (
                  <div className="p-6 text-sm text-slate-500 flex items-center gap-2">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Loading recipients...
                  </div>
                ) : recipients.length === 0 ? (
                  <div className="p-6 text-sm text-slate-500">No recipients found.</div>
                ) : (
                  recipients.map((recipient) => {
                    const key = `${recipient.ownerType}:${recipient.ownerId}`;
                    const checked = selectedKeys.has(key);
                    return (
                      <label
                        key={key}
                        className="flex items-start gap-3 px-4 py-3 cursor-pointer hover:bg-slate-50"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleRecipient(recipient)}
                          className="mt-1 h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                        />
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-slate-900">
                            {recipient.label}
                          </div>
                          <div className="text-xs text-slate-500">
                            {PERSON_LABEL[recipient.ownerType]}
                            {recipient.subLabel ? ` • ${recipient.subLabel}` : ""}
                          </div>
                        </div>
                      </label>
                    );
                  })
                )}
                {!recipientLoading && recipients.length === 50 && (
                  <div className="p-3 text-xs text-slate-600">Showing the first 50. Search to find others.</div>
                )}
              </div>
            </div>
          )}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-2 rounded-2xl bg-blue-600 px-5 py-3 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
            >
              {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              Send Broadcast
            </button>
          </div>
        </form>
      </div>

      <div className="bg-white rounded-3xl border border-slate-200 shadow-sm p-6">
        <div className="flex items-center justify-between gap-4 mb-4">
          <div>
            <h2 className="text-xl font-bold text-slate-900">History</h2>
            <p className="text-sm text-slate-500">Broadcasts of the last 48 hours. Older ones are deleted automatically.</p>
          </div>
        </div>

        {historyLoading ? (
          <div className="py-10 text-sm text-slate-500 flex items-center gap-2">
            <Loader2 className="w-4 h-4 animate-spin" />
            Loading history...
          </div>
        ) : history.length === 0 ? (
          <div className="py-10 text-sm text-slate-500">No broadcast notifications found.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead>
                <tr className="text-left text-slate-500 border-b border-slate-200">
                  <th className="py-3 pr-4 font-semibold">Title</th>
                  <th className="py-3 pr-4 font-semibold">Message</th>
                  <th className="py-3 pr-4 font-semibold">Target</th>
                  <th className="py-3 pr-4 font-semibold">Recipients</th>
                  <th className="py-3 pr-4 font-semibold">Date</th>
                  <th className="py-3 text-right font-semibold">Action</th>
                </tr>
              </thead>
              <tbody>
                {history.map((item) => (
                  <tr key={item?._id} className="border-b border-slate-100 align-top">
                    <td className="py-4 pr-4 font-semibold text-slate-900">{item?.title || "Notification"}</td>
                    <td className="py-4 pr-4 text-slate-600 max-w-sm">{item?.message || "-"}</td>
                    <td className="py-4 pr-4 text-slate-700">{targetText(item)}</td>
                    <td className="py-4 pr-4 text-slate-700">{item?.targetCount || item?.targets?.length || 0}</td>
                    <td className="py-4 pr-4 text-slate-500 whitespace-nowrap">{toDateLabel(item?.createdAt)}</td>
                    <td className="py-4 text-right">
                      <button
                        type="button"
                        onClick={() => handleDelete(item?._id)}
                        className="inline-flex items-center gap-2 rounded-xl border border-red-200 px-3 py-2 text-xs font-semibold text-red-600 hover:bg-red-50"
                      >
                        <Trash2 className="w-4 h-4" />
                        Delete
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

