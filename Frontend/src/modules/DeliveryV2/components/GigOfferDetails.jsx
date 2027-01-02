export const hoursText = (minutes) => `${+(minutes / 60).toFixed(1)} hours`;

/** The offer as the rider reads it: amount and hours from the settings, text and rules as the admin wrote them. */
export default function GigOfferDetails({ offer, popup }) {
  return (
    <div>
      <div className="text-lg font-extrabold text-slate-900">{popup.title}</div>
      <div className="mt-3 rounded-lg bg-green-700 p-4 text-white">
        <div className="text-[28px] font-extrabold leading-tight text-white">₹{offer.amount} extra</div>
        <div className="mt-1 text-sm font-semibold">for {hoursText(offer.requiredMinutes)} in one day</div>
      </div>
      {popup.message && <p className="mt-3 whitespace-pre-line text-sm text-slate-700">{popup.message}</p>}
      {(popup.rules.length > 0 || offer.maxRejects != null) && (
        <>
          <div className="mt-3 text-sm font-bold text-slate-900">Rules</div>
          <ol className="mt-1 list-decimal space-y-1 pl-5 text-sm text-slate-700">
            {popup.rules.map((rule, i) => <li key={i}>{rule}</li>)}
            {offer.maxRejects != null && <li>Rejects allowed in a day: {offer.maxRejects}</li>}
          </ol>
        </>
      )}
    </div>
  );
}
