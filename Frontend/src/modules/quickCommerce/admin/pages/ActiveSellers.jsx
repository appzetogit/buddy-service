import React, { useEffect, useMemo, useState } from 'react';
import {
  HiOutlineArrowPath,
  HiOutlineBuildingOffice2,
  HiOutlineCalendarDays,
  HiOutlineCheckCircle,
  HiOutlineCube,
  HiOutlineEnvelope,
  HiOutlineEye,
  HiOutlineMagnifyingGlass,
  HiOutlineMapPin,
  HiOutlinePencilSquare,
  HiOutlinePhone,
  HiOutlineTrash,
} from 'react-icons/hi2';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import Card from '@shared/components/ui/Card';
import Badge from '@shared/components/ui/Badge';
import { adminApi } from '../services/adminApi';
import ConfirmDeleteDialog from '@shared/components/ConfirmDeleteDialog';
import SellerEditModal from '../components/SellerEditModal';
import OutletBadge from '../components/OutletBadge';
import { OrderSwitchFilter, OrderSwitchTag } from "@shared/components/OrderSwitch"
import { DocStatusFilter, DocStatusTag, useVerificationChanged } from "@shared/components/DocStatus"

const formatDate = (value) => {
  if (!value) return 'N/A';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'N/A';
  return date.toLocaleDateString('en-IN', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
};

const resolveSellerProductCount = (seller = {}) => {
  const raw = seller.productCount ?? seller.productsCount ?? seller.totalProducts;
  const count = Number(raw);
  return Number.isFinite(count) && count >= 0 ? count : 0;
};

const ActiveSellers = () => {
  const navigate = useNavigate();
  const [sellers, setSellers] = useState([]);
  const [searchTerm, setSearchTerm] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [editingSeller, setEditingSeller] = useState(null);
  const [brandId, setBrandId] = useState('');
  const [adding, setAdding] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const loadActiveSellers = async () => {
    setIsLoading(true);
    try {
      const response = await adminApi.getSellers();
      const items =
        response?.data?.result?.items ||
        response?.data?.data?.items ||
        response?.data?.result ||
        [];
      setSellers(Array.isArray(items) ? items : []);
    } catch (error) {
      toast.error('Failed to load approved sellers');
      setSellers([]);
    } finally {
      setIsLoading(false);
    }
  };

  const confirmDelete = async () => {
    setDeleting(true);
    try {
      await adminApi.deleteSeller(deleteTarget._id || deleteTarget.id);
      toast.success(`${deleteTarget.shopName || 'Seller'} deleted`);
      setDeleteTarget(null);
      loadActiveSellers();
    } catch (error) {
      toast.error(error?.response?.data?.message || 'Failed to delete seller');
    } finally {
      setDeleting(false);
    }
  };

  useEffect(() => {
    loadActiveSellers();
  }, []);

  const [docsFilter, setDocsFilter] = useState('');
  const [ordersFilter, setOrdersFilter] = useState(''); // '', 'on' or 'off'
  useVerificationChanged(loadActiveSellers);
  const [zoneFilter, setZoneFilter] = useState('');
  const [zones, setZones] = useState([]);
  useEffect(() => {
    adminApi.getZones({ limit: 1000 })
      .then((res) => {
        const d = res?.data?.data || res?.data?.result || {};
        setZones(Array.isArray(d) ? d : d.zones || d.items || []);
      })
      .catch(() => toast.error('Failed to load zones'));
  }, []);
  const zoneNames = useMemo(() => new Map(zones.map((z) => [String(z._id || z.id), z.name || z.zoneName])), [zones]);
  // The name saved on a seller goes stale when a zone is renamed, so the zone's own name wins.
  const zoneNameOf = (seller) => zoneNames.get(String(seller.zoneId)) || seller.zoneName || '';
  const zoneSellers = useMemo(
    () => (zoneFilter ? sellers.filter((s) => String(s.zoneId) === zoneFilter) : sellers),
    [sellers, zoneFilter],
  );
  const docCounts = zoneSellers.reduce((acc, s) => ({ ...acc, [s.docStatus]: (acc[s.docStatus] || 0) + 1 }), {});

  const listedSellers = useMemo(() => {
    const query = searchTerm.trim().toLowerCase();
    const byBrand = brandId ? zoneSellers.filter((seller) => String(seller._id || seller.id) === brandId || String(seller.parentSellerId || '') === brandId) : zoneSellers;
    const byDocs = docsFilter ? byBrand.filter((seller) => seller.docStatus === docsFilter) : byBrand;
    if (!query) return byDocs;
    return byDocs.filter((seller) =>
      [
        seller.shopName,
        seller.ownerName,
        seller.email,
        seller.phone,
        seller.category,
        seller.location,
        zoneNameOf(seller),
      ]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(query)),
    );
  }, [searchTerm, zoneSellers, zoneNames, docsFilter, brandId]);
  const ordersOn = listedSellers.filter((seller) => seller.isAcceptingOrders).length;
  const orderCounts = { on: ordersOn, off: listedSellers.length - ordersOn };
  const filteredSellers = ordersFilter ? listedSellers.filter((seller) => seller.isAcceptingOrders === (ordersFilter === 'on')) : listedSellers;

  const stats = useMemo(
    () => ({
      total: sellers.length,
      withLocation: sellers.filter((seller) => seller.location).length,
      withDocs: sellers.filter(
        (seller) =>
          seller?.documents?.shopLicenseNumber ||
          seller?.documents?.gstNumber ||
          seller?.documents?.panNumber ||
          seller?.documents?.fssaiNumber,
      ).length,
    }),
    [sellers],
  );

  return (
    <div className="ds-section-spacing animate-in fade-in slide-in-from-bottom-2 duration-700 pb-16">
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="ds-h1 flex items-center gap-2">
            Active Sellers
            <Badge variant="success" className="admin-tiny px-1.5 py-0 font-bold">
              Approved
            </Badge>
          </h1>
          <p className="ds-description mt-0.5">
            Approved quick-commerce sellers who can access the seller dashboard.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setAdding(true)}
            className="inline-flex items-center gap-2 rounded-lg bg-green-600 px-4 py-3 text-sm font-bold text-white"
          >
            + Add seller
          </button>
          <button
            type="button"
            onClick={loadActiveSellers}
            className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-3 text-sm font-medium text-white"
          >
            <HiOutlineArrowPath className={`h-4 w-4 ${isLoading ? 'animate-spin' : ''}`} />
            Refresh List
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        {[
          {
            label: 'Approved sellers',
            val: stats.total,
            icon: HiOutlineCheckCircle,
            tone: 'text-emerald-600 bg-emerald-50',
          },
          {
            label: 'Location ready',
            val: stats.withLocation,
            icon: HiOutlineMapPin,
            tone: 'text-sky-600 bg-sky-50',
          },
          {
            label: 'Docs added',
            val: stats.withDocs,
            icon: HiOutlineBuildingOffice2,
            tone: 'text-amber-600 bg-amber-50',
          },
        ].map((stat) => (
          <Card key={stat.label} className="border border-slate-200 shadow-sm p-5">
            <div className="flex items-center justify-between">
              <div>
                <p className="ds-label">{stat.label}</p>
                <h4 className="ds-stat-medium mt-1">{stat.val}</h4>
              </div>
              <div className={`h-12 w-12 rounded-xl flex items-center justify-center shadow-inner ${stat.tone}`}>
                <stat.icon className="h-6 w-6" />
              </div>
            </div>
          </Card>
        ))}
      </div>

      <Card className="gap-0 py-0 border border-slate-200 shadow-sm overflow-hidden rounded-xl">
        <div className="p-4 border-b border-slate-200 flex flex-col gap-4 md:flex-row md:items-center md:justify-between bg-white">
          <div className="relative flex-1 w-full max-w-md">
            <HiOutlineMagnifyingGlass className="absolute left-4 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <input
              type="text"
              placeholder="Search by shop, owner, email, phone, zone..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-10 pr-4 py-2.5 bg-white border border-slate-200 rounded-lg text-sm outline-none focus:ring-2 focus:ring-blue-500/30"
            />
          </div>
          <select
            aria-label="Filter by zone"
            value={zoneFilter}
            onChange={(e) => setZoneFilter(e.target.value)}
            className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm font-medium text-slate-700 outline-none focus:ring-2 focus:ring-blue-500/30 md:mr-auto md:w-52"
          >
            <option value="">All zones</option>
            {[...zoneNames].map(([id, name]) => (
              <option key={id} value={id}>{name}</option>
            ))}
          </select>
          <div className="flex items-center gap-2 rounded-xl bg-emerald-50 px-4 py-2 border border-emerald-100">
            <HiOutlineCheckCircle className="h-4 w-4 text-emerald-600" />
            <span className="text-[10px] font-bold text-emerald-700 uppercase tracking-widest">
              Live approved seller accounts
            </span>
          </div>
        </div>

        <DocStatusFilter className="px-4 py-3" value={docsFilter} counts={docCounts} onChange={setDocsFilter} />
        <OrderSwitchFilter className="px-4 pb-3" value={ordersFilter} counts={orderCounts} onChange={setOrdersFilter} />
        {brandId && (
          <div className="px-4 pb-2">
            <button type="button" onClick={() => setBrandId('')} className="rounded-full bg-indigo-100 px-3 py-1 text-xs font-bold text-indigo-700">Showing one brand (main + outlets) ✕</button>
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full table-fixed text-left border-collapse">
            <colgroup>
              <col style={{ width: '21%' }} />
              <col style={{ width: '19%' }} />
              <col style={{ width: '14%' }} />
              <col style={{ width: '12%' }} />
              <col style={{ width: '11%' }} />
              <col style={{ width: '9%' }} />
              <col style={{ width: '14%' }} />
            </colgroup>
            <thead>
              <tr className="bg-slate-50/50 border-b border-slate-100">
                <th className="ds-table-header-cell px-4">Seller</th>
                <th className="ds-table-header-cell px-4">Contact</th>
                <th className="ds-table-header-cell px-4">Category</th>
                <th className="ds-table-header-cell px-4">Zone</th>
                <th className="ds-table-header-cell px-4">Products</th>
                <th className="ds-table-header-cell px-4">Approved on</th>
                <th className="ds-table-header-cell px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-50">
              {!isLoading && filteredSellers.length > 0 ? (
                filteredSellers.map((seller) => {
                  const zoneName = zoneNameOf(seller);
                  const productCount = resolveSellerProductCount(seller);
                  return (
                    <tr key={seller._id || seller.id} className="hover:bg-slate-50/30 transition-colors">
                      <td className="px-4 py-4">
                        <div className="flex min-w-0 items-center gap-3">
                          <div className="h-10 w-10 rounded-xl overflow-hidden bg-slate-100 ring-2 ring-slate-100 flex items-center justify-center text-slate-400 shrink-0">
                            {seller.shopInfo?.shopImage ? (
                              <img src={seller.shopInfo.shopImage} alt={seller.shopName || 'Store'} className="h-full w-full object-cover" />
                            ) : (
                              <HiOutlineBuildingOffice2 className="h-5 w-5" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold text-slate-900" title={seller.shopName || 'Store'}>{seller.shopName || 'Store'}</p>
                            {seller.publicCode && <p className="text-[11px] font-bold tracking-wider text-slate-500">#{seller.publicCode}</p>}
                            <OutletBadge seller={seller} onBrand={setBrandId} />
                            <DocStatusTag status={seller.docStatus} missing={seller.missingDocs} />
                            <OrderSwitchTag on={seller.isAcceptingOrders} />
                            <p className="truncate text-xs font-medium text-slate-500">{seller.ownerName || 'Seller'}</p>
                            <p className="mt-1 line-clamp-2 break-words text-xs text-slate-400" title={seller.location || ''}>
                              {seller.location || 'Location not added yet'}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-4">
                        <div className="min-w-0 space-y-2">
                          <div className="flex items-center gap-2 text-sm text-slate-700">
                            <HiOutlineEnvelope className="h-4 w-4 shrink-0 text-slate-400" />
                            <span className="min-w-0 break-all">{seller.email || 'No email'}</span>
                          </div>
                          <div className="flex items-center gap-2 text-sm text-slate-700">
                            <HiOutlinePhone className="h-4 w-4 shrink-0 text-slate-400" />
                            <span className="min-w-0 break-all">{seller.phone || 'No phone'}</span>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-4">
                        {(() => {
                          // Long comma-separated category lists wrap as chips (first two shown, rest as +N; full list on hover).
                          const cats = Array.isArray(seller.businessCategories) && seller.businessCategories.length
                            ? seller.businessCategories.map((c) => c.label)
                            : String(seller.category || '').split(',').map((c) => c.trim()).filter(Boolean);
                          return (
                            <div className="flex flex-wrap gap-1.5" title={cats.join(', ')}>
                              {cats.slice(0, 2).map((c) => (
                                <Badge key={c} variant="secondary" className="max-w-full whitespace-normal break-words text-[10px] font-semibold">
                                  {c}
                                </Badge>
                              ))}
                              {cats.length > 2 && (
                                <Badge variant="secondary" className="text-[10px] font-semibold">+{cats.length - 2}</Badge>
                              )}
                            </div>
                          );
                        })()}
                      </td>
                      <td className="px-4 py-4">
                        <div className="inline-flex max-w-full items-center gap-2 rounded-lg bg-sky-50 px-2.5 py-1.5 border border-sky-100">
                          <HiOutlineMapPin className="h-4 w-4 text-sky-600 shrink-0" />
                          <span className="min-w-0 break-words text-xs font-semibold text-slate-700">
                            {zoneName || 'Zone not set'}
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-4">
                        <div className="inline-flex items-center gap-1.5 rounded-lg bg-blue-50 px-2.5 py-1.5 border border-blue-100">
                          <HiOutlineCube className="h-4 w-4 text-blue-600 shrink-0" />
                          <span className="text-xs font-bold text-slate-800">
                            {productCount}
                          </span>
                          <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                            {productCount === 1 ? 'product' : 'products'}
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-4">
                        <span className="text-sm text-slate-700">
                          {formatDate(seller.approvedAt || seller.applicationDate)}
                        </span>
                      </td>
                      <td className="px-4 py-4 text-right">
                        <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          title="View seller"
                          aria-label={`View ${seller.shopName || 'seller'}`}
                          onClick={() => navigate(`/admin/quick-commerce/sellers/active/${seller._id || seller.id}`)}
                          className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-slate-100 text-slate-700 border border-slate-200 transition hover:bg-red-50 hover:text-red-600 hover:ring-red-100"
                        >
                          <HiOutlineEye className="h-5 w-5" />
                        </button>
                        {!seller.isOutlet && (
                          <button
                            type="button"
                            title="Add outlet"
                            onClick={() => navigate(`/admin/quick-commerce/sellers/add-outlet/${seller._id || seller.id}`)}
                            className="inline-flex h-9 items-center justify-center rounded-lg border border-slate-200 bg-slate-100 px-2 text-xs font-bold text-slate-700 transition hover:bg-green-50 hover:text-green-700"
                          >
                            + Outlet
                          </button>
                        )}
                        <button
                          type="button"
                          title="Edit seller"
                          aria-label={`Edit ${seller.shopName || 'seller'}`}
                          onClick={() => setEditingSeller(seller)}
                          className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-slate-100 text-slate-700 border border-slate-200 transition hover:bg-blue-50 hover:text-blue-600"
                        >
                          <HiOutlinePencilSquare className="h-5 w-5" />
                        </button>
                        <button
                          type="button"
                          title="Delete seller"
                          aria-label={`Delete ${seller.shopName || 'seller'}`}
                          onClick={() => setDeleteTarget(seller)}
                          className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-slate-100 text-red-600 transition hover:bg-red-50"
                        >
                          <HiOutlineTrash className="h-5 w-5" />
                        </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={7} className="px-4 py-14 text-center">
                    <div className="flex flex-col items-center gap-3 text-slate-400">
                      <HiOutlineCalendarDays className={`h-10 w-10 ${isLoading ? 'animate-pulse' : ''}`} />
                      <p className="text-sm font-semibold text-slate-500">
                        {isLoading ? 'Loading approved sellers...' : 'No approved sellers found yet'}
                      </p>
                    </div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>
      <ConfirmDeleteDialog
        open={Boolean(deleteTarget)}
        noun="seller"
        subject={deleteTarget?.shopName || deleteTarget?.ownerName || ''}
        note={`The shop${deleteTarget?.outletCount ? `, its ${deleteTarget.outletCount} outlet(s)` : ''} and all products stop showing to customers, and the seller can no longer log in. This cannot be undone.`}
        busy={deleting}
        onConfirm={confirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
      {adding && <SellerEditModal seller={{}} onClose={() => setAdding(false)} onSaved={() => { setAdding(false); loadActiveSellers(); }} />}
      {editingSeller && (
        <SellerEditModal seller={editingSeller} onClose={() => setEditingSeller(null)} onSaved={() => { setEditingSeller(null); loadActiveSellers(); }} />
      )}
    </div>
  );
};

export default ActiveSellers;
