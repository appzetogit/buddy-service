import DisplayOrderManager from "@/shared/components/DisplayOrderManager";
import { adminApi } from "../services/adminApi";

const TABS = [
  { key: "seller", label: "Sellers" },
  {
    key: "category",
    label: "Categories",
    parents: [
      { type: "category", label: "Header (choose to order its categories)", optional: true },
      { type: "category", label: "Category (choose to order its subcategories)", optional: true },
    ],
  },
  { key: "product", label: "Products", parents: [{ type: "seller", label: "Seller" }] },
];

const api = { list: adminApi.getDisplayOrder, save: adminApi.saveDisplayOrder };

export default function QuickDisplayOrder() {
  return <DisplayOrderManager tabs={TABS} api={api} />;
}
