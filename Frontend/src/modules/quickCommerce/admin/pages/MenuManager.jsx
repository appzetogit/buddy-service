import MenuManager from "@/shared/components/MenuManager";
import { adminApi } from "../services/adminApi";

export default function QuickMenuManager() {
  return (
    <MenuManager
      title="Menu Manager"
      subtitle="Organize a seller's products by category, change price, sale price and stock, and switch products on or off."
      sourceLabel="Seller"
      fileBase="products"
      uploadPath="/admin/quick-commerce/products/bulk-upload"
      showSalePrice
      showStock
      loadSources={async () => {
        const res = await adminApi.getSellerOptions();
        const items = res?.data?.result?.items || res?.data?.data?.items || res?.data?.result || [];
        return (Array.isArray(items) ? items : [])
          .map((s) => ({ id: String(s._id || s.id || ""), label: s.shopName || s.ownerName || "Seller" }))
          .filter((s) => s.id)
          .sort((a, b) => a.label.localeCompare(b.label));
      }}
      loadItems={async (sellerId) => {
        const all = [];
        for (let page = 1; page <= 20; page += 1) {
          const res = await adminApi.getProducts({ sellerId, page, limit: 100 });
          const { items = [], total = 0 } = res.data.result || {};
          all.push(...items);
          if (all.length >= total || !items.length) break;
        }
        return all.map((p) => ({
          id: String(p._id || p.id), name: p.name, category: p.categoryId?.name || p.headerId?.name || "",
          price: p.variants?.[0]?.price ?? p.price, salePrice: p.variants?.[0]?.salePrice ?? p.salePrice ?? 0,
          stock: p.variants?.length === 1 ? p.variants[0].stock : p.variants?.length > 1 ? undefined : p.stock,
          active: p.status ? p.status === "active" : p.isActive !== false,
          locked: (p.variants || []).length > 1,
        }));
      }}
      saveChanges={async (sellerId, changes) => (await adminApi.quickUpdateProducts({ sellerId, items: changes })).data?.result || {}}
      fetchFile={(sellerId, existing) => (existing ? adminApi.getProductBulkExport(sellerId) : adminApi.getProductBulkTemplate(sellerId))}
    />
  );
}
