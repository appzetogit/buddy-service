import React from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, Download, HelpCircle, Info, Loader2 } from "lucide-react";
import { jsPDF } from "jspdf";
import { toast } from "sonner";

const fmt = (n) => {
  const v = Number(n || 0);
  return v.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
};

const PERIODS = [
  { key: "today", label: "Today" },
  { key: "7d", label: "7 Days" },
  { key: "30d", label: "30 Days" },
  { key: "all", label: "All Time" },
];

function BreakdownRow({ label, amount, negative = false, hint = "" }) {
  const val = Number(amount || 0);
  const display = negative ? `-₹${fmt(Math.abs(val))}` : `₹${fmt(val)}`;
  return (
    <div className="flex items-center justify-between py-2 border-b border-slate-100 last:border-0 text-sm">
      <span className="text-slate-600 flex items-center gap-1.5">
        <span>{label}</span>
        {hint && (
          <span title={hint} className="text-slate-400 cursor-help inline-flex">
            <Info className="w-3.5 h-3.5" />
          </span>
        )}
      </span>
      <span className={`font-semibold tabular-nums ${negative && val > 0 ? "text-rose-600" : "text-slate-900"}`}>
        {display}
      </span>
    </div>
  );
}

export default function BuddyBillingView({
  title = "Billing & Settlement",
  data,
  loading,
  period,
  onPeriodChange,
  supportPath = "/",
  backPath = "/",
}) {
  const navigate = useNavigate();

  const handleDownloadPdf = () => {
    if (!data) return;
    try {
      const doc = new jsPDF();
      let y = 18;
      doc.setFont("helvetica", "bold");
      doc.setFontSize(18);
      doc.text(title, 14, y);
      y += 7;
      doc.setFont("helvetica", "normal");
      doc.setFontSize(10);
      doc.text(
        `${data.partnerType === "restaurant" ? "Restaurant" : "Seller"}: ${data.partnerName || "-"}  |  ID: ${data.partnerCode || "-"}  |  Period: ${String(period || "30d").toUpperCase()}`,
        14,
        y,
      );
      y += 10;

      const addSection = (title, rows) => {
        doc.setFont("helvetica", "bold");
        doc.setFontSize(12);
        doc.text(title, 14, y);
        y += 6;
        doc.setFont("helvetica", "normal");
        doc.setFontSize(10);
        rows.forEach(([k, v]) => {
          doc.text(String(k), 16, y);
          doc.text(String(v), 192, y, { align: "right" });
          y += 6;
        });
        y += 4;
      };

      addSection("Net Settlement Summary", [
        ["Delivered Orders", String(data.ordersCount || 0)],
        ["Gross Earnings", `Rs. ${fmt(data.grossEarnings)}`],
        ["Total Deductions (Fees + Adjustments)", `-Rs. ${fmt(data.totalDeductions)}`],
        ["Net Settlement (Payout)", `Rs. ${fmt(data.netSettlement)}`],
      ]);

      addSection("Customer Payments", [
        ["Item Subtotal", `Rs. ${fmt(data.customerPayments?.itemSubtotal)}`],
        ["Packaging Fee", `Rs. ${fmt(data.customerPayments?.packagingFee)}`],
        ["Vendor Discounts (Coupons)", `-Rs. ${fmt(data.customerPayments?.vendorDiscounts)}`],
        ["GST / Tax Collected", `Rs. ${fmt(data.customerPayments?.gstCollected)}`],
      ]);

      addSection("Platform & Commission Fees", [
        [`Commission (${data.platformFees?.commissionRatePct || 0}%)`, `-Rs. ${fmt(data.platformFees?.commission)}`],
        ["Payment Collection Charges", `-Rs. ${fmt(data.platformFees?.paymentCollectionCharges)}`],
      ]);

      addSection("Adjustments & Cancellations", [
        ["Cancellations & Return Deductions", `-Rs. ${fmt(data.adjustments?.cancellationsAndReturns)}`],
        ["Other Adjustments", `-Rs. ${fmt(data.adjustments?.otherAdjustments)}`],
      ]);

      addSection("Wallet & Payout Summary", [
        ["Available Wallet Balance", `Rs. ${fmt(data.wallet?.availableBalance)}`],
        ["Total Withdrawn", `Rs. ${fmt(data.wallet?.totalWithdrawn)}`],
        ["Pending Withdrawals", `Rs. ${fmt(data.wallet?.pendingWithdrawals)}`],
      ]);

      doc.save(`Buddy_Billing_${data.partnerType}_${data.partnerCode || "statement"}.pdf`);
      toast.success("Buddy Billing PDF downloaded");
    } catch {
      toast.error("Failed to generate PDF");
    }
  };

  const shares = data?.shares || { netPct: 100, feesPct: 0, adjustmentsPct: 0 };
  const partnerLabel = data?.partnerType === "restaurant" ? "For Restaurant" : "For Seller";

  return (
    <div className="min-h-screen bg-slate-50 pb-20">
      {/* Top Header */}
      <div className="sticky top-0 z-20 bg-white border-b border-slate-200 px-4 py-3">
        <div className="max-w-3xl mx-auto flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => navigate(backPath)}
              className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-700"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h1 className="text-base sm:text-lg font-bold text-slate-900 truncate">{title}</h1>
              <p className="text-xs text-slate-500 truncate">
                {data?.partnerName ? `${data.partnerName} | ` : `${partnerLabel} | `}ID: {data?.partnerCode || "..."} ({data?.ordersCount ?? 0} delivered orders)
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={!data || loading}
            onClick={handleDownloadPdf}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full border border-emerald-200 bg-emerald-50 text-emerald-700 text-xs font-bold hover:bg-emerald-100 disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" />
            Download
          </button>
        </div>

        {/* Period Filter Pills */}
        <div className="max-w-3xl mx-auto flex items-center gap-2 mt-3 overflow-x-auto pb-0.5">
          {PERIODS.map((p) => (
            <button
              key={p.key}
              type="button"
              onClick={() => onPeriodChange(p.key)}
              className={`px-3 py-1 rounded-full text-xs font-semibold border transition whitespace-nowrap ${
                period === p.key
                  ? "bg-slate-900 text-white border-slate-900"
                  : "bg-white text-slate-600 border-slate-200 hover:bg-slate-100"
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>

      <div className="max-w-3xl mx-auto px-4 pt-5 space-y-4">
        {loading && !data ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-12 flex flex-col items-center justify-center text-slate-500 gap-2">
            <Loader2 className="w-6 h-6 animate-spin text-emerald-600" />
            <span className="text-sm">Calculating Buddy Billing...</span>
          </div>
        ) : (
          <>
            {/* Green Hero Card (NET SETTLEMENT) */}
            <div
              className="rounded-2xl text-white p-5 shadow-lg"
              style={{
                background: "linear-gradient(135deg, #059669 0%, #047857 55%, #0f766e 100%)",
              }}
            >
              <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-widest text-emerald-100">
                    NET SETTLEMENT
                  </p>
                  <p className="text-3xl sm:text-4xl font-black tracking-tight mt-1 tabular-nums">
                    ₹{fmt(data?.netSettlement)}
                  </p>
                  <p className="text-xs text-emerald-100 mt-1">
                    Net Payout (Earnings − Deductions)
                  </p>
                </div>
                <div className="text-left sm:text-right text-xs space-y-1">
                  <p className="text-amber-100 font-semibold">
                    ● Fees: -₹{fmt(data?.platformFees?.total)}
                  </p>
                  <p className="text-rose-100 font-semibold">
                    ● Adjustments: -₹{fmt(data?.adjustments?.total)}
                  </p>
                </div>
              </div>

              {/* Segmented Share Bar */}
              <div className="mt-4">
                <div className="w-full h-3.5 rounded-full bg-emerald-900/40 overflow-hidden flex">
                  <div
                    className="bg-emerald-300 h-full transition-all duration-500"
                    style={{ width: `${shares.netPct}%` }}
                    title={`Net Payout: ${shares.netPct}%`}
                  />
                  <div
                    className="bg-orange-400 h-full transition-all duration-500"
                    style={{ width: `${shares.feesPct}%` }}
                    title={`Fees: ${shares.feesPct}%`}
                  />
                  <div
                    className="bg-rose-400 h-full transition-all duration-500"
                    style={{ width: `${shares.adjustmentsPct}%` }}
                    title={`Adjustments: ${shares.adjustmentsPct}%`}
                  />
                </div>
                <div className="flex items-center justify-between text-xs mt-2 text-emerald-50">
                  <span>● Earnings: ₹{fmt(data?.grossEarnings)} ({shares.netPct}% Net)</span>
                  <span>● Deductions: -₹{fmt(data?.totalDeductions)}</span>
                </div>
              </div>
            </div>

            {/* 1. Customer Payments */}
            <div className="bg-white rounded-2xl border border-slate-200 border-l-4 border-l-emerald-500 p-4 shadow-sm">
              <div className="flex items-center justify-between mb-2">
                <h2 className="text-base font-bold text-slate-900">Customer Payments</h2>
                <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 tabular-nums">
                  +₹{fmt(data?.customerPayments?.total)}
                </span>
              </div>
              <BreakdownRow
                label="Item Subtotal"
                amount={data?.customerPayments?.itemSubtotal}
                hint="Total item value across delivered orders"
              />
              <BreakdownRow
                label="Packaging Fee"
                amount={data?.customerPayments?.packagingFee}
                hint="Packaging charges collected for your orders"
              />
              <BreakdownRow
                label="Vendor Discounts (Coupon based)"
                amount={data?.customerPayments?.vendorDiscounts}
                negative
                hint="Discounts funded by your store/restaurant"
              />
              <BreakdownRow
                label="GST / Tax Collected"
                amount={data?.customerPayments?.gstCollected}
                hint="Order taxes recorded on delivered orders"
              />
            </div>

            {/* 2. Platform & Commission Fees */}
            <div className="bg-white rounded-2xl border border-slate-200 border-l-4 border-l-amber-500 p-4 shadow-sm">
              <div className="flex items-center justify-between mb-2">
                <h2 className="text-base font-bold text-slate-900">Platform &amp; Commission Fees</h2>
                <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-50 text-amber-700 border border-amber-200 tabular-nums">
                  -₹{fmt(data?.platformFees?.total)}
                </span>
              </div>
              <BreakdownRow
                label={`Commission (${data?.platformFees?.commissionRatePct ?? 0}%)`}
                amount={data?.platformFees?.commission}
                negative
                hint="Platform commission applied to delivered orders"
              />
              <BreakdownRow
                label="Payment Collection Charges"
                amount={data?.platformFees?.paymentCollectionCharges}
                negative
                hint="Gateway/collection fees if applicable"
              />
            </div>

            {/* 3. Adjustments & Cancellations */}
            <div className="bg-white rounded-2xl border border-slate-200 border-l-4 border-l-rose-500 p-4 shadow-sm">
              <div className="flex items-center justify-between mb-2">
                <h2 className="text-base font-bold text-slate-900">Adjustments &amp; Cancellations</h2>
                <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-rose-50 text-rose-700 border border-rose-200 tabular-nums">
                  -₹{fmt(data?.adjustments?.total)}
                </span>
              </div>
              <BreakdownRow
                label="Return, Refund &amp; Cancellation Deductions"
                amount={data?.adjustments?.cancellationsAndReturns}
                negative
                hint="Ledger debits from cancelled/returned orders"
              />
              <BreakdownRow
                label="Other Adjustments / Penalties"
                amount={data?.adjustments?.otherAdjustments}
                negative
                hint="Admin adjustments or penalties"
              />
            </div>

            {/* 4. Wallet & Payout Summary */}
            <div className="bg-white rounded-2xl border border-slate-200 border-l-4 border-l-indigo-500 p-4 shadow-sm">
              <div className="flex items-center justify-between mb-2">
                <h2 className="text-base font-bold text-slate-900">Wallet &amp; Payout Summary</h2>
                <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-indigo-50 text-indigo-700 border border-indigo-200 tabular-nums">
                  ₹{fmt(data?.wallet?.availableBalance)}
                </span>
              </div>
              <BreakdownRow
                label="Available Wallet Balance"
                amount={data?.wallet?.availableBalance}
                hint="Current withdrawable balance in your Buddy wallet"
              />
              <BreakdownRow
                label="Total Withdrawn / Settled"
                amount={data?.wallet?.totalWithdrawn}
                hint="Completed payouts transferred to your bank/UPI"
              />
              <BreakdownRow
                label="Pending Withdrawal Requests"
                amount={data?.wallet?.pendingWithdrawals}
                hint="Withdrawal requests awaiting approval"
              />
            </div>

            {/* Footer Support Link */}
            <div className="pt-2 pb-4 text-center text-xs text-slate-500 flex items-center justify-center gap-1.5">
              <HelpCircle className="w-4 h-4 text-slate-400" />
              <span>Need help with billing?</span>
              <button
                type="button"
                onClick={() => navigate(supportPath)}
                className="font-bold text-emerald-700 hover:underline"
              >
                Contact Support
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
