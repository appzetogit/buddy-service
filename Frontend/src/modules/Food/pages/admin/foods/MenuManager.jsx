import MenuManager from "@/shared/components/MenuManager";
import { adminAPI } from "@food/api";

const unwrap = (res) => res?.data?.data || {};

export default function FoodMenuManager() {
  return (
    <MenuManager
      title="Menu Manager"
      subtitle="Organize a restaurant's food items by category, change prices and switch items on or off."
      sourceLabel="Restaurant"
      fileBase="food"
      uploadPath="/admin/food/foods/bulk-upload"
      addPath="/admin/food/foods"
      loadSources={async () => {
        const list = unwrap(await adminAPI.getRestaurants({ status: "approved" }));
        return (Array.isArray(list) ? list : list.restaurants || [])
          .map((r) => ({ id: String(r._id || r.id), label: r.restaurantName || r.name || "Restaurant" }))
          .sort((a, b) => a.label.localeCompare(b.label));
      }}
      loadItems={async (restaurantId) => {
        const { foods = [] } = unwrap(await adminAPI.getFoods({ restaurantId, limit: 1000 }));
        return foods.map((f) => ({
          id: String(f._id || f.id), name: f.name, category: f.categoryName, price: f.price,
          active: f.isAvailable !== false, locked: (f.variants || []).length > 0, vegType: f.foodType,
        }));
      }}
      saveChanges={async (restaurantId, changes) => unwrap(await adminAPI.quickUpdateFoods({
        restaurantId,
        items: changes.map(({ id, price, active }) => ({ id, ...(price !== undefined ? { price } : {}), ...(active !== undefined ? { isAvailable: active } : {}) })),
      }))}
      fetchFile={(restaurantId, existing) => (existing ? adminAPI.getFoodBulkExport(restaurantId) : adminAPI.getFoodBulkTemplate(restaurantId))}
    />
  );
}
