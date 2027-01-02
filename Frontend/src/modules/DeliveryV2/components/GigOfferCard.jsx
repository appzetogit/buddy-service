import { useEffect, useState } from 'react';
import { deliveryAPI } from '@food/api';
import GigOfferDetails, { hoursText } from './GigOfferDetails';

const PAUSE = {
  offline: 'Timer stopped: you are offline',
  no_gps: 'Timer stopped: turn on GPS and keep the app open',
  outside_zone: 'Timer stopped: you are outside your zone',
  no_slot: 'Timer stopped: no booked slot right now',
};
const clock = (seconds) => [seconds / 3600, (seconds / 60) % 60, seconds % 60].map((n) => String(Math.floor(n)).padStart(2, '0')).join(':');

const headline = (today) => {
  if (today.status === 'paid') return `₹${today.amount} added to your wallet`;
  if (today.status === 'completed') return `Completed! ₹${today.amount} will come after admin approval`;
  if (today.status === 'failed') return today.failReason === 'rejects' ? 'Offer ended: too many orders rejected' : 'Hours not completed today';
  return today.isCounting ? 'Timer is running' : PAUSE[today.pauseReason] || 'Timer starts in a moment';
};

/** Full day offer: what the rider gets, and the live timer on the day. The server does the counting. */
export default function GigOfferCard() {
  const [data, setData] = useState(null);
  const [loadedAt, setLoadedAt] = useState(0);
  const [now, setNow] = useState(0);

  useEffect(() => {
    let alive = true;
    const load = () => deliveryAPI.getGigOffer()
      .then((res) => {
        if (!alive) return;
        setData(res?.data?.data || null);
        setLoadedAt(Date.now());
        setNow(Date.now());
      })
      .catch(() => {}); // the gigs page itself reports connection trouble
    load();
    const refresh = setInterval(load, 30000);
    const second = setInterval(() => setNow(Date.now()), 1000);
    return () => { alive = false; clearInterval(refresh); clearInterval(second); };
  }, []);

  const { offer, today, upcoming = [] } = data || {};
  if (!offer && !today) return null;
  const terms = today || offer;
  const ticking = today?.isCounting ? Math.min(59, (now - loadedAt) / 1000) : 0;
  const worked = today ? Math.min(today.requiredMinutes * 60, today.workedMinutes * 60 + ticking) : 0;
  const percent = today ? (worked / (today.requiredMinutes * 60)) * 100 : 0;
  const ready = upcoming.find((d) => d.qualifies);

  return (
    <div className="mb-4 rounded-2xl border border-green-600 bg-white p-4 shadow-sm">
      <div className="text-base font-extrabold text-slate-900">₹{terms.amount} extra for a full day</div>
      <p className="mt-1 text-xs text-slate-600">
        Book {hoursText(terms.requiredMinutes)} of slots in one day and stay online in your zone with GPS on.
        {terms.maxRejects != null && ` You can reject ${terms.maxRejects} order${terms.maxRejects === 1 ? '' : 's'} at most.`}
      </p>
      {today ? (
        <div className="mt-3">
          <div className="flex items-baseline justify-between">
            <span className="text-2xl font-extrabold tabular-nums text-slate-900">{clock(worked)}</span>
            <span className="text-sm font-semibold text-slate-600">of {hoursText(today.requiredMinutes)}</span>
          </div>
          <div className="mt-2 h-2 rounded-full bg-slate-200"><div className="h-2 rounded-full bg-green-600" style={{ width: `${percent}%` }} /></div>
          <div className={`mt-2 text-sm font-bold ${today.isCounting || ['completed', 'paid'].includes(today.status) ? 'text-green-700' : 'text-red-700'}`}>{headline(today)}</div>
          {today.status === 'running' && today.maxRejects != null && <div className="mt-1 text-xs text-slate-600">Orders rejected: {today.rejectedCount} of {today.maxRejects} allowed</div>}
        </div>
      ) : (
        <div className="mt-2 text-sm font-bold text-green-700">
          {ready
            ? `You are in for ${ready.date}. The timer starts with your first slot.`
            : upcoming.length
              ? `${upcoming[0].date}: ${hoursText(upcoming[0].bookedMinutes)} booked, ${hoursText(offer.requiredMinutes - upcoming[0].bookedMinutes)} more needed`
              : 'Book slots for tomorrow or later to join.'}
        </div>
      )}
      {offer && (
        <details className="mt-3 border-t border-slate-200 pt-3">
          <summary className="cursor-pointer text-sm font-bold text-slate-900">Offer details and rules</summary>
          <div className="mt-3"><GigOfferDetails offer={offer} popup={offer.popup} /></div>
        </details>
      )}
    </div>
  );
}
