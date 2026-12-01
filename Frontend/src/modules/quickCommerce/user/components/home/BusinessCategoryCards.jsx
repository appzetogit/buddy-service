import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { customerApi } from "../../services/customerApi";
import { getQuickShopPath } from "../../utils/routes";

/**
 * "Shop by category" cards on the Marketplace home: the cards the admin made in Fast Fav & More.
 * Opening one lists the shops (in the customer's area) whose sellers picked that business category.
 * Cards nobody has picked yet are hidden. Renders nothing while loading or when there is nothing to show.
 */
export default function BusinessCategoryCards({ currentLocation, className = "" }) {
  const navigate = useNavigate();
  const [cards, setCards] = useState([]);
  const lat = currentLocation?.latitude;
  const lng = currentLocation?.longitude;

  useEffect(() => {
    let alive = true;
    customerApi
      .getBusinessCategories({
        ...(Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : {}),
        hideEmpty: true,
      })
      .then((res) => {
        const list = res?.data?.results || res?.data?.result || [];
        if (alive) setCards(Array.isArray(list) ? list.filter((card) => Number(card.shopCount) > 0) : []);
      })
      .catch(() => {
        if (alive) setCards([]);
      });
    return () => {
      alive = false;
    };
  }, [lat, lng]);

  if (!cards.length) return null;

  return (
    <section className={`px-3 pt-3 md:px-8 lg:px-[50px] ${className}`}>
      <h2 className="mb-2.5 text-[15px] font-black tracking-tight text-slate-900 dark:text-foreground">Shop by category</h2>
      <div className="no-scrollbar -mx-3 flex gap-3 overflow-x-auto px-3 pb-1 md:mx-0 md:px-0">
        {cards.map((card) => (
          <button
            key={card.id}
            type="button"
            onClick={() => navigate(`${getQuickShopPath()}?category=${card.id}`)}
            className="group flex w-[104px] shrink-0 flex-col items-center gap-1.5 rounded-2xl border border-slate-200/80 bg-white p-2.5 text-center shadow-sm transition-shadow hover:shadow-md md:w-[128px]"
          >
            <span className="flex h-[72px] w-[72px] items-center justify-center overflow-hidden rounded-xl bg-slate-100 md:h-[88px] md:w-[88px]">
              {card.imageUrl ? (
                <img src={card.imageUrl} alt={card.label} loading="lazy" className="h-full w-full object-cover" />
              ) : null}
            </span>
            <span className="line-clamp-2 text-[12px] font-bold leading-tight text-slate-800">{card.label}</span>
            <span className="text-[10px] font-semibold text-slate-400">
              {card.shopCount} shop{card.shopCount === 1 ? "" : "s"}
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}
