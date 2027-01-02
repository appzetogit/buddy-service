import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import apiClient from "@food/api/axios";
import ServiceComingSoon from "./ServiceComingSoon";
import { ServiceLaunchContext, isCustomerPath, serviceOfPath } from "../utils/serviceLaunch";

const STORE_KEY = "service_launch_state";
const REFRESH_MS = 60 * 1000;
const readStored = () => {
  try { return JSON.parse(sessionStorage.getItem(STORE_KEY)) || {}; } catch { return {}; }
};

/**
 * Customer site: the pages of a "coming soon" service show its own screen, everything else works. Fails
 * open. The last answer is remembered for the tab, so a held service does not flash before the answer.
 */
export default function ServiceLaunchGate({ children }) {
  const { pathname } = useLocation();
  const customer = isCustomerPath(pathname);
  const [services, setServices] = useState(readStored);

  useEffect(() => {
    if (!customer) return undefined;
    let alive = true;
    const load = () =>
      apiClient.get("/service-launch")
        .then((res) => {
          if (!alive) return;
          const next = res?.data?.data?.services || {};
          sessionStorage.setItem(STORE_KEY, JSON.stringify(next));
          setServices(next);
        })
        .catch(() => {});
    load();
    const timer = setInterval(load, REFRESH_MS);
    const onVisible = () => document.visibilityState === "visible" && load();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      alive = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [customer]);

  const service = serviceOfPath(pathname);
  return (
    <ServiceLaunchContext.Provider value={services}>
      {service && services[service.key]?.comingSoon ? <ServiceComingSoon service={service} services={services} /> : children}
    </ServiceLaunchContext.Provider>
  );
}
