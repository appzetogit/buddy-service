import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { motion, MotionConfig, useScroll } from "framer-motion";
import {
  ArrowLeft, ArrowRight, Car, CheckCircle2, Download, Grid2x2, Mail, MapPin, Menu, Phone,
  ShoppingBag, Smartphone, Star, UserPlus, Utensils, X,
} from "lucide-react";
import apiClient from "@/services/api";
import { AppleIcon, FacebookIcon, GooglePlayIcon, InstagramIcon, XIcon, YouTubeIcon } from "./BrandIcons";
import { mergeLanding, serviceSlug } from "./landingContent";
import ServiceDetail from "./ServiceDetail";

const SERVICE_ICONS = [Utensils, ShoppingBag, Car];
const STEP_ICONS = [Smartphone, UserPlus, Grid2x2, CheckCircle2];
const NAV = [["Home", "home"], ["Services", "services"], ["How It Works", "how"], ["Partner With Us", "partner"], ["Contact", "contact"]];
export const BTN = "group inline-flex items-center gap-2 rounded-full bg-[var(--ink)] px-6 py-3 text-sm font-bold text-white shadow-lg shadow-black/10 transition hover:-translate-y-0.5 hover:shadow-xl";
export const ARROW = "h-4 w-4 transition-transform group-hover:translate-x-1";

// Fade-and-rise when the block comes into view.
export const rise = (delay = 0, x = 0) => ({
  initial: { opacity: 0, y: x ? 0 : 36, x },
  whileInView: { opacity: 1, y: 0, x: 0 },
  viewport: { once: true, amount: 0.2 },
  transition: { duration: 0.7, delay, ease: [0.22, 1, 0.36, 1] },
});
export const float = (delay = 0, by = 12) => ({
  animate: { y: [0, -by, 0] },
  transition: { duration: 4.5, delay, repeat: Infinity, ease: "easeInOut" },
});

// Inside the app a normal Link; web and tel/mail links are plain anchors.
export const Go = ({ to, children, ...props }) =>
  to?.startsWith("/") ? <Link to={to} {...props}>{children}</Link>
    : <a href={to || undefined} {...(/^https?:/i.test(to || "") ? { target: "_blank", rel: "noreferrer" } : {})} {...props}>{children}</a>;

const StoreButton = ({ href, store }) => (
  <Go to={href} className={`flex items-center gap-3 rounded-2xl bg-black px-5 py-2.5 text-white transition ${href ? "hover:-translate-y-0.5 hover:shadow-lg" : "cursor-default"}`}>
    {store === "App Store" ? <AppleIcon /> : <GooglePlayIcon />}
    <span className="text-left leading-tight">
      <span className="block text-[10px] uppercase tracking-wider text-white/60">{href ? "Get it on" : "Coming soon"}</span>
      <span className="block text-sm font-bold">{store}</span>
    </span>
  </Go>
);

export const Heading = ({ eyebrow, title, highlight, subtitle, center }) => (
  <motion.div {...rise()} className={center ? "mx-auto max-w-2xl text-center" : ""}>
    {eyebrow && <p className="mb-3 inline-block rounded-full bg-[var(--tint)] px-4 py-1 text-xs font-bold uppercase tracking-widest text-[var(--ink)]">{eyebrow}</p>}
    <h2 className="text-3xl font-black tracking-tight text-[#17240f] sm:text-5xl">{title} <span className="text-[var(--ink)]">{highlight}</span></h2>
    {subtitle && <p className="mt-4 text-base text-[#566350] sm:text-lg">{subtitle}</p>}
  </motion.div>
);

const Wave = ({ className }) => (
  <svg aria-hidden="true" viewBox="0 0 1440 80" preserveAspectRatio="none" className={`block h-10 w-full sm:h-20 ${className}`}>
    <path fill="currentColor" d="M0 40c240 40 480 40 720 8s480-40 720 0v32H0z" />
  </svg>
);

