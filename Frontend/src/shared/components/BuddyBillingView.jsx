import React from "react";
import { useNavigate } from "react-router-dom";
import { ArrowLeft, Download, HelpCircle, Info, Loader2, Wallet, Receipt, IndianRupee, AlertCircle } from "lucide-react";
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
    <div className="flex items-center justify-between py-2.5 border-b border-slate-100 last:border-0 text-sm">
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

  const itemSubtotal = Number(data?.customerPayments?.itemSubtotal || 0);
  const packagingFee = Number(data?.customerPayments?.packagingFee || 0);
  const vendorDiscounts = Number(data?.customerPayments?.vendorDiscounts || 0);
  const gstCollected = Number(data?.customerPayments?.gstCollected || 0);
  const commission = Number(data?.platformFees?.commission || 0);
  const commissionRatePct = data?.platformFees?.commissionRatePct ?? 0;
  const cancellationsAndReturns = Number(data?.adjustments?.cancellationsAndReturns || 0);
  const otherAdjustments = Number(data?.adjustments?.otherAdjustments || 0);
  const adjustmentsTotal = Number(data?.adjustments?.total || 0);
  const availableBalance = Number(data?.wallet?.availableBalance || 0);
  const totalWithdrawn = Number(data?.wallet?.totalWithdrawn || 0);
  const pendingWithdrawals = Number(data?.wallet?.pendingWithdrawals || 0);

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

      const addSection = (sectionTitle, rows) => {
        if (!rows.length) return;
        doc.setFont("helvetica", "bold");
        doc.setFontSize(12);
        doc.text(sectionTitle, 14, y);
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
        ["Total Deductions", `-Rs. ${fmt(data.totalDeductions)}`],
        ["Net Settlement (Payout)", `Rs. ${fmt(data.netSettlement)}`],
      ]);

      const customerRows = [["Item Subtotal", `Rs. ${fmt(itemSubtotal)}`]];
      if (packagingFee > 0) customerRows.push(["Packaging Fee", `Rs. ${fmt(packagingFee)}`]);
      if (vendorDiscounts > 0) customerRows.push(["Vendor Discounts (Coupons)", `-Rs. ${fmt(vendorDiscounts)}`]);
      if (gstCollected > 0) customerRows.push(["GST / Tax Collected", `Rs. ${fmt(gstCollected)}`]);
      addSection("Customer Payments", customerRows);

      addSection("Platform & Commission Fees", [
        [`Commission (${commissionRatePct}%)`, `-Rs. ${fmt(commission)}`],
      ]);

      if (adjustmentsTotal > 0) {
        const adjRows = [];
        if (cancellationsAndReturns > 0) {
          adjRows.push(["Cancellations & Return Deductions", `-Rs. ${fmt(cancellationsAndReturns)}`]);
        }
        if (otherAdjustments > 0) {
          adjRows.push(["Other Adjustments", `-Rs. ${fmt(otherAdjustments)}`]);
        }
        addSection("Adjustments & Cancellations", adjRows);
      }

      const walletRows = [
        ["Available Wallet Balance", `Rs. ${fmt(availableBalance)}`],
        ["Total Withdrawn / Settled", `Rs. ${fmt(totalWithdrawn)}`],
      ];
      if (pendingWithdrawals > 0) {
        walletRows.push(["Pending Withdrawal Requests", `Rs. ${fmt(pendingWithdrawals)}`]);
      }
      addSection("Wallet & Payout Summary", walletRows);

      doc.save(`${data.partnerType === "restaurant" ? "Restaurant" : "Seller"}_Billing_${data.partnerCode || "statement"}.pdf`);
      toast.success("Billing statement PDF downloaded");
    } catch {
      toast.error("Failed to generate PDF");
    }
  };

  const shares = data?.shares || { netPct: 100, feesPct: 0, adjustmentsPct: 0 };
  const partnerLabel = data?.partnerType === "restaurant" ? "For Restaurant" : "For Seller";

  return (
    <div className="min-h-screen bg-slate-50 pb-12">
      <div className="w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-5 sm:pt-6 space-y-5">
        {/* Web Header Bar */}
        <div className="bg-white rounded-2xl border border-slate-200 px-4 sm:px-6 py-4 shadow-sm flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => navigate(backPath)}
              className="p-2 rounded-xl border border-slate-200 hover:bg-slate-100 text-slate-700 shrink-0"
              aria-label="Go back"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <h1 className="text-lg sm:text-xl font-bold text-slate-900 truncate">{title}</h1>
              <p className="text-xs sm:text-sm text-slate-500 truncate">
                {data?.partnerName ? `${data.partnerName}  •  ` : `${partnerLabel}  •  `}ID: {data?.partnerCode || "..."}  •  {data?.ordersCount ?? 0} delivered orders
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:gap-3">
            <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-xl">
              {PERIODS.map((p) => (
                <button
                  key={p.key}
                  type="button"
                  onClick={() => onPeriodChange(p.key)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition whitespace-nowrap ${
                    period === p.key
                      ? "bg-slate-900 text-white shadow-sm"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              disabled={!data || loading}
              onClick={handleDownloadPdf}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-700 text-xs font-bold hover:bg-emerald-100 disabled:opacity-50"
            >
              <Download className="w-4 h-4" />
              Download PDF
            </button>
          </div>
        </div>

        {loading && !data ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-14 flex flex-col items-center justify-center text-slate-500 gap-2">
            <Loader2 className="w-6 h-6 animate-spin text-emerald-600" />
            <span className="text-sm">Calculating Billing &amp; Settlement...</span>
          </div>
        ) : (
          <>
            {/* Top Dashboard Row: Net Settlement Hero (2 cols) + Wallet Summary (1 col) */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 items-stretch">
              {/* Green Hero Card */}
              <div
                className="lg:col-span-2 rounded-2xl p-6 shadow-md flex flex-col justify-between"
                style={{
                  background: "linear-gradient(135deg, #059669 0%, #047857 55%, #0f766e 100%)",
                  color: "#ffffff",
                }}
              >
                <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
                  <div>
                    <p
                      className="text-xs font-bold uppercase tracking-widest"
                      style={{ color: "#d1fae5" }}
                    >
                      NET SETTLEMENT
                    </p>
                    <p
                      className="text-3xl sm:text-4xl font-black tracking-tight mt-1.5 tabular-nums"
                      style={{ color: "#ffffff" }}
                    >
                      ₹{fmt(data?.netSettlement)}
                    </p>
                    <p className="text-xs mt-1" style={{ color: "#d1fae5" }}>
                      Net Payout (Earnings − Deductions)
                    </p>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-1 gap-2 sm:text-right text-xs">
                    <div className="bg-white/10 rounded-xl px-3 py-2 backdrop-blur-sm">
                      <span className="block text-[11px]" style={{ color: "#fde68a" }}>
                        Platform Fees
                      </span>
                      <span className="font-bold tabular-nums" style={{ color: "#ffffff" }}>
                        -₹{fmt(data?.platformFees?.total)}
                      </span>
                    </div>
                    {adjustmentsTotal > 0 && (
                      <div className="bg-white/10 rounded-xl px-3 py-2 backdrop-blur-sm">
                        <span className="block text-[11px]" style={{ color: "#fecdd3" }}>
                          Adjustments
                        </span>
                        <span className="font-bold tabular-nums" style={{ color: "#ffffff" }}>
                          -₹{fmt(adjustmentsTotal)}
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Segmented Share Bar */}
                <div className="mt-6">
                  <div className="w-full h-3 rounded-full bg-black/25 overflow-hidden flex">
                    <div
                      className="h-full transition-all duration-500"
                      style={{ width: `${shares.netPct}%`, backgroundColor: "#6ee7b7" }}
                      title={`Net Payout: ${shares.netPct}%`}
                    />
                    <div
                      className="h-full transition-all duration-500"
                      style={{ width: `${shares.feesPct}%`, backgroundColor: "#fb923c" }}
                      title={`Fees: ${shares.feesPct}%`}
                    />
                    {shares.adjustmentsPct > 0 && (
                      <div
                        className="h-full transition-all duration-500"
                        style={{ width: `${shares.adjustmentsPct}%`, backgroundColor: "#fb7185" }}
                        title={`Adjustments: ${shares.adjustmentsPct}%`}
                      />
                    )}
                  </div>
                  <div
                    className="flex flex-wrap items-center justify-between gap-2 text-xs mt-2.5"
                    style={{ color: "#ecfdf5" }}
                  >
                    <span>● Gross Earnings: ₹{fmt(data?.grossEarnings)} ({shares.netPct}% Net)</span>
                    <span>● Total Deductions: -₹{fmt(data?.totalDeductions)}</span>
                  </div>
                </div>
              </div>

              {/* Wallet & Payout Summary Card */}
              <div className="bg-white rounded-2xl border border-slate-200 border-t-4 border-t-indigo-500 p-5 shadow-sm flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between mb-3">
                    <div className="flex items-center gap-2">
                      <Wallet className="w-4 h-4 text-indigo-600" />
                      <h2 className="text-base font-bold text-slate-900">Wallet &amp; Payouts</h2>
                    </div>
                    <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-indigo-50 text-indigo-700 border border-indigo-200 tabular-nums">
                      ₹{fmt(availableBalance)}
                    </span>
                  </div>
                  <BreakdownRow
                    label="Available Wallet Balance"
                    amount={availableBalance}
                    hint="Current withdrawable balance in your Buddy wallet"
                  />
                  <BreakdownRow
                    label="Total Withdrawn / Settled"
                    amount={totalWithdrawn}
                    hint="Completed payouts transferred to your bank/UPI"
                  />
                  {pendingWithdrawals > 0 && (
                    <BreakdownRow
                      label="Pending Withdrawal Requests"
                      amount={pendingWithdrawals}
                      hint="Withdrawal requests awaiting approval"
                    />
                  )}
                </div>
              </div>
            </div>

            {/* Breakdown Cards Grid (Desktop 2 Columns) */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {/* 1. Customer Payments */}
              <div className="bg-white rounded-2xl border border-slate-200 border-l-4 border-l-emerald-500 p-5 shadow-sm">
                <div className="flex items-center justify-between mb-3">
                  <div className="flex items-center gap-2">
                    <IndianRupee className="w-4 h-4 text-emerald-600" />
                    <h2 className="text-base font-bold text-slate-900">Customer Payments</h2>
                  </div>
                  <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 tabular-nums">
                    +₹{fmt(data?.customerPayments?.total)}
                  </span>
                </div>
                <BreakdownRow
                  label="Item Subtotal"
                  amount={itemSubtotal}
                  hint="Total item value across delivered orders"
                />
                {packagingFee > 0 && (
                  <BreakdownRow
                    label="Packaging Fee"
                    amount={packagingFee}
                    hint="Packaging charges collected for your orders"
                  />
                )}
                {vendorDiscounts > 0 && (
                  <BreakdownRow
                    label="Vendor Discounts (Coupon based)"
                    amount={vendorDiscounts}
                    negative
                    hint="Discounts funded by your store/restaurant"
                  />
                )}
                {gstCollected > 0 && (
                  <BreakdownRow
                    label="GST / Tax Collected"
                    amount={gstCollected}
                    hint="Order taxes recorded on delivered orders"
                  />
                )}
              </div>

              {/* 2. Platform & Commission Fees */}
              <div className="bg-white rounded-2xl border border-slate-200 border-l-4 border-l-amber-500 p-5 shadow-sm">
                <div className="flex items-center justify-between mb-3">
                  <div className="flex items-center gap-2">
                    <Receipt className="w-4 h-4 text-amber-600" />
                    <h2 className="text-base font-bold text-slate-900">Platform &amp; Commission Fees</h2>
                  </div>
                  <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-50 text-amber-700 border border-amber-200 tabular-nums">
                    -₹{fmt(data?.platformFees?.total)}
                  </span>
                </div>
                <BreakdownRow
                  label={`Platform Commission (${commissionRatePct}%)`}
                  amount={commission}
                  negative
                  hint="Platform commission applied to delivered orders"
                />
              </div>

              {/* 3. Adjustments & Cancellations (only shown if applicable/non-zero) */}
              {adjustmentsTotal > 0 && (
                <div className="md:col-span-2 bg-white rounded-2xl border border-slate-200 border-l-4 border-l-rose-500 p-5 shadow-sm">
                  <div className="flex items-center justify-between mb-3">
                    <div className="flex items-center gap-2">
                      <AlertCircle className="w-4 h-4 text-rose-600" />
                      <h2 className="text-base font-bold text-slate-900">Adjustments &amp; Cancellations</h2>
                    </div>
                    <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-rose-50 text-rose-700 border border-rose-200 tabular-nums">
                      -₹{fmt(adjustmentsTotal)}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 md:gap-8">
                    {cancellationsAndReturns > 0 && (
                      <BreakdownRow
                        label="Return, Refund &amp; Cancellation Deductions"
                        amount={cancellationsAndReturns}
                        negative
                        hint="Ledger debits from cancelled/returned orders"
                      />
                    )}
                    {otherAdjustments > 0 && (
                      <BreakdownRow
                        label="Other Adjustments / Penalties"
                        amount={otherAdjustments}
                        negative
                        hint="Admin adjustments or penalties"
                      />
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Footer Support Link */}
            <div className="pt-1 pb-4 text-center text-xs text-slate-500 flex items-center justify-center gap-1.5">
              <HelpCircle className="w-4 h-4 text-slate-400" />
              <span>Need help with billing or settlements?</span>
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
