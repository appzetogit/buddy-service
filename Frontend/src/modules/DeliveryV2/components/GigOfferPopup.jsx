import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { deliveryAPI } from '@food/api';
import GigOfferDetails from './GigOfferDetails';

const SEEN_KEY = 'gig_offer_popup_seen';

/** Shows the offer when the app opens: once a day, and again when the admin changes it. */
export default function GigOfferPopup() {
  const navigate = useNavigate();
  const [offer, setOffer] = useState(null);
  const [seenAs, setSeenAs] = useState('');

  useEffect(() => {
    let alive = true;
    deliveryAPI.getGigOffer()
      .then((res) => {
        const data = res?.data?.data;
        if (!alive || !data?.offer || data.today) return; // today's shift has begun: the card shows the timer
        const seen = `${data.offer.popup.key}:${new Date().toDateString()}`;
        if (localStorage.getItem(SEEN_KEY) === seen) return;
        setSeenAs(seen);
        setOffer(data.offer);
      })
      .catch(() => {}); // no popup without a connection; it comes at the next start
    return () => { alive = false; };
  }, []);

  if (!offer) return null;
  const close = () => {
    localStorage.setItem(SEEN_KEY, seenAs);
    setOffer(null);
  };
  return (
    <div role="dialog" aria-modal="true" aria-label={offer.popup.title} className="fixed inset-0 z-[1000] flex items-end justify-center bg-black/60 p-4 sm:items-center">
      <div className="flex max-h-[85vh] w-full max-w-sm flex-col rounded-2xl bg-white p-5">
        <div className="min-h-0 overflow-y-auto"><GigOfferDetails offer={offer} popup={offer.popup} /></div>
        <div className="mt-4 flex gap-3">
          <button type="button" onClick={close} className="flex-1 rounded-lg border border-slate-300 py-3 text-sm font-bold text-slate-700">Close</button>
          <button type="button" onClick={() => { close(); navigate('/food/delivery/gigs'); }} className="flex-1 rounded-lg bg-green-700 py-3 text-sm font-bold text-white">Book slots</button>
        </div>
      </div>
    </div>
  );
}
