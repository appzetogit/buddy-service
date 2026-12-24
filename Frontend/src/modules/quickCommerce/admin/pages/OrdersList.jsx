// Comprehensive Order Management System
import React, { useState, useMemo, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import ConfirmDeleteDialog from '@shared/components/ConfirmDeleteDialog';
import Card from '@shared/components/ui/Card';
import Badge from '@shared/components/ui/Badge';
import Pagination from '@shared/components/ui/Pagination';
import { PAGINATION_CONFIG } from '@/shared/constants/pagination';
import { adminApi } from '../services/adminApi';
import {
    Search,
    Filter,
    Truck,
    RotateCcw,
    MoreVertical,
    Eye,
    Trash2,
    Download,
    Calendar,
    ArrowUpRight,
    Package,
    MapPin,
    IndianRupee,
    ShoppingBag,
    Clock,
    CheckCircle2,
    XCircle
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { useToast } from '@shared/components/ui/Toast';
import {
    getLegacyStatusFromOrder,
    adminRouteMatchesOrder,
} from '@/shared/utils/orderStatus';
import { joinOrderRoom, onOrderStatusUpdate } from "@/core/services/orderSocket";

const AUTO_REFRESH_INTERVAL_MS = 30000;

const DATE_RANGE_OPTIONS = [
    { id: 'all', label: 'All Time' },
    { id: 'today', label: 'Today' },
    { id: 'last7', label: 'Last 7 Days' },
    { id: 'last30', label: 'Last 30 Days' },
];

const PAYMENT_FILTER_OPTIONS = [
    { id: 'all', label: 'All Payments' },
    { id: 'cod', label: 'Cash / COD' },
    { id: 'digital', label: 'Digital' },
];

const formatOrderTimestamp = (value) => {
    const date = value ? new Date(value) : null;
    if (!date || Number.isNaN(date.getTime())) return 'NA';
    return date.toLocaleString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
    });
};

const matchesDateRange = (createdAt, rangeId) => {
    if (rangeId === 'all') return true;
    const createdAtDate = createdAt ? new Date(createdAt) : null;
    if (!createdAtDate || Number.isNaN(createdAtDate.getTime())) return false;

    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());

    if (rangeId === 'today') {
        return createdAtDate >= startOfToday;
    }

    const days = rangeId === 'last7' ? 7 : 30;
    const rangeStart = new Date(startOfToday);
    rangeStart.setDate(rangeStart.getDate() - (days - 1));
    return createdAtDate >= rangeStart;
};

// Exact step of the order (the shared helper folds ready-for-pickup into "confirmed").
const ADMIN_STEP = {
    placed: 'pending', created: 'pending', pending: 'pending', confirmed: 'confirmed',
    preparing: 'packed', packed: 'packed', ready: 'ready_for_pickup', ready_for_pickup: 'ready_for_pickup',
    picked_up: 'out_for_delivery', reached_drop: 'out_for_delivery', out_for_delivery: 'out_for_delivery',
};
const adminStatusOf = (o) => {
    const base = getLegacyStatusFromOrder(o);
    if (base === 'delivered' || base === 'cancelled') return base;
    const raw = String(o?.orderStatus || '').toLowerCase();
    if (raw.startsWith('cancel')) return 'cancelled';
    return ADMIN_STEP[raw] || base;
};

