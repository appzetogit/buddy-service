import { motion } from "framer-motion";
import { ArrowRight, Check } from "lucide-react";
import { ARROW, BTN, Go, Heading, float, rise } from "./LandingPage";
import { serviceSlug } from "./landingContent";

/** Body of a service's own page (/services/:slug); header, apps and footer come from LandingPage. */
export default function ServiceDetail({ service, others }) {
  const photo = /photo|\/uploads\//.test(service.image || "");
  return (
    <>
      <div className="bg-gradient-to-br from-[var(--tint)] via-white to-[var(--tint)]">
        <div className="mx-auto grid max-w-6xl items-center gap-12 px-4 py-16 md:grid-cols-2">
          <motion.div key={service.title} initial={{ opacity: 0, y: 28 }} animate={{ opacity: 1, y: 0 }}>
            <Go to="/" className="text-sm font-bold text-[var(--ink)]">← Home</Go>
            <h1 className="mt-4 text-5xl font-black tracking-tight text-[#17240f] sm:text-6xl">{service.title}</h1>
            <p className="mt-5 max-w-lg text-lg text-[#566350]">{service.text}</p>
            <Go to={service.link} className={`${BTN} mt-8 !px-8 !py-4 !text-base`}>{service.button} <ArrowRight className={ARROW} /></Go>
          </motion.div>
          {service.image && (
            <div className="relative mx-auto flex aspect-square w-full max-w-md items-center justify-center">
              <div className="absolute inset-0 rounded-[58%_42%_47%_53%/45%_55%_45%_55%] bg-[var(--tint)]" />
              <motion.img {...float()} src={service.image} alt="" className={`relative ${photo ? "h-[84%] w-[84%] rounded-full object-cover shadow-2xl" : "w-[84%] object-contain drop-shadow-2xl"}`} />
            </div>
          )}
        </div>
      </div>

      {service.about && (
        <motion.p {...rise()} className="mx-auto max-w-3xl whitespace-pre-line px-4 pt-20 text-center text-xl leading-relaxed text-[#3d4a37]">{service.about}</motion.p>
      )}

      {service.features?.length > 0 && (
        <section className="mx-auto max-w-5xl px-4 py-20">
          <Heading title="Why use" highlight={service.title} center />
          <ul className="mt-12 grid gap-x-14 gap-y-10 sm:grid-cols-2">
            {service.features.map((feature, i) => (
              <motion.li key={i} {...rise(i * 0.1)} className="flex gap-4">
                <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[var(--ink)] text-white"><Check className="h-6 w-6" /></span>
                <span>
                  <span className="block text-xl font-black">{feature.title}</span>
                  <span className="mt-1 block text-[#566350]">{feature.text}</span>
                </span>
              </motion.li>
            ))}
          </ul>
        </section>
      )}

      {service.howToUse?.length > 0 && (
        <section className="bg-[var(--tint)] py-20">
          <div className="mx-auto max-w-6xl px-4">
            <Heading title="How it" highlight="works" center />
            <ol className="mt-12 grid gap-10 sm:grid-cols-2 lg:grid-cols-4">
              {service.howToUse.map((step, i) => (
                <motion.li key={i} {...rise(i * 0.15)} className="text-center">
                  <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-white text-2xl font-black text-[var(--ink)] shadow-xl">{i + 1}</span>
                  <span className="mt-4 block text-lg font-bold">{step.title}</span>
                </motion.li>
              ))}
            </ol>
          </div>
        </section>
      )}

      {others.length > 0 && (
        <section className="mx-auto max-w-6xl px-4 py-16 text-center">
          <p className="text-sm font-bold uppercase tracking-widest text-[#566350]">Also try</p>
          <div className="mt-5 flex flex-wrap justify-center gap-4">
            {others.map((card, i) => (
              <Go key={i} to={`/services/${serviceSlug(card)}`} className={BTN}>{card.title} <ArrowRight className={ARROW} /></Go>
            ))}
          </div>
        </section>
      )}
    </>
  );
}
