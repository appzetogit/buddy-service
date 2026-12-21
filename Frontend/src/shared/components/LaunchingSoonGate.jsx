import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import apiClient from "@food/api/axios";
import { useAuth } from "@core/context/AuthContext";
import LaunchingSoon from "./LaunchingSoon";

// Customer-app screens only. Admin, seller, restaurant and driver pages are never gated.
const CUSTOMER_PREFIXES = ["/food/user", "/quick", "/taxi", "/user/auth"];
const isCustomerPath = (p) => CUSTOMER_PREFIXES.some((x) => p === x || p.startsWith(`${x}/`));

const STORE_KEY = "launching_soon_state";
const REFRESH_MS = 60 * 1000;

const readStored = () => {
  try { return JSON.parse(sessionStorage.getItem(STORE_KEY)) || { blocked: false }; } catch { return { blocked: false }; }
};

/**
 * Asks the server whether THIS customer (or guest) is held on the Launching Soon screen. Fails open: if
 * the request fails the app opens as usual. The last answer is remembered for the tab, so a held
 * customer does not see the app flash before the answer arrives.
 */
export default function LaunchingSoonGate({ children }) {
  const { pathname } = useLocation();
  const { isAuthenticated } = useAuth();
  const customer = isCustomerPath(pathname);
  const [state, setState] = useState(readStored);

  useEffect(() => {
    if (!customer) return undefined;
    let alive = true;
    const load = () =>
      apiClient
        .get("/launching-soon")
        .then((res) => {
          if (!alive) return;
          const next = res?.data?.data || { blocked: false };
          sessionStorage.setItem(STORE_KEY, JSON.stringify(next));
          setState(next);
        })
        .catch(() => {});
    load();
    const timer = setInterval(load, REFRESH_MS); // an admin switch-off lets a held customer in without a reload
    const onVisible = () => document.visibilityState === "visible" && load();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      alive = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [customer, isAuthenticated]); // a new login or registration asks again at once

  if (customer && state.blocked) {
    return <LaunchingSoon title={state.title} message={state.message} launchDate={state.launchDate} userNumber={state.userNumber} showLogout={Boolean(isAuthenticated)} />;
  }
  return children;
}