const OrdersList = () => {
    const { status = 'all' } = useParams();
    const navigate = useNavigate();
    const { showToast } = useToast();
    const [searchTerm, setSearchTerm] = useState('');
    const [dateRange, setDateRange] = useState('All Time');
    const [dateRangeId, setDateRangeId] = useState('all');
    const [paymentFilter, setPaymentFilter] = useState('all');
    const [showDateMenu, setShowDateMenu] = useState(false);
    const [showFilterMenu, setShowFilterMenu] = useState(false);
    const [orders, setOrders] = useState([]);
    const [page, setPage] = useState(1);
    const [pageSize, setPageSize] = useState(PAGINATION_CONFIG.defaultPageSize);
    const [total, setTotal] = useState(0);
    const [isLoading, setIsLoading] = useState(true);
    const [isRefreshing, setIsRefreshing] = useState(false);

    const getToken = () =>
        localStorage.getItem("admin_accessToken") ||
        localStorage.getItem("accessToken") ||
        "";

    const [deleteTarget, setDeleteTarget] = useState(null);
    const [deleting, setDeleting] = useState(false);
    const deleteOrder = (order) => setDeleteTarget(order);
    const confirmDeleteOrder = async () => {
        const order = deleteTarget;
        if (!order) return;
        setDeleting(true);
        try {
            await adminApi.deleteOrder(order._id || order.id);
            showToast(`Order ${order.id} deleted`, 'success');
            setDeleteTarget(null);
            await fetchOrders(page);
        } catch (error) {
            showToast(error.response?.data?.message || 'Could not delete the order', 'error');
        } finally {
            setDeleting(false);
        }
    };

    const fetchOrders = async (requestedPage = 1, options = {}) => {
        const isBackgroundRefresh = options.background === true;
        if (isBackgroundRefresh) {
            setIsRefreshing(true);
        } else {
            setIsLoading(true);
        }
        try {
            const params = { page: requestedPage, limit: pageSize };
            if (status !== 'all') params.status = status;
            const response = await adminApi.getOrders(params);
            if (response.data.success) {
                const payload = response.data.result || {};
                const dbOrders = Array.isArray(payload.items) ? payload.items : (response.data.results || []);
                const formatted = dbOrders.map(o => ({
                    // Payable amount = pricing.total (subtotal+delivery+handling+gst...) + platformFee
                    // Older backend payloads may still send amount as pricing.total only.
                    id: String(o.orderId || o._id || ''),
                    _id: o._id,
                    orderType: String(o.orderType || 'quick').toLowerCase(),
                    customer: String(o.customer?.name || o.sellerOrder?.customer?.name || 'Unknown'),
                    seller: String(o.seller?.shopName || o.storeName || 'Unknown'),
                    items: o.itemCount || o.items?.length || 0,
                    amount: (() => {
                        return Number(o.amount) || Number(o.total) || Number(o.pricing?.total) || 0;
                    })(),
                    originalPaidTotal: Number(o.originalPaidTotal || o.amount || o.pricing?.total || 0),
                    refundedAmount: Number(o.refundedAmount || 0),
                    netAfterReturn: Number(
                        o.netAfterReturn ??
                          Math.max(
                            0,
                            Number(o.originalPaidTotal || o.amount || o.pricing?.total || 0) -
                              Number(o.refundedAmount || 0),
                          ),
                    ),
                    status: adminStatusOf(o),
                    rawStatus: String(o.orderStatus || ''),
                    workflowStatus: o.workflowStatus,
                    workflowVersion: o.workflowVersion,
                    returnStatus: o.returnStatus,
                    returnStatusLabel: o.returnStatusLabel || '',
                    hasReturn: Boolean(o.hasReturn || o.returnStatus),
                    createdAt: o.createdAt || null,
                    updatedAt: o.updatedAt || null,
                    date: formatOrderTimestamp(o.createdAt),
                    payment: o.payment?.method === 'cod' || o.payment?.method === 'cash' ? 'COD' : 'Digital',
                    paymentMethod: String(o.payment?.method || '').toLowerCase(),
                    paymentStatus: String(o.payment?.status || '').toLowerCase(),
                    refund: o.payment?.refund || null,
                    cod: o.payment?.cod?.enabled ? o.payment.cod : null,
                    cancelledBy: String(o.cancelledBy || '').toLowerCase(),
                    cancellationReason: String(o.cancellationReason || ''),
                }));
                setOrders(formatted);
                formatted.forEach((row) => {
                    if (row?.id) joinOrderRoom(row.id, getToken);
                });
                if (typeof payload.total === 'number') {
                    setTotal(payload.total);
                } else {
                    setTotal(formatted.length);
                }
                if (typeof payload.page === 'number') {
                    setPage(payload.page);
                } else {
                    setPage(requestedPage);
                }
            }
        } catch (error) {
            console.error("Fetch orders error:", error);
            showToast("Failed to load orders", "error");
        } finally {
            if (isBackgroundRefresh) {
                setIsRefreshing(false);
            } else {
                setIsLoading(false);
            }
        }
    };

    useEffect(() => {
        fetchOrders(1);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [pageSize, status]);

    useEffect(() => {
        const interval = window.setInterval(() => {
            fetchOrders(page, { background: true });
        }, AUTO_REFRESH_INTERVAL_MS);

        return () => window.clearInterval(interval);
    }, [page, pageSize, status]);

    useEffect(() => {
        const off = onOrderStatusUpdate(getToken, (payload) => {
            const orderId = String(payload?.orderId || "").trim();
            if (!orderId) return;
            // the order's own status is the truth for admin (one store of several must not decide it)
            const nextStatus = adminStatusOf({ orderStatus: payload?.orderStatus || payload?.sellerStatus });
            if (!String(payload?.orderStatus || payload?.sellerStatus || "").trim()) return;

            setOrders((prev) =>
                (Array.isArray(prev) ? prev : []).map((row) =>
                    String(row?.id || "") === orderId
                        ? {
                            ...row,
                            rawStatus: payload?.orderStatus ?? row.rawStatus,
                            status: nextStatus,
                        }
                        : row
                )
            );
        });

        return () => off?.();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const safeOrders = useMemo(
        () => (Array.isArray(orders) ? orders : []),
        [orders]
    );

    const stats = useMemo(() => {
        const totalEarnings = safeOrders.reduce((sum, o) => {
            if (['cancelled', 'returned'].includes(String(o.status).toLowerCase())) {
                return sum;
            }
            return sum + o.amount;
        }, 0);
        const activeOrders = safeOrders.filter(o =>
            ['pending', 'confirmed', 'packed', 'ready_for_pickup', 'out_for_delivery'].includes(o.status),
        ).length;

        return [
            { label: 'Total Earnings', value: `₹${totalEarnings.toLocaleString('en-IN')}`, trend: '+12.5%', icon: IndianRupee, color: 'emerald' },
            { label: 'Active Orders', value: activeOrders, trend: '+5', icon: ShoppingBag, color: 'blue' },
            { label: 'Average Prep Time', value: '18m', trend: '-2m', icon: Clock, color: 'amber' },
            { label: 'Delivery Rate', value: '98.2%', trend: '+0.4%', icon: CheckCircle2, color: 'fuchsia' },
        ];
    }, [safeOrders]);

    const filteredOrders = useMemo(() => {
        return safeOrders.filter(order => {
            const orderId = String(order?.id || '').toLowerCase();
            const customerName = String(order?.customer || '').toLowerCase();
            const sellerName = String(order?.seller || '').toLowerCase();
            const term = String(searchTerm || '').toLowerCase();
            const matchesSearch =
                orderId.includes(term) ||
                customerName.includes(term) ||
                sellerName.includes(term);

            const matchesStatus =
                status === 'processed'
                    ? ['confirmed', 'packed', 'ready_for_pickup'].includes(order.status)
                    : ['all', 'pending', 'out-for-delivery', 'delivered', 'cancelled'].includes(status)
                        ? status === 'all' || order.status === status.replace(/-/g, '_')
                        : adminRouteMatchesOrder(status, order);
            const matchesDate = matchesDateRange(order.createdAt, dateRangeId);
            const matchesPayment =
                paymentFilter === 'all' ||
                (paymentFilter === 'cod'
                    ? ['cod', 'cash'].includes(order.paymentMethod)
                    : !['cod', 'cash'].includes(order.paymentMethod));

            return matchesSearch && matchesStatus && matchesDate && matchesPayment;
        });
    }, [safeOrders, searchTerm, status, dateRangeId, paymentFilter]);

    // Plain-language "what happened" lines shown under the status pill.
    const CANCEL_WHO = { admin: 'Admin', user: 'Customer', customer: 'Customer', seller: 'Seller', restaurant: 'Seller', system: 'System' };
    const getCancelInfo = (order) => {
        if (String(order.status).toLowerCase() !== 'cancelled' && !String(order.rawStatus).startsWith('cancelled')) return null;
        const fromRaw = String(order.rawStatus || '').replace(/^cancelled_?by_?/, '');
        const who = CANCEL_WHO[order.cancelledBy] || CANCEL_WHO[fromRaw] || '';
        return { who, reason: order.cancellationReason || order.refund?.reason || '' };
    };

    const money = (n) => `₹${Number(n || 0).toLocaleString()}`;
    const getPaymentInfo = (order) => {
        const st = order.paymentStatus;
        // COD with advance: show what was paid up front and what is still cash.
        if (order.cod) {
            const c = order.cod;
            if (c.advanceStatus === 'refunded') {
                return { label: `Advance ${money(c.refundedAmount || c.advanceAmount)} refunded to Wallet`, cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
            }
            if (c.collectedAt || st === 'paid' || st === 'completed') {
                return { label: `COD · fully paid (cash ${money(c.collectedAmount || c.remainingAmount)})`, cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
            }
            if (st === 'failed') return { label: 'COD · cancelled', cls: 'bg-rose-50 text-rose-700 border-rose-200' };
            return { label: `COD · advance ${money(c.advanceAmount)} paid · ${money(c.remainingAmount)} to collect`, cls: 'bg-sky-50 text-sky-700 border-sky-200' };
        }
        const refundStatus = String(order.refund?.status || '').toLowerCase();
        const dest = String(order.refund?.processedMethod || order.refund?.requestedMethod || '').toLowerCase();
        const destLabel = dest === 'wallet' ? 'to Wallet' : dest ? 'to source' : '';
        const amt = order.refund?.amount || order.amount;
        if (st === 'refunded' || refundStatus === 'processed') {
            return { label: `Refunded ${money(amt)} ${destLabel}`.trim(), cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
        }
        if (['requested', 'pending', 'initiated', 'processing'].includes(refundStatus)) {
            return { label: `Refund pending ${money(amt)}`, cls: 'bg-amber-50 text-amber-700 border-amber-200' };
        }
        if (refundStatus === 'failed') return { label: 'Refund failed', cls: 'bg-rose-50 text-rose-700 border-rose-200' };
        if (st === 'completed' || st === 'paid') return { label: 'Paid', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
        if (st === 'failed') return { label: 'Payment failed', cls: 'bg-rose-50 text-rose-700 border-rose-200' };
        if (st === 'cod_pending') return { label: 'COD – to collect', cls: 'bg-slate-50 text-slate-600 border-slate-200' };
        return { label: 'Payment pending', cls: 'bg-amber-50 text-amber-700 border-amber-200' };
    };

    const getStatusStyles = (status) => {
        switch (status.toLowerCase()) {
            case 'pending': return 'bg-amber-100 text-amber-600 border-amber-200';
            case 'confirmed': return 'bg-blue-100 text-blue-600 border-blue-200';
            case 'packed': return 'bg-blue-100 text-blue-600 border-blue-200';
            case 'ready_for_pickup': return 'bg-blue-100 text-blue-600 border-blue-200';
            case 'out_for_delivery': return 'bg-blue-100 text-blue-600 border-blue-200';
            case 'delivered': return 'bg-emerald-100 text-emerald-600 border-emerald-200';
            case 'cancelled': return 'bg-rose-100 text-rose-600 border-rose-200';
            case 'returned': return 'bg-slate-100 text-slate-600 border-slate-200';
            default: return 'bg-gray-100 text-gray-600 border-gray-200';
        }
    };

    const getStatusIcon = (status) => {
        switch (status) {
            case 'pending': return <Clock className="h-4 w-4" />;
            case 'confirmed': return <CheckCircle2 className="h-4 w-4" />;
            case 'packed': return <Package className="h-4 w-4" />;
            case 'ready_for_pickup': return <CheckCircle2 className="h-4 w-4" />;
            case 'out_for_delivery': return <Truck className="h-4 w-4" />;
            case 'delivered': return <CheckCircle2 className="h-4 w-4" />;
            case 'cancelled': return <XCircle className="h-4 w-4" />;
            default: return <Package className="h-4 w-4" />;
        }
    };

    const handleExport = () => {
        if (!filteredOrders.length) {
            showToast('No orders available to export', 'info');
            return;
        }

        const rows = [
            ['Order ID', 'Customer', 'Seller', 'Status', 'Amount', 'Payment', 'Created At'],
            ...filteredOrders.map((order) => [
                order.id,
                order.customer,
                order.seller,
                order.status,
                order.amount,
                order.payment,
                order.date,
            ]),
        ];

        const csv = rows
            .map((row) => row.map((value) => `"${String(value ?? '').replace(/"/g, '""')}"`).join(','))
            .join('\n');

        const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
        const downloadUrl = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = downloadUrl;
        link.download = `quick-orders-${status}-${Date.now()}.csv`;
        link.click();
        URL.revokeObjectURL(downloadUrl);
        showToast('Orders exported successfully', 'success');
    };

    const pageTitle = status === 'all' ? 'All Orders' : status.split('-').map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(' ');

    return (
        <div className="ds-section-spacing animate-in fade-in slide-in-from-bottom-4 duration-700 pb-12">
            <ConfirmDeleteDialog
                open={Boolean(deleteTarget)}
                noun="order"
                subject={deleteTarget ? `Order ${deleteTarget.id}` : ''}
                live={deleteTarget ? !(deleteTarget.rawStatus === 'delivered' || String(deleteTarget.rawStatus || '').startsWith('cancelled')) : false}
                busy={deleting}
                onConfirm={confirmDeleteOrder}
                onCancel={() => setDeleteTarget(null)}
            />
            {/* Header Section */}
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6 px-1">
                <div>
                    <h1 className="ds-h1 flex items-center gap-3">
                        {pageTitle}
                        <div className="p-2 bg-blue-100 rounded-xl">
                            <ShoppingBag className="h-5 w-5 text-blue-600" />
                        </div>
                    </h1>
                    <p className="ds-description mt-1">View and manage all orders.</p>
                </div>
                <div className="flex items-center gap-3">
                    <button
                        onClick={handleExport}
                        className="flex items-center gap-2 px-5 py-3 bg-white border border-slate-200 text-slate-700 rounded-xl text-xs font-bold hover:bg-slate-50 transition-all shadow-sm"
                    >
                        <Download className="h-4 w-4 text-sky-500" />
                        EXPORT
                    </button>
                    <div className="h-10 w-px bg-slate-200 mx-1 hidden lg:block" />
                    <div className="relative">
                        <button
                            onClick={() => {
                                setShowDateMenu((prev) => !prev);
                                setShowFilterMenu(false);
                            }}
                            className="flex items-center gap-2 px-5 py-3 bg-white border border-slate-200 text-slate-700 rounded-xl text-xs font-bold hover:bg-slate-50 transition-all shadow-sm"
                        >
                            <Calendar className="h-4 w-4 text-emerald-500" />
                            {dateRange}
                        </button>
                        {showDateMenu && (
                            <div className="absolute right-0 top-full mt-2 w-44 rounded-xl bg-white shadow-xl border border-slate-200 p-2 z-20">
                                {DATE_RANGE_OPTIONS.map((option) => (
                                    <button
                                        key={option.id}
                                        onClick={() => {
                                            setDateRange(option.label);
                                            setDateRangeId(option.id);
                                            setShowDateMenu(false);
                                        }}
                                        className={cn(
                                            "w-full rounded-xl px-3 py-2 text-left text-xs font-bold transition-colors",
                                            dateRangeId === option.id ? "bg-emerald-50 text-emerald-700" : "text-slate-600 hover:bg-slate-50"
                                        )}
                                    >
                                        {option.label}
                                    </button>
                                ))}
                            </div>
                        )}
                    </div>
                </div>
            </div>

            {/* Stats Overview */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                {stats.map((stat, i) => (
                    <Card key={i} className="gap-0 border border-slate-200 p-4 shadow-sm bg-white text-left">
                        <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                                <p className="truncate text-xs font-medium text-slate-500">{stat.label}</p>
                                <h3 className="mt-1.5 text-2xl font-bold tabular-nums text-slate-900">{stat.value}</h3>
                                {stat.trend && (
                                    <Badge variant="success" className="mt-1.5 bg-emerald-50 text-emerald-700 border-none font-semibold text-[11px]">
                                        {stat.trend}
                                    </Badge>
                                )}
                            </div>
                            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
                                <stat.icon className="h-5 w-5" />
                            </div>
                        </div>
                    </Card>
                ))}
            </div>

            {/* Orders Table Section */}
            <Card className="gap-0 py-0 border border-slate-200 shadow-sm bg-white rounded-xl overflow-hidden">
                <div className="p-4 border-b border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div className="relative group flex-1 max-w-md">
                        <Search className="absolute left-4 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-300 group-focus-within:text-blue-500 transition-colors" />
                        <input
                            type="text"
                            placeholder="Search by Order ID, Customer, or Shop..."
                            value={searchTerm}
                            onChange={(e) => setSearchTerm(e.target.value)}
                            className="w-full pl-11 pr-4 py-2.5 bg-white border border-slate-200 rounded-lg text-sm outline-none focus:ring-2 focus:ring-emerald-500/30 transition-all"
                        />
                    </div>
                    <div className="flex items-center gap-2">
                        {isRefreshing && (
                            <div className="flex items-center gap-2 px-3 py-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                                <div className="h-3.5 w-3.5 border-2 border-blue-500 border-t-transparent rounded-full animate-spin" />
                                Syncing
                            </div>
                        )}
                        <button
                            onClick={() => {
                                setShowFilterMenu((prev) => !prev);
                                setShowDateMenu(false);
                            }}
                            className="p-3 bg-slate-50 rounded-xl text-slate-400 hover:text-slate-600 transition-all"
                        >
                            <Filter className="h-4 w-4" />
                        </button>
                        {showFilterMenu && (
                            <div className="absolute right-6 top-[88px] w-52 rounded-xl bg-white shadow-xl border border-slate-200 p-2 z-20">
                                {PAYMENT_FILTER_OPTIONS.map((option) => (
                                    <button
                                        key={option.id}
                                        onClick={() => {
                                            setPaymentFilter(option.id);
                                            setShowFilterMenu(false);
                                        }}
                                        className={cn(
                                            "w-full rounded-xl px-3 py-2 text-left text-xs font-bold transition-colors",
                                            paymentFilter === option.id ? "bg-blue-50 text-blue-700" : "text-slate-600 hover:bg-slate-50"
                                        )}
                                    >
                                        {option.label}
                                    </button>
                                ))}
                            </div>
                        )}
                    </div>
                </div>

                <div className="overflow-x-auto">
                    <table className="w-full text-left">
                        <thead>
                            <tr className="bg-slate-50/50">
                                <th className="px-4 py-3 text-[10px] font-bold text-slate-500 uppercase tracking-wider">Order Details</th>
                                <th className="px-4 py-3 text-[10px] font-bold text-slate-500 uppercase tracking-wider">Customer</th>
                                <th className="px-4 py-3 text-[10px] font-bold text-slate-500 uppercase tracking-wider">Seller</th>
                                <th className="px-4 py-3 text-[10px] font-bold text-slate-500 uppercase tracking-wider">Status</th>
                                <th className="px-4 py-3 text-[10px] font-bold text-slate-500 uppercase tracking-wider">Payment</th>
                                <th className="px-4 py-3 text-[10px] font-bold text-slate-500 uppercase tracking-wider text-right">Amount</th>
                                <th className="px-4 py-3 text-[10px] font-bold text-slate-500 uppercase tracking-wider text-right">Action</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-50">
                            {isLoading ? (
                                <tr>
                                    <td colSpan="7" className="px-4 py-20 text-center">
                                        <div className="flex justify-center flex-col items-center gap-2">
                                            <div className="h-8 w-8 border-4 border-blue-600 border-t-transparent rounded-full animate-spin"></div>
                                            <p className="text-sm text-slate-500">Loading orders...</p>
                                        </div>
                                    </td>
                                </tr>
                            ) : filteredOrders.length > 0 ? filteredOrders.map((order) => (
                                <tr
                                    key={order.id}
                                    className="group hover:bg-slate-50/30 transition-all cursor-pointer"
                                    onClick={() => navigate(`/admin/quick-commerce/orders/view/${order.id}`)}
                                >
                                    <td className="px-4 py-3.5">
                                        <div className="flex items-center gap-3">
                                            <div className="p-2.5 bg-slate-50 rounded-lg group-hover:bg-white group-hover:shadow-sm transition-all text-slate-400 group-hover:text-blue-500 font-bold text-xs">
                                                <Package className="h-5 w-5" />
                                            </div>
                                            <div>
                                                <h4 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                                                    #{order.id}
                                                    <ArrowUpRight className="h-3 w-3 opacity-0 group-hover:opacity-100 transition-all text-slate-400" />
                                                </h4>
                                                <div className="flex items-center gap-2 mt-1">
                                                    <Badge
                                                        variant={order.orderType === 'mixed' ? 'secondary' : 'outline'}
                                                        className={cn(
                                                            "text-[10px] font-bold py-0.5 uppercase",
                                                            order.orderType === 'mixed'
                                                                ? "bg-blue-50 text-blue-700 border-blue-200"
                                                                : "border-slate-200 text-slate-400"
                                                        )}
                                                    >
                                                        {order.orderType}
                                                    </Badge>
                                                    <Badge variant="outline" className="text-[10px] font-bold border-slate-200 text-slate-400 py-0.5">
                                                        {order.items} {order.items > 1 ? 'Items' : 'Item'}
                                                    </Badge>
                                                    {order.hasReturn || order.returnStatus ? (
                                                        <Badge className="text-[10px] font-bold bg-amber-50 text-amber-700 border-amber-200 py-0.5 uppercase">
                                                            {order.returnStatusLabel || String(order.returnStatus || 'Return').replace(/_/g, ' ')}
                                                        </Badge>
                                                    ) : null}
                                                    <span className="text-[10px] font-bold text-slate-300">•</span>
                                                    <span className="text-[10px] font-bold text-slate-400">{order.date}</span>
                                                </div>
                                            </div>
                                        </div>
                                    </td>
                                    <td className="px-4 py-3.5">
                                        <div className="flex items-center gap-2">
                                            <div className="h-2 w-2 rounded-full bg-blue-500" />
                                            <span className="text-sm text-slate-700">{order.customer}</span>
                                        </div>
                                    </td>
                                    <td className="px-4 py-3.5">
                                        <div className="flex items-center gap-2">
                                            <div className="h-2 w-2 rounded-full bg-emerald-500" />
                                            <span className="text-sm text-slate-700">{order.seller}</span>
                                        </div>
                                    </td>
                                    <td className="px-4 py-3.5">
                                        <div className={cn(
                                            "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold capitalize",
                                            getStatusStyles(order.status)
                                        )}>
                                            {getStatusIcon(order.status)}
                                            <span>{order.status.replace(/_/g, ' ')}</span>
                                        </div>
                                        {(() => {
                                            const cancel = getCancelInfo(order);
                                            return cancel?.who ? (
                                                <p className="mt-1 text-[10px] font-bold text-rose-500" title={cancel.reason || undefined}>
                                                    by {cancel.who}
                                                </p>
                                            ) : null;
                                        })()}
                                    </td>
                                    <td className="px-4 py-3.5">
                                        {(() => {
                                            const pay = getPaymentInfo(order);
                                            return (
                                                <div className="flex flex-col items-start gap-1">
                                                    <span className={cn("rounded-full border px-2.5 py-1 text-xs font-semibold", pay.cls)}>
                                                        {pay.label}
                                                    </span>
                                                    {order.paymentMethod ? (
                                                        <span className="text-[10px] font-bold uppercase text-slate-400">{order.paymentMethod}</span>
                                                    ) : null}
                                                    {order.cod ? (
                                                        <span className="text-[10px] font-semibold text-slate-500">
                                                            {order.cod.percent}% advance: wallet {money(order.cod.advanceWalletAmount)} + online {money(order.cod.advanceOnlineAmount)}
                                                        </span>
                                                    ) : null}
                                                </div>
                                            );
                                        })()}
                                    </td>
                                    <td className="px-4 py-3.5 text-right">
                                        <div className="flex flex-col items-end">
                                            <span className="text-sm font-semibold text-slate-900">
                                                ₹{(order.refundedAmount > 0 ? order.netAfterReturn : order.amount).toLocaleString()}
                                            </span>
                                            {order.refundedAmount > 0 ? (
                                                <span className="text-[10px] font-bold text-rose-500 mt-0.5">
                                                    −₹{order.refundedAmount.toLocaleString()} refunded
                                                </span>
                                            ) : (
                                                <span className="text-[10px] font-bold text-slate-400 mt-0.5">{order.payment}</span>
                                            )}
                                        </div>
                                    </td>
                                    <td className="px-4 py-3.5 text-right">
                                        <div className="flex items-center justify-end gap-2">
                                            <button
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    navigate(`/admin/quick-commerce/orders/view/${order.id}`);
                                                }}
                                                className="p-2 bg-white border border-slate-200 text-slate-500 hover:text-emerald-700 hover:bg-emerald-50 rounded-lg transition-all"
                                            >
                                                <Eye className="h-4 w-4" />
                                            </button>
                                            {(
                                                <button
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        deleteOrder(order);
                                                    }}
                                                    aria-label={`Delete order ${order.id}`}
                                                    title="Delete order"
                                                    className="p-2 bg-white border border-slate-200 text-red-600 hover:bg-red-50 rounded-lg transition-all"
                                                >
                                                    <Trash2 className="h-4 w-4" />
                                                </button>
                                            )}
                                        </div>
                                    </td>
                                </tr>
                            )) : (
                                <tr>
                                    <td colSpan="7" className="px-4 py-20 text-center">
                                        <div className="flex flex-col items-center gap-4">
                                            <div className="h-12 w-12 bg-slate-100 rounded-full flex items-center justify-center">
                                                <Search className="h-6 w-6 text-slate-400" />
                                            </div>
                                            <div>
                                                <h4 className="text-sm font-semibold text-slate-900">No orders found</h4>
                                                <p className="text-xs text-slate-500 mt-1">We couldn't find any orders matching your search.</p>
                                            </div>
                                        </div>
                                    </td>
                                </tr>
                            )}
                        </tbody>
                    </table>
                </div>

                <div className="p-4 border-t border-slate-200">
                    <Pagination
                        page={page}
                        totalPages={Math.ceil(total / pageSize) || 1}
                        total={total}
                        pageSize={pageSize}
                        onPageChange={(p) => fetchOrders(p)}
                        onPageSizeChange={(newSize) => {
                            setPageSize(newSize);
                            setPage(1);
                        }}
                        loading={isLoading}
                    />
                </div>
            </Card>
        </div>
    );
};

export default OrdersList;
