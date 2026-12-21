import { Rocket } from "lucide-react";

const clearCustomerSession = () => {
  ["user_accessToken", "user_refreshToken", "user_authenticated", "user_user", "accessToken", "refreshToken", "token", "userToken", "auth_customer"]
    .forEach((key) => localStorage.removeItem(key));
  window.location.assign("/");
};

const ordinal = (n) => {
  const teen = n % 100 >= 11 && n % 100 <= 13;
  return `${n}${teen ? "th" : { 1: "st", 2: "nd", 3: "rd" }[n % 10] || "th"}`;
};

/** { label: "1st January", days: 11 }, or null without a date or once it has passed. */
const launchInfo = (value) => {
  const [y, m, d] = String(value || "").split("-").map(Number);
  if (!y || !m || !d) return null;
  const now = new Date();
  const days = Math.round((Date.UTC(y, m - 1, d) - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / 86400000);
  if (days < 0) return null;
  return { label: `${ordinal(d)} ${new Date(y, m - 1, d).toLocaleString("en", { month: "long" })}`, days };
};

/** Full-screen "Launching soon" page of the customer app. */
export default function LaunchingSoon({ title, message, launchDate, userNumber, showLogout }) {
  const launch = launchInfo(launchDate);
  return (
    <div className="relative flex min-h-[100dvh] w-full flex-col items-center justify-center overflow-hidden bg-gradient-to-br from-emerald-600 via-green-600 to-teal-700 px-6 text-center text-white">
      <div className="pointer-events-none absolute -left-24 -top-24 h-72 w-72 rounded-full bg-white/10 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-28 -right-20 h-80 w-80 rounded-full bg-lime-300/20 blur-3xl" />

      <div className="relative z-10 flex max-w-md flex-col items-center">
        <div className="mb-8 flex h-28 w-28 items-center justify-center rounded-full bg-white/15 ring-8 ring-white/10 backdrop-blur">
          <Rocket className="h-14 w-14 animate-bounce text-white" strokeWidth={1.6} />
        </div>

        <span className="mb-4 rounded-full bg-white/15 px-4 py-1 text-xs font-bold uppercase tracking-[0.25em] backdrop-blur">
          Coming your way
        </span>
        <h1 className="text-4xl font-black leading-tight tracking-tight sm:text-5xl">{title || "Launching Soon"}</h1>
        <p className="mt-4 text-base font-medium leading-relaxed text-white/85 sm:text-lg">{message}</p>

        {launch && (
          <div className="mt-7 w-full rounded-3xl bg-white/15 px-6 py-5 backdrop-blur">
            <p className="text-sm font-semibold text-white/85">Coming soon on</p>
            <p className="text-3xl font-black">{launch.label}</p>
            <p className="mt-1 text-sm font-bold text-lime-200">
              {launch.days === 0 ? "Launching today!" : launch.days === 1 ? "1 day to go" : `${launch.days} days to go`}
            </p>
          </div>
        )}
        {userNumber > 0 && (
          <p className="mt-4 w-full rounded-3xl bg-white px-6 py-4 text-lg font-bold text-green-800">
            You are the <span className="text-2xl font-black">{ordinal(userNumber)}</span> user
          </p>
        )}

        <div className="mt-8 flex items-center gap-2" aria-hidden="true">
          {[0, 1, 2].map((i) => (
            <span key={i} className="h-2.5 w-2.5 animate-pulse rounded-full bg-white/80" style={{ animationDelay: `${i * 0.25}s` }} />
          ))}
        </div>

        {showLogout && (
          <button
            type="button"
            onClick={clearCustomerSession}
            className="mt-10 rounded-full border border-white/40 px-6 py-2.5 text-sm font-bold text-white/90 transition hover:bg-white/10"
          >
            Log out
          </button>
        )}
      </div>
    </div>
  );
}
