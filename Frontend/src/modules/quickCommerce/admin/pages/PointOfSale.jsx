import { useEffect, useState } from "react";
import { toast } from "sonner";
import { adminApi } from "../services/adminApi";

const rs = (v) => `₹${Number(v || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const day = (v) => (v ? new Date(v).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : "-");

const Card = ({ title, value, hint }) => (
  <div className="bg-white rounded-xl border border-gray-200 p-4">
    <p className="text-sm text-gray-500">{title}</p>
    <p className="text-2xl font-bold text-gray-900 mt-1">{value}</p>
    {hint && <p className="text-xs text-gray-400 mt-1">{hint}</p>}
  </div>
);

const Panel = ({ title, rows }) => (
  <div className="bg-white rounded-xl border border-gray-200 p-5">
    <h3 className="text-base font-semibold text-gray-900 mb-3">{title}</h3>
    {rows.map(([label, value]) => (
      <div key={label} className="flex justify-between gap-4 py-2 border-b border-gray-50 last:border-0 text-sm">
        <span className="text-gray-500">{label}</span>
        <span className="font-semibold text-gray-900 text-right break-words">{value || "-"}</span>
      </div>
    ))}
  </div>
);

/** Marketplace twin of Food's "Point of Sale": everything about one seller on one screen. */
export default function SellerPointOfSale() {
  const [sellers, setSellers] = useState([]);
  const [sellerId, setSellerId] = useState("");
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    adminApi.getSellerOptions()
      .then((res) => {
        const items = res?.data?.result?.items || res?.data?.data?.items || res?.data?.result || [];
        setSellers((Array.isArray(items) ? items : [])
          .map((s) => ({ id: String(s._id || s.id || ""), label: s.shopName || s.ownerName || "Seller" }))
          .filter((s) => s.id)
          .sort((a, b) => a.label.localeCompare(b.label)));
      })
      .catch(() => toast.error("Failed to load sellers"));
  }, []);

  useEffect(() => {
    setData(null);
    if (!sellerId) return undefined;
    // A slow reply for the previous seller must not overwrite the newly picked one.
    let live = true;
    setLoading(true);
    adminApi.getSellerPosAnalytics(sellerId)
      .then((res) => live && setData(res.data?.result || null))
      .catch((e) => live && toast.error(e?.response?.data?.message || "Failed to load seller details"))
      .finally(() => live && setLoading(false));
    return () => { live = false; };
  }, [sellerId]);

  const o = data?.orders;

  return (
    <div className="p-4 lg:p-6 space-y-4">
      <div className="bg-white rounded-2xl border border-gray-200 p-5">
        <h1 className="text-2xl font-bold text-gray-900">Seller POS Analytics</h1>
        <p className="text-sm text-gray-500">Orders, earnings, products and customers of one seller.</p>
        <select value={sellerId} onChange={(e) => setSellerId(e.target.value)} className="mt-4 w-full max-w-sm border border-gray-300 rounded-lg px-3 py-2.5 text-sm">
          <option value="">Select seller…</option>
          {sellers.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
        </select>
      </div>

      {!data ? (
        <div className="bg-white rounded-2xl border border-gray-200 p-10 text-center text-sm text-gray-500">
          {loading ? "Loading seller details…" : "Select a seller to see its details."}
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <Card title="Total Orders" value={o.totalOrders} hint={`${o.completedOrders} delivered · ${o.activeOrders} running`} />
            <Card title="Cancelled Orders" value={o.cancelledOrders} hint={`${o.cancellationRate}% cancellation rate`} />
            <Card title="Average Rating" value={data.rating.average || "-"} hint={`${data.rating.count} reviews`} />
            <Card title="Products" value={data.products.total} hint={`${data.products.active} active · ${data.products.outOfStock} out of stock`} />
            <Card title="This Month" value={rs(o.monthlyEarning)} hint={`${o.monthlyOrders} delivered orders`} />
            <Card title="This Year" value={rs(o.yearlyEarning)} hint={`${o.yearlyOrders} delivered orders`} />
            <Card title="Paid to Seller" value={rs(data.withdrawals.paid)} hint="Settled withdrawals" />
            <Card title="Withdrawal Pending" value={rs(data.withdrawals.pending)} />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <Panel title="Financial Breakdown (delivered)" rows={[
              ["Item value", rs(o.orderValue)],
              ["Commission", rs(o.commission)],
              ["Seller coupon discount", rs(o.couponDiscount)],
              ["Packing fee", rs(o.packingFee)],
              ["Seller earning", rs(o.sellerEarning)],
              ["Average order value", rs(o.averageOrderValue)],
            ]} />
            <Panel title="Customers" rows={[
              ["Total customers", String(o.totalCustomers)],
              ["Repeat customers", String(o.repeatCustomers)],
              ["Completion rate", `${o.completionRate}%`],
            ]} />
            <Panel title="Seller Details" rows={[
              ["Owner", data.seller.ownerName],
              ["Phone", data.seller.phone],
              ["Email", data.seller.email],
              ["Business type", data.seller.businessType],
              ["Address", data.seller.address],
              ["Status", data.seller.approvalStatus],
              ["Joined", day(data.seller.joinDate)],
            ]} />
          </div>

          <div className="bg-white rounded-xl border border-gray-200 p-5 overflow-x-auto">
            <h3 className="text-base font-semibold text-gray-900 mb-3">Delivered order payments (latest 100)</h3>
            {data.payments.length === 0 ? <p className="text-sm text-gray-500">No delivered orders yet.</p> : (
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs text-gray-500 border-b border-gray-100">
                    <th className="py-2">Order</th><th>Date</th><th>Payment</th><th className="text-right">Item value</th><th className="text-right">Commission</th><th className="text-right">Seller share</th>
                  </tr>
                </thead>
                <tbody>
                  {data.payments.map((p) => (
                    <tr key={p.orderId} className="border-b border-gray-50">
                      <td className="py-2 font-medium">{p.orderId}</td><td>{day(p.date)}</td><td className="uppercase">{p.method}</td>
                      <td className="text-right">{rs(p.orderValue)}</td><td className="text-right">{rs(p.commission)}</td><td className="text-right font-semibold">{rs(p.sellerShare)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </>
      )}
    </div>
  );
}
