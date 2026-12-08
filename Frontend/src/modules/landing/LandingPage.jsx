import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowLeft, ArrowRight, Car, CheckCircle2, Download, Facebook, Grid2x2, Instagram, Mail, MapPin, Menu, Phone,
  ShoppingBag, Smartphone, Star, Twitter, UserPlus, Utensils, X, Youtube,
} from "lucide-react";
import apiClient from "@/services/api";
import { DEFAULT_LANDING, mergeLanding } from "./landingContent";

const SERVICE_ICONS = [Utensils, ShoppingBag, Car];
const STEP_ICONS = [Smartphone, UserPlus, Grid2x2, CheckCircle2];
const NAV = [["Home", "home"], ["Services", "services"], ["How It Works", "how"], ["Partner With Us", "partner"], ["Contact", "contact"]];
const CARD = "rounded-2xl border border-white/10 bg-gradient-to-br from-white/[0.07] to-white/[0.02] transition duration-300 hover:-translate-y-1 hover:border-[var(--accent)] hover:shadow-[0_12px_40px_-12px_var(--accent)]";
const BTN = "inline-flex items-center gap-2 rounded-full bg-[var(--accent)] px-5 py-2.5 text-sm font-bold text-black transition hover:brightness-110";

// Scroll instead of changing the URL hash, which the app router would treat as navigation.
const scrollTo = (id) => document.getElementById(`lp-${id}`)?.scrollIntoView({ behavior: "smooth" });

// Inside the app a normal Link; web and tel/mail links are plain anchors.
const Go = ({ to, children, ...props }) =>
  to?.startsWith("/") ? <Link to={to} {...props}>{children}</Link>
    : <a href={to || undefined} {...(/^https?:/i.test(to || "") ? { target: "_blank", rel: "noreferrer" } : {})} {...props}>{children}</a>;

const StoreButton = ({ href, store }) => (
  <Go to={href} className={`flex items-center gap-3 rounded-xl border border-white/20 bg-black/60 px-4 py-2.5 transition ${href ? "hover:border-[var(--accent)]" : "cursor-default opacity-60"}`}>
    <Download className="h-5 w-5 shrink-0 text-[var(--accent)]" />
    <span className="text-left leading-tight">
      <span className="block text-[10px] uppercase text-white/60">{href ? "Get it on" : "Coming soon"}</span>
      <span className="block text-sm font-bold">{store}</span>
    </span>
  </Go>
);

const Heading = ({ eyebrow, title, highlight, subtitle }) => (
  <div>
    {eyebrow && <p className="mb-1 font-bold text-[var(--accent)]">{eyebrow}</p>}
    <h2 className="text-2xl font-extrabold sm:text-3xl">{title} <span className="text-[var(--accent)]">{highlight}</span></h2>
    {subtitle && <p className="mt-2 text-sm text-white/70">{subtitle}</p>}
  </div>
);

const Section = ({ id, children }) => (
  <section id={`lp-${id}`} className="relative scroll-mt-24 border-t border-white/5 py-12">
    <div className="pointer-events-none absolute -left-24 top-1/3 h-56 w-56 rounded-full bg-[var(--accent)] opacity-10 blur-[90px]" />
    <div className="relative mx-auto max-w-6xl px-4">{children}</div>
  </section>
);

