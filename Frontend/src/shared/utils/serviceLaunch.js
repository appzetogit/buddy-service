import { createContext, useContext } from "react";

/** The four customer services. `starts` = pages where something new is ordered; running orders, profile and help stay open. */
export const CUSTOMER_SERVICES = [
  {
    key: "food", label: "Food", image: "/super-app/food.png", path: "/food/user", orders: "/food/user/orders",
    starts: /^\/food\/user(\/(under-250|categories|category|restaurants|search|product|cart|offers|gourmet|collections|dining)(\/.*)?)?$/,
  },
  {
    key: "quick_commerce", label: "Marketplace", image: "/super-app/grocery.png", path: "/quick", orders: "/quick/orders",
    starts: /^\/quick(\/(home|cart|products|shop|categories|category|product|checkout|search)(\/.*)?)?$/,
  },
  {
    key: "taxi", label: "Taxi", image: "/super-app/taxi.png", path: "/taxi/user", orders: "/taxi/user/activity",
    starts: /^\/taxi(\/user(\/(ride\/select-[^/]+|intercity|cab)(\/.*)?)?)?$/,
  },
  {
    key: "parcel", label: "Parcel", image: null, path: "/taxi/user/parcel/type", orders: "/taxi/user/activity",
    starts: /^\/taxi\/user\/parcel\/(type|details|contacts)$/,
  },
];

const CUSTOMER_PREFIXES = ["/food/user", "/quick", "/taxi"];
export const isCustomerPath = (pathname) => CUSTOMER_PREFIXES.some((x) => pathname === x || pathname.startsWith(`${x}/`));

/** "2027-02-01" -> { label: "1 February", left: "30 days to go" }; null without a date or once it has passed. */
export const launchDateInfo = (value, now = new Date()) => {
  if (!value) return null;
  const date = new Date(`${value}T00:00:00Z`);
  const days = Math.round((date - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / 86400000);
  if (!(days >= 0)) return null;
  return {
    label: date.toLocaleDateString("en-IN", { day: "numeric", month: "long", timeZone: "UTC" }),
    left: days === 0 ? "Launching today!" : days === 1 ? "1 day to go" : `${days} days to go`,
  };
};

export const serviceOfPath = (pathname) => {
  const path = pathname.replace(/\/+$/, "");
  return CUSTOMER_SERVICES.find((s) => s.starts.test(path)) || null;
};

/** { food: { comingSoon, title, message, launchDate }, ... } as the server sent it; empty until it answers. */
export const ServiceLaunchContext = createContext({});
export const useServiceLaunch = () => useContext(ServiceLaunchContext);
