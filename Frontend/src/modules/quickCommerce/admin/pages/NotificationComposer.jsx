import NotificationBroadcast from "@food/pages/admin/system/NotificationBroadcast";

const TARGET_OPTIONS = [
  { value: "ALL_QC", label: "All" },
  { value: "USER", label: "Users" },
  { value: "SELLER", label: "Sellers" },
  { value: "DELIVERY", label: "Delivery Partners" },
  { value: "CUSTOM", label: "Particular Persons" },
];
const PERSON_TYPES = ["USER", "SELLER", "DELIVERY_PARTNER"];

/** The same page as Food, with the Marketplace audiences. */
export default function NotificationComposer() {
  return <NotificationBroadcast targetOptions={TARGET_OPTIONS} personTypes={PERSON_TYPES} />;
}