export default function LandingPage() {
  const [data, setData] = useState(null);
  const [menu, setMenu] = useState(false);
  const [review, setReview] = useState(0);

  useEffect(() => {
    apiClient.get("/common/landing-page")
      .then((res) => setData(mergeLanding(res?.data?.data?.content)))
      .catch(() => setData(DEFAULT_LANDING));
  }, []);

  useEffect(() => {
    if (data) document.title = `${data.brand.name} ${data.brand.highlight} | ${data.brand.tagline}`;
  }, [data]);

  if (!data) return <div className="min-h-screen bg-[#050b07]" />;
  const { brand, hero, services, steps, download, partner, reviews, contact, footer } = data;
  const people = reviews.items || [];
  const person = people[review % (people.length || 1)];
  const socials = [[Facebook, contact.facebook, "Facebook"], [Instagram, contact.instagram, "Instagram"], [Youtube, contact.youtube, "YouTube"], [Twitter, contact.twitter, "X"]].filter(([, url]) => url);
  const shownNav = NAV.filter(([, id]) => ({ services: services.show, how: steps.show, partner: partner.show }[id] ?? true));

  const logo = (
    <button type="button" onClick={() => scrollTo("home")} className="flex items-center gap-2 text-left">
      {brand.logoImage && <img src={brand.logoImage} alt="" className="h-11 w-11 rounded-xl bg-white object-contain p-0.5" />}
      <span className="text-lg font-extrabold leading-5">{brand.name}<br /><span className="text-[var(--accent)]">{brand.highlight}</span></span>
    </button>
  );

  return (
    <div id="lp-home" style={{ "--accent": brand.accentColor || "#12d65a" }} className="min-h-screen overflow-x-clip bg-[#050b07] font-sans text-white">
      <header className="sticky top-0 z-40 px-3 pt-3">
        <nav className="mx-auto flex max-w-6xl items-center justify-between rounded-2xl border border-white/10 bg-[#07120b]/90 px-4 py-2.5 backdrop-blur">
          {logo}
          <div className="hidden items-center gap-6 text-sm font-semibold lg:flex">
            {shownNav.map(([text, id]) => <button type="button" key={id} onClick={() => scrollTo(id)} className="text-white/80 hover:text-[var(--accent)]">{text}</button>)}
          </div>
          <div className="flex items-center gap-2">
            {download.show && <button type="button" onClick={() => scrollTo("download")} className={`${BTN} !hidden sm:!inline-flex`}><Download className="h-4 w-4" /> Download App</button>}
            <button type="button" aria-label="Menu" aria-expanded={menu} onClick={() => setMenu(!menu)} className="p-2 lg:hidden">{menu ? <X /> : <Menu />}</button>
          </div>
        </nav>
        {menu && (
          <div className="mx-auto mt-2 flex max-w-6xl flex-col rounded-2xl border border-white/10 bg-[#07120b] p-3 lg:hidden">
            {[...shownNav, ...(download.show ? [["Download App", "download"]] : [])].map(([text, id]) => (
              <button type="button" key={id} onClick={() => { setMenu(false); scrollTo(id); }} className="rounded-lg px-3 py-2.5 text-left font-semibold hover:bg-white/5">{text}</button>
            ))}
          </div>
        )}
      </header>

      <div className="relative mx-auto grid max-w-6xl items-center gap-8 px-4 py-10 lg:grid-cols-2 lg:py-14">
        <div className="pointer-events-none absolute -right-20 top-0 h-96 w-96 rounded-full bg-[var(--accent)] opacity-15 blur-[120px]" />
        <div className="relative">
          {hero.badge && <p className="mb-5 inline-block rounded-full border border-[var(--accent)] px-4 py-1.5 text-xs font-bold">⚡ {hero.badge}</p>}
          <h1 className="text-5xl font-black italic leading-[1.05] tracking-tight text-white sm:text-6xl">
            {hero.title}<br />{hero.titleLine2} <span className="text-[var(--accent)]">{hero.highlight}</span>
          </h1>
          <p className="mt-5 max-w-md text-white/75">{hero.subtitle}</p>
          <div className="mt-6 flex flex-wrap gap-3">
            <StoreButton href={hero.androidLink} store="Google Play" />
            <StoreButton href={hero.iosLink} store="App Store" />
          </div>
          <Go to="/food/user" className={`${BTN} mt-5`}>Order on the web <ArrowRight className="h-4 w-4" /></Go>
          {hero.trustText && <p className="mt-4 text-sm font-semibold text-white/80">{hero.trustText}</p>}
        </div>
        {hero.image && <img src={hero.image} alt="Food delivery, marketplace and taxi in one app" className="relative w-full rounded-3xl" />}
      </div>

      {services.show && (
        <Section id="services">
          <div className="grid gap-6 lg:grid-cols-4">
            <Heading {...services} />
            <div className="grid gap-4 sm:grid-cols-3 lg:col-span-3">
              {services.cards.map((card, i) => {
                const Icon = SERVICE_ICONS[i % SERVICE_ICONS.length];
                return (
                  <Go key={i} to={card.link} className={`${CARD} relative min-h-[200px] overflow-hidden p-4`}>
                    {card.image && <img src={card.image} alt="" loading="lazy" className="absolute bottom-0 right-0 h-full w-1/2 object-cover [mask-image:linear-gradient(to_right,transparent,black_60%)]" />}
                    <span className="relative flex h-full max-w-[72%] flex-col items-start">
                      <span className="mb-3 rounded-full bg-[var(--accent)] p-2.5 text-black"><Icon className="h-5 w-5" /></span>
                      <span className="text-lg font-bold">{card.title}</span>
                      <span className="mt-1 text-xs text-white/70">{card.text}</span>
                      <span className="mt-auto pt-3 text-xs font-bold text-[var(--accent)]">{card.button} →</span>
                    </span>
                  </Go>
                );
              })}
            </div>
          </div>
        </Section>
      )}

      {steps.show && (
        <Section id="how">
          <div className="grid items-center gap-8 lg:grid-cols-4">
            <Heading {...steps} />
            <ol className={`grid grid-cols-2 gap-5 sm:grid-cols-4 ${steps.image ? "lg:col-span-2" : "lg:col-span-3"}`}>
              {steps.items.map((step, i) => {
                const Icon = STEP_ICONS[i % STEP_ICONS.length];
                return (
                  <li key={i} className="text-center">
                    <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-full border-2 border-[var(--accent)] shadow-[0_0_30px_-8px_var(--accent)]"><Icon className="h-7 w-7 text-[var(--accent)]" /></span>
                    <span className="mt-3 block text-sm font-bold">{i + 1}. {step.title}</span>
                  </li>
                );
              })}
            </ol>
            {steps.image && <img src={steps.image} alt="" loading="lazy" className="mx-auto w-48 [mask-image:radial-gradient(circle,black_60%,transparent_80%)]" />}
          </div>
        </Section>
      )}

      {download.show && (
        <Section id="download">
          <div className="grid items-center gap-6 lg:grid-cols-5">
            <div className="flex items-center gap-4 lg:col-span-2">
              {download.image && <img src={download.image} alt="" loading="lazy" className="w-28 shrink-0 [mask-image:radial-gradient(circle,black_60%,transparent_80%)]" />}
              <Heading {...download} />
            </div>
            <div className="grid gap-4 sm:grid-cols-3 lg:col-span-3">
              {download.apps.map((app, i) => (
                <div key={i} className={`${CARD} space-y-2 p-4`}>
                  <p className="flex items-center gap-2 font-bold"><Smartphone className="h-5 w-5 text-[var(--accent)]" /> {app.name}</p>
                  <StoreButton href={app.androidLink} store="Google Play" />
                  <StoreButton href={app.iosLink} store="App Store" />
                </div>
              ))}
            </div>
          </div>
        </Section>
      )}

      {partner.show && (
        <Section id="partner">
          <div className="grid gap-6 lg:grid-cols-4">
            <div>
              <Heading {...partner} />
              <p className="mt-2 text-sm text-white/70">{partner.text}</p>
            </div>
            <div className="grid gap-4 sm:grid-cols-3 lg:col-span-3">
              {partner.cards.map((card, i) => (
                <Go key={i} to={card.link} className={`${CARD} overflow-hidden text-center`}>
                  {card.image && <img src={card.image} alt="" loading="lazy" className="h-40 w-full object-cover object-top" />}
                  <span className="block p-3">
                    <span className="block font-bold">{card.title}</span>
                    <span className="block text-xs text-white/60">{card.text}</span>
                    <span className="mt-2 inline-block text-xs font-bold text-[var(--accent)]">Register Now →</span>
                  </span>
                </Go>
              ))}
            </div>
          </div>
        </Section>
      )}

      {reviews.show && person && (
        <Section id="reviews">
          <div className="grid items-center gap-6 lg:grid-cols-4">
            <Heading {...reviews} />
            <figure className={`${CARD} p-6 lg:col-span-2`}>
              <Star className="h-5 w-5 fill-yellow-400 text-yellow-400" />
              <blockquote className="mt-3 text-white/90">“{person.text}”</blockquote>
              <figcaption className="mt-3 flex items-center justify-between text-sm text-white/60">
                — {person.name}{person.city ? `, ${person.city}` : ""}
                {people.length > 1 && (
                  <span className="flex gap-2">
                    <button type="button" aria-label="Previous review" onClick={() => setReview((review + people.length - 1) % people.length)} className="rounded-full border border-[var(--accent)] p-2"><ArrowLeft className="h-4 w-4" /></button>
                    <button type="button" aria-label="Next review" onClick={() => setReview(review + 1)} className="rounded-full border border-[var(--accent)] p-2"><ArrowRight className="h-4 w-4" /></button>
                  </span>
                )}
              </figcaption>
            </figure>
            {reviews.image && <img src={reviews.image} alt="" loading="lazy" className="mx-auto w-44 rounded-3xl" />}
          </div>
        </Section>
      )}

      <footer id="lp-contact" className="scroll-mt-24 border-t border-white/10 bg-black/40">
        <div className="mx-auto grid max-w-6xl gap-8 px-4 py-10 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            {logo}
            <p className="mt-3 font-semibold">{brand.tagline}</p>
            <p className="text-sm text-white/60">{footer.about}</p>
            <div className="mt-3 flex gap-3">{socials.map(([Icon, url, text]) => <Go key={text} to={url} aria-label={text} className="hover:text-[var(--accent)]"><Icon className="h-5 w-5" /></Go>)}</div>
          </div>
          {[
            ["Our Services", services.cards.map((c) => [c.title, c.link])],
            ["Company", [["About Us", "/food/user/about"], ["Privacy Policy", "/food/user/privacy"], ["Terms & Conditions", "/food/user/terms"], ["Refund Policy", "/food/user/refund"]]],
          ].map(([title, links]) => (
            <div key={title}>
              <p className="mb-3 font-bold">{title}</p>
              <ul className="space-y-2 text-sm text-white/70">{links.map(([text, to], i) => <li key={i}><Go to={to} className="hover:text-[var(--accent)]">{text}</Go></li>)}</ul>
            </div>
          ))}
          <div>
            <p className="mb-3 font-bold">Contact Us</p>
            <ul className="space-y-2 text-sm text-white/70">
              {contact.phone && <li><Go to={`tel:${contact.phone}`} className="flex gap-2"><Phone className="h-4 w-4 shrink-0" />{contact.phone}</Go></li>}
              {contact.email && <li><Go to={`mailto:${contact.email}`} className="flex gap-2"><Mail className="h-4 w-4 shrink-0" />{contact.email}</Go></li>}
              {contact.address && <li className="flex gap-2"><MapPin className="h-4 w-4 shrink-0" />{contact.address}</li>}
              <li><Go to="/food/user/help" className="hover:text-[var(--accent)]">Help & Support</Go></li>
            </ul>
          </div>
        </div>
        <p className="border-t border-white/10 py-4 text-center text-xs text-white/50">{footer.copyright}</p>
      </footer>
    </div>
  );
}
