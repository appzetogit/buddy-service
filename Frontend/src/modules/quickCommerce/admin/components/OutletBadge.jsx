/** Multi-outlet marker for admin lists: "Outlet of X" on a branch, "N outlets" (names on hover) on a main seller. Click filters the brand. */
export default function OutletBadge({ seller, onBrand }) {
  if (seller?.isOutlet) {
    return (
      <button type="button" onClick={() => onBrand?.(seller.parentSellerId)} className="mt-0.5 inline-flex rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] font-bold text-indigo-700" title="Show this brand only">
        Outlet of {seller.mainSellerName || 'main store'}
      </button>
    );
  }
  if (seller?.outletCount > 0) {
    return (
      <button type="button" onClick={() => onBrand?.(seller._id || seller.id)} className="mt-0.5 inline-flex rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] font-bold text-indigo-700" title={(seller.outletNames || []).join(', ')}>
        {seller.outletCount} outlet{seller.outletCount > 1 ? 's' : ''}: {(seller.outletNames || []).slice(0, 2).join(', ')}{seller.outletCount > 2 ? ` +${seller.outletCount - 2}` : ''}
      </button>
    );
  }
  return null;
}
