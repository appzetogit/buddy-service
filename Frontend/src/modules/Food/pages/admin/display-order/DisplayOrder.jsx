import DisplayOrderManager from "@/shared/components/DisplayOrderManager";
import { adminAPI } from "@food/api";

const TABS = [
  { key: "restaurant", label: "Restaurants" },
  { key: "category", label: "Categories" },
  { key: "food", label: "Food Items", parents: [{ type: "restaurant", label: "Restaurant" }] },
];

const api = { list: adminAPI.getDisplayOrder, save: adminAPI.saveDisplayOrder };

export default function FoodDisplayOrder() {
  return <DisplayOrderManager tabs={TABS} api={api} />;
}