export default function LandingPage() {
  const [data, setData] = useState(null);
  const [menu, setMenu] = useState(false);
  const [review, setReview] = useState(0);
  const { scrollYProgress } = useScroll();
  const { slug } = useParams();
  const { state } = useLocation();
  const navigate = useNavigate();

  // Scroll instead of changing the URL hash; on a service page the section lives on "/".
  const scrollTo = (id) => {
    const el = document.getElementById(`lp-${id}`);
    if (el) el.scrollIntoView({ behavior: "smooth" });
    else navigate("/", { state: { section: id } });
  };

  useEffect(() => {
    if (!data) return;
    if (state?.section) document.getElementById(`lp-${state.section}`)?.scrollIntoView();
    else window.scrollTo(0, 0);
  }, [data, slug, state]);

  useEffect(() => {
    apiClient.get("/common/landing-page")
      .then((res) => setData(mergeLanding(res?.data?.data?.content)))
      .catch(() => setData(mergeLanding(null)));
  }, []);

  useEffect(() => {
    if (!data) return;
    const page = data.services.cards.find((card) => serviceSlug(card) === slug);
    document.title = `${page ? `${page.title} | ` : ""}${data.brand.name} ${data.brand.highlight}`;
  }, [data, slug]);

  if (!data) return <div className="min-h-screen bg-white" />;
  const { brand, hero, steps, download, partner, reviews, contact, footer } = data;
  // Customers use the store app, not the web app: service buttons point to the User App store link (dead until admin sets it).
  const userApp = download.apps.find((a) => a.name === "User App");
  const userStore = (/iphone|ipad|ipod/i.test(window.navigator.userAgent) ? userApp?.iosLink || userApp?.androidLink : userApp?.androidLink || userApp?.iosLink) || "";
  const services = { ...data.services, cards: data.services.cards.map((c) => ({ ...c, button: "Get the App", link: userStore })) };
  const accent = brand.accentColor || "#6fb944";
  const people = reviews.items || [];
  const person = people[review % (people.length || 1)];
  const socials = [[FacebookIcon, contact.facebook, "Facebook"], [InstagramIcon, contact.instagram, "Instagram"], [YouTubeIcon, contact.youtube, "YouTube"], [XIcon, contact.twitter, "X"]];
  const shownNav = NAV.filter(([, id]) => ({ services: services.show, how: steps.show, partner: partner.show }[id] ?? true));
  const service = slug ? services.cards.find((card) => serviceSlug(card) === slug) : null;
  const ticker = services.cards.map((c) => c.title).filter(Boolean);

  const logo = (
    <button type="button" onClick={() => scrollTo("home")} className="flex items-center gap-2 text-left">
      {brand.logoImage && <img src={brand.logoImage} alt="" className="h-11 w-11 rounded-xl bg-white object-contain" />}
      <span className="text-lg font-black leading-5 text-[#17240f]">{brand.name}<br /><span className="text-[var(--ink)]">{brand.highlight}</span></span>
    </button>
  );

  return (
    <MotionConfig reducedMotion="user">
      <div
        id="lp-home"
        style={{ "--accent": accent, "--ink": `color-mix(in srgb, ${accent} 68%, #0b2200)`, "--tint": `color-mix(in srgb, ${accent} 13%, white)` }}
        className="min-h-screen overflow-x-clip bg-white font-sans text-[#17240f] antialiased"
      >
        <motion.div aria-hidden="true" style={{ scaleX: scrollYProgress }} className="fixed inset-x-0 top-0 z-50 h-1 origin-left bg-[var(--accent)]" />

        <header className="sticky top-0 z-40 border-b border-black/5 bg-white/85 backdrop-blur-lg">
          <nav className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3">
            {logo}
            <div className="hidden items-center gap-8 text-sm font-semibold lg:flex">
              {shownNav.map(([text, id]) => (
                <button type="button" key={id} onClick={() => scrollTo(id)} className="relative text-[#3d4a37] after:absolute after:-bottom-1 after:left-0 after:h-0.5 after:w-0 after:bg-[var(--accent)] after:transition-all hover:text-[var(--ink)] hover:after:w-full">{text}</button>
              ))}
            </div>
            <div className="flex items-center gap-2">
              {download.show && <button type="button" onClick={() => scrollTo("download")} className={`${BTN} !hidden !py-2.5 sm:!inline-flex`}><Download className="h-4 w-4" /> Download App</button>}
              <button type="button" aria-label="Menu" aria-expanded={menu} onClick={() => setMenu(!menu)} className="p-2 lg:hidden">{menu ? <X /> : <Menu />}</button>
            </div>
          </nav>
          {menu && (
            <motion.div initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} className="flex flex-col border-t border-black/5 bg-white p-3 lg:hidden">
              {[...shownNav, ...(download.show ? [["Download App", "download"]] : [])].map(([text, id]) => (
                <button type="button" key={id} onClick={() => { setMenu(false); scrollTo(id); }} className="rounded-lg px-3 py-3 text-left font-semibold hover:bg-[var(--tint)]">{text}</button>
              ))}
            </motion.div>
          )}
        </header>

        {service && <ServiceDetail service={service} others={services.cards.filter((card) => card !== service)} />}

        {!service && (<>
        {/* Hero */}
        <div className="relative bg-gradient-to-br from-[var(--tint)] via-white to-[var(--tint)]">
          <motion.div aria-hidden="true" animate={{ scale: [1, 1.25, 1], opacity: [0.25, 0.4, 0.25] }} transition={{ duration: 8, repeat: Infinity }} className="pointer-events-none absolute -left-32 top-10 h-96 w-96 rounded-full bg-[var(--accent)] blur-[130px]" />
          <div className="relative mx-auto grid max-w-6xl items-center gap-12 px-4 py-14 lg:grid-cols-2 lg:py-20">
            <motion.div initial="hide" animate="show" variants={{ show: { transition: { staggerChildren: 0.12 } } }}>
              {[
                hero.badge && (
                  <p className="mb-6 inline-flex items-center gap-2 rounded-full bg-white px-4 py-2 text-xs font-bold shadow-sm">
                    <span className="h-2 w-2 animate-pulse rounded-full bg-[var(--accent)]" /> {hero.badge}
                  </p>
                ),
                <h1 className="text-5xl font-black leading-[1.02] tracking-tight text-[#17240f] sm:text-7xl">
                  {hero.title}<br />{hero.titleLine2}{" "}
                  <span className="relative inline-block text-[var(--ink)]">
                    {hero.highlight}
                    <svg aria-hidden="true" viewBox="0 0 200 12" preserveAspectRatio="none" className="absolute -bottom-2 left-0 h-3 w-full">
                      <motion.path d="M3 9C50 2 130 2 197 7" fill="none" stroke="var(--accent)" strokeWidth="5" strokeLinecap="round" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ delay: 0.8, duration: 0.9 }} />
                    </svg>
                  </span>
                </h1>,
                <p className="mt-7 max-w-lg text-lg text-[#566350]">{hero.subtitle}</p>,
                <div className="mt-8 flex flex-wrap items-center gap-4">
                  {/* web ordering button hidden: customers use the store app */}
                  {hero.trustText && <p className="text-sm font-semibold text-[#566350]">{hero.trustText}</p>}
                </div>,
                <div className="mt-5 flex flex-wrap gap-3">
                  <StoreButton href={hero.androidLink} store="Google Play" />
                  <StoreButton href={hero.iosLink} store="App Store" />
                </div>,
              ].filter(Boolean).map((child, i) => (
                <motion.div key={i} variants={{ hide: { opacity: 0, y: 28 }, show: { opacity: 1, y: 0, transition: { duration: 0.6 } } }}>{child}</motion.div>
              ))}
            </motion.div>

            {hero.image && (
              <motion.div initial={{ opacity: 0, scale: 0.85 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1] }} className="relative mx-auto w-full max-w-lg">
                <motion.div aria-hidden="true" animate={{ rotate: 360 }} transition={{ duration: 40, repeat: Infinity, ease: "linear" }} className="absolute -inset-5 rounded-[46%_54%_52%_48%/50%_46%_54%_50%] border-2 border-dashed border-[var(--accent)] opacity-50" />
                <motion.img {...float(0, 10)} src={hero.image} alt="Food delivery, marketplace and taxi in one app" className="relative aspect-square w-full rounded-[3rem] object-cover shadow-2xl shadow-black/15" />
                {services.cards.slice(0, 3).map((card, i) => {
                  const Icon = SERVICE_ICONS[i];
                  const spot = ["-left-2 top-6 sm:-left-8", "-right-2 top-1/4 sm:-right-8", "bottom-4 left-4 sm:-left-4"][i];
                  return (
                    <motion.div key={i} {...float(i * 0.9, 14)} className={`absolute ${spot} flex items-center gap-2 rounded-2xl bg-white/95 py-2 pl-2 pr-4 text-xs font-bold shadow-xl`}>
                      <span className="rounded-xl bg-[var(--tint)] p-2 text-[var(--ink)]"><Icon className="h-4 w-4" /></span>{card.title}
                    </motion.div>
                  );
                })}
              </motion.div>
            )}
          </div>
          <Wave className="text-[var(--ink)]" />
        </div>

        {ticker.length > 0 && (
          <div aria-hidden="true" className="-mt-px overflow-hidden bg-[var(--ink)] py-4 text-white">
            <motion.div animate={{ x: ["0%", "-50%"] }} transition={{ duration: 25, repeat: Infinity, ease: "linear" }} className="flex w-max whitespace-nowrap text-lg font-black uppercase tracking-widest">
              {[0, 1].map((half) => (
                <span key={half} className="flex">
                  {[0, 1, 2, 3].flatMap((n) => ticker.map((t, i) => <span key={`${n}-${i}`} className="flex items-center">{t}<span className="mx-8 text-[var(--accent)]">✦</span></span>))}
                </span>
              ))}
            </motion.div>
          </div>
        )}

        {/* Services: wide alternating rows */}
        {services.show && (
          <section id="lp-services" className="mx-auto max-w-6xl scroll-mt-20 px-4 py-20">
            <Heading {...services} center />
            <div className="mt-16 space-y-20">
              {services.cards.map((card, i) => {
                const Icon = SERVICE_ICONS[i % SERVICE_ICONS.length];
                const flip = i % 2 === 1;
                return (
                  <div key={i} className="grid items-center gap-10 md:grid-cols-2">
                    <motion.div {...rise(0, flip ? 60 : -60)} className={flip ? "md:order-2" : ""}>
                      <div className="group relative mx-auto flex aspect-square w-full max-w-sm items-center justify-center">
                        <div className="absolute inset-0 rounded-[58%_42%_47%_53%/45%_55%_45%_55%] bg-[var(--tint)] transition-all duration-700 group-hover:rounded-full" />
                        {card.image && <img src={card.image} alt="" loading="lazy" className={`relative transition duration-500 group-hover:scale-105 ${/photo|\/uploads\//.test(card.image) ? "h-[82%] w-[82%] rounded-full object-cover shadow-2xl" : "w-[82%] object-contain drop-shadow-2xl"}`} />}
                        <motion.span {...float(i, 10)} className="absolute right-4 top-6 rounded-2xl bg-white p-4 text-[var(--ink)] shadow-xl"><Icon className="h-7 w-7" /></motion.span>
                      </div>
                    </motion.div>
                    <motion.div {...rise(0.15)} className="text-center md:text-left">
                      <p aria-hidden="true" className="text-7xl font-black text-[var(--tint)]">0{i + 1}</p>
                      <h3 className="-mt-6 text-3xl font-black sm:text-4xl">{card.title}</h3>
                      <p className="mx-auto mt-4 max-w-md text-lg text-[#566350] md:mx-0">{card.text}</p>
                      <div className="mt-7 flex flex-wrap items-center justify-center gap-5 md:justify-start">
                        <Go to={card.link} className={BTN}>{card.button} <ArrowRight className={ARROW} /></Go>
                        <Go to={`/services/${serviceSlug(card)}`} className="font-bold text-[var(--ink)] underline-offset-4 hover:underline">Know more</Go>
                      </div>
                    </motion.div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Steps: a timeline */}
        {steps.show && (
          <section id="lp-how" className="scroll-mt-20 bg-[var(--tint)] py-20">
            <div className="mx-auto max-w-6xl px-4">
              <Heading {...steps} center />
              {steps.image && <motion.img {...rise()} src={steps.image} alt="" loading="lazy" className="mx-auto mt-8 max-h-56 object-contain mix-blend-multiply" />}
              <ol className="relative mt-16 grid gap-10 sm:grid-cols-2 lg:flex lg:justify-between">
                <motion.span aria-hidden="true" initial={{ scaleX: 0 }} whileInView={{ scaleX: 1 }} viewport={{ once: true }} transition={{ duration: 1.4 }} className="absolute left-[10%] right-[10%] top-10 hidden h-1 origin-left rounded bg-[var(--accent)] opacity-40 lg:block" />
                {steps.items.map((step, i) => {
                  const Icon = STEP_ICONS[i % STEP_ICONS.length];
                  return (
                    <motion.li key={i} {...rise(i * 0.2)} className="group relative flex-1 text-center">
                      <span className="relative mx-auto flex h-20 w-20 items-center justify-center rounded-full bg-white text-[var(--ink)] shadow-xl transition duration-300 group-hover:scale-110 group-hover:bg-[var(--ink)] group-hover:text-white">
                        <Icon className="h-8 w-8" />
                        <span className="absolute -right-1 -top-1 flex h-7 w-7 items-center justify-center rounded-full bg-[var(--ink)] text-xs font-black text-white ring-2 ring-white">{i + 1}</span>
                      </span>
                      <span className="mt-5 block text-lg font-bold">{step.title}</span>
                    </motion.li>
                  );
                })}
              </ol>
            </div>
          </section>
        )}

        {/* Partners: round portraits, registration happens in the partner's app */}
        {partner.show && (
          <section id="lp-partner" className="mx-auto max-w-6xl scroll-mt-20 px-4 py-20">
            <Heading eyebrow={partner.subtitle} title={partner.title} highlight={partner.highlight} subtitle={partner.text} center />
            <div className="mt-14 grid justify-items-center gap-x-8 gap-y-14 sm:grid-cols-2 lg:grid-cols-4">
              {partner.cards.map((card, i) => {
                // A card's own link wins; otherwise the links of its app in the Download section.
                const app = download.apps.find((a) => a.name === card.appName);
                const android = card.androidLink || app?.androidLink;
                const ios = card.iosLink || app?.iosLink;
                const store = /iphone|ipad|ipod/i.test(window.navigator.userAgent) ? ios || android : android || ios;
                return (
                  <motion.div key={i} {...rise(i * 0.12)} className="flex w-full max-w-[16rem] flex-col items-center text-center">
                    <Go to={store || (/^(Restaurant|Seller) App$/.test(card.appName) ? card.link : undefined)} className="group block">
                      <span className="mx-auto flex h-48 w-48 items-center justify-center overflow-hidden rounded-full bg-[var(--tint)] ring-4 ring-transparent ring-offset-4 transition duration-300 group-hover:-translate-y-2 group-hover:ring-[var(--accent)]">
                        {card.image && <img src={card.image} alt="" loading="lazy" className="h-full w-full object-cover mix-blend-multiply transition duration-500 group-hover:scale-110" />}
                      </span>
                      <span className="mt-6 block text-xl font-black">{card.title}</span>
                      <span className="mt-1 block text-[#566350]">{card.text}</span>
                      <span className="mt-3 inline-flex items-center gap-1 font-bold text-[var(--ink)]">{/^(Restaurant|Seller) App$/.test(card.appName) ? "Register Now" : "Get the App"} <ArrowRight className={ARROW} /></span>
                    </Go>
                    <div className="mt-4 w-44 space-y-2">
                      <StoreButton href={android} store="Google Play" />
                      <StoreButton href={ios} store="App Store" />
                    </div>
                  </motion.div>
                );
              })}
            </div>
          </section>
        )}

        </>)}

        {/* Download band */}
        {download.show && (
          <section id="lp-download" className="relative scroll-mt-20 overflow-hidden bg-gradient-to-br from-[var(--accent)] to-[var(--ink)] py-20 text-white">
            <div aria-hidden="true" className="absolute -right-24 -top-24 h-80 w-80 rounded-full border-[40px] border-white/10" />
            <div className="relative mx-auto grid max-w-6xl items-center gap-12 px-4 lg:grid-cols-5">
              <motion.div {...rise()} className="lg:col-span-3">
                <h2 className="text-3xl font-black tracking-tight text-white sm:text-5xl">{download.title} {download.highlight}</h2>
                <p className="mt-4 text-lg text-white/90">{download.subtitle}</p>
                <div className="mt-10 divide-y divide-white/25">
                  {download.apps.map((app, i) => (
                    <div key={i} className="flex flex-wrap items-center justify-between gap-3 py-4">
                      <p className="flex items-center gap-3 text-lg font-bold"><span className="rounded-full bg-white/20 p-2"><Smartphone className="h-5 w-5" /></span>{app.name}</p>
                      <div className="flex flex-wrap gap-3">
                        <StoreButton href={app.androidLink} store="Google Play" />
                        <StoreButton href={app.iosLink} store="App Store" />
                      </div>
                    </div>
                  ))}
                </div>
              </motion.div>
              {download.image && (
                <motion.div {...rise(0.2, 60)} className="lg:col-span-2">
                  <motion.img {...float(0, 16)} src={download.image} alt="" loading="lazy" className="mx-auto w-full max-w-sm drop-shadow-2xl" />
                </motion.div>
              )}
            </div>
          </section>
        )}

        {reviews.show && person && (
          <section id="lp-reviews" className="mx-auto max-w-3xl px-4 py-20 text-center">
            <Heading {...reviews} center />
            {reviews.image && <img src={reviews.image} alt="" loading="lazy" className="mx-auto mt-10 h-24 w-24 rounded-full object-cover ring-4 ring-[var(--tint)]" />}
            <motion.figure key={review} initial={{ opacity: 0, x: 40 }} animate={{ opacity: 1, x: 0 }} className="mt-8">
              <Star className="mx-auto h-6 w-6 fill-amber-400 text-amber-400" />
              <blockquote className="mt-4 text-2xl font-semibold leading-relaxed">“{person.text}”</blockquote>
              <figcaption className="mt-4 text-[#566350]">— {person.name}{person.city ? `, ${person.city}` : ""}</figcaption>
            </motion.figure>
            {people.length > 1 && (
              <div className="mt-6 flex justify-center gap-3">
                <button type="button" aria-label="Previous review" onClick={() => setReview((review + people.length - 1) % people.length)} className="rounded-full bg-[var(--tint)] p-3"><ArrowLeft className="h-5 w-5" /></button>
                <button type="button" aria-label="Next review" onClick={() => setReview((review + 1) % people.length)} className="rounded-full bg-[var(--tint)] p-3"><ArrowRight className="h-5 w-5" /></button>
              </div>
            )}
          </section>
        )}

        <footer id="lp-contact" className="scroll-mt-20">
          <Wave className="text-[var(--tint)]" />
          <div className="-mt-px bg-[var(--tint)]">
            <div className="mx-auto grid max-w-6xl gap-10 px-4 py-12 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                {logo}
                <p className="mt-4 font-bold">{brand.tagline}</p>
                <p className="text-sm text-[#566350]">{footer.about}</p>
                <div className="mt-4 flex gap-3">{socials.map(([Icon, url, text]) => <Go key={text} to={url} aria-label={text} className="rounded-full bg-white p-2 shadow-sm transition hover:-translate-y-1 hover:shadow-md"><Icon /></Go>)}</div>
              </div>
              {[
                ["Our Services", services.cards.map((card) => [card.title, `/services/${serviceSlug(card)}`])],
                ["Company", [["About Us", "/food/user/about"], ["Privacy Policy", "/food/user/privacy"], ["Terms & Conditions", "/food/user/terms"], ["Refund Policy", "/food/user/refund"]]],
              ].map(([title, links]) => (
                <div key={title}>
                  <p className="mb-4 font-black">{title}</p>
                  <ul className="space-y-2.5 text-sm text-[#566350]">{links.map(([text, to], i) => <li key={i}><Go to={to} className="hover:text-[var(--ink)]">{text}</Go></li>)}</ul>
                </div>
              ))}
              <div>
                <p className="mb-4 font-black">Contact Us</p>
                <ul className="space-y-2.5 text-sm text-[#566350]">
                  {contact.phone && <li><Go to={`tel:${contact.phone}`} className="flex gap-2"><Phone className="h-4 w-4 shrink-0" />{contact.phone}</Go></li>}
                  {contact.email && <li><Go to={`mailto:${contact.email}`} className="flex gap-2"><Mail className="h-4 w-4 shrink-0" />{contact.email}</Go></li>}
                  {contact.address && <li className="flex gap-2"><MapPin className="h-4 w-4 shrink-0" />{contact.address}</li>}
                  <li><Go to="/food/user/help" className="hover:text-[var(--ink)]">Help & Support</Go></li>
                </ul>
              </div>
            </div>
            <p className="border-t border-black/10 py-5 text-center text-xs text-[#566350]">{footer.copyright}</p>
          </div>
        </footer>
      </div>
    </MotionConfig>
  );
}
