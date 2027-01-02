import { Link } from "react-router-dom";
import { Package } from "lucide-react";
import { CUSTOMER_SERVICES, launchDateInfo } from "../utils/serviceLaunch";

const Picture = ({ service, className }) =>
  service.image ? <img src={service.image} alt="" className={`${className} object-contain`} /> : <Package className={`${className} text-white`} strokeWidth={1.5} />;

/** One service is not open yet: its own "coming soon" page, with the way to the services that are. */
export default function ServiceComingSoon({ service, services }) {
  const info = services[service.key];
  const launch = launchDateInfo(info.launchDate);
  const open = CUSTOMER_SERVICES.filter((s) => s.key !== service.key && !services[s.key]?.comingSoon);
  return (
    <div className="relative flex min-h-[100dvh] w-full flex-col items-center justify-center overflow-hidden bg-gradient-to-br from-emerald-600 via-green-600 to-teal-700 px-6 py-10 text-center text-white">
      <div className="pointer-events-none absolute -left-24 -top-24 h-72 w-72 rounded-full bg-white/10 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-28 -right-20 h-80 w-80 rounded-full bg-lime-300/20 blur-3xl" />

      <div className="relative z-10 flex w-full max-w-md flex-col items-center">
        <div className="mb-6 flex h-32 w-32 items-center justify-center rounded-full bg-white/15 ring-8 ring-white/10">
          <Picture service={service} className="h-20 w-20" />
        </div>
        <span className="mb-3 rounded-full bg-white/15 px-4 py-1 text-sm font-bold text-white">{service.label}</span>
        <h1 className="text-4xl font-black leading-tight text-white">{info.title}</h1>
        <p className="mt-3 whitespace-pre-line text-base font-medium leading-relaxed text-white">{info.message}</p>

        {launch && (
          <div className="mt-6 w-full rounded-2xl bg-white/15 px-6 py-4">
            <p className="text-sm font-semibold text-white">Coming soon on</p>
            <p className="text-2xl font-black text-white">{launch.label}</p>
            <p className="mt-1 text-sm font-bold text-white">{launch.left}</p>
          </div>
        )}

        {open.length > 0 && (
          <div className="mt-8 w-full">
            <p className="text-sm font-bold text-white">Open now</p>
            <div className="mt-3 flex flex-wrap justify-center gap-3">
              {open.map((s) => (
                <Link key={s.key} to={s.path} className="flex w-28 flex-col items-center gap-1 rounded-2xl bg-white/15 p-3 text-sm font-bold text-white transition hover:bg-white/25">
                  <Picture service={s} className="h-10 w-10" />
                  {s.label}
                </Link>
              ))}
            </div>
          </div>
        )}
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <Link to={service.orders} className="rounded-full border border-white/50 px-5 py-2.5 text-sm font-bold text-white">My orders</Link>
          <Link to="/food/user/profile" className="rounded-full border border-white/50 px-5 py-2.5 text-sm font-bold text-white">Profile</Link>
        </div>
      </div>
    </div>
  );
}
