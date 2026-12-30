import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Camera,
  CheckCircle2,
  ChevronDown,
  Copy,
  CreditCard,
  ExternalLink,
  Image as ImageIcon,
  Loader2,
  MapPin,
  Navigation,
  Phone,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Wallet,
} from 'lucide-react';
import { toast } from 'sonner';
import { ActionSlider } from '@/modules/DeliveryV2/components/ui/ActionSlider';
import { formatKm } from '@/modules/DeliveryV2/utils/geo';
import { uploadAPI } from '@food/api';
import { openCamera } from '@food/utils/imageUploadUtils';
import { taxiDeliveryAPI } from '@taxi/delivery/taxiDeliveryApi';

/**
 * The trip sheet for a taxi ride, in the same bottom-sheet the rider app uses for every job.
 *
 *   PICKING_UP      go to the passenger          -> slide "Reached pickup"
 *   REACHED_PICKUP  passenger gives the ride code -> "Start ride" (parcel: photo of the parcel first)
 *   PICKED_UP       drive to the destination      -> slide "Reached destination"
 *   REACHED_DROP    take the fare                 -> "Complete ride" (parcel: photo at handover)
 *
 * The stage and every action come from the parent (it owns the trip state machine, the map and the
 * proximity check); this only draws the stage and gathers what the stage needs - the ride code,
 * the parcel photo, how the fare was taken.
 */

const money = (value) => `₹${Number(value || 0).toFixed(2)}`;

const Shell = ({ onMinimize, children }) => (
  <div className="fixed inset-0 z-[2000] p-0 sm:p-4 flex items-end justify-center">
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="absolute inset-0 bg-black/40 -z-10" />
    <motion.div
      initial={{ y: '100%' }}
      animate={{ y: 0 }}
      className="w-full max-w-md sm:max-w-lg bg-white rounded-t-3xl sm:rounded-t-[2.5rem] shadow-[0_-20px_60px_rgba(0,0,0,0.3)] p-4 sm:p-6 pb-[120px] sm:pb-[140px] max-h-[84vh] overflow-y-auto"
    >
      <div className="w-full flex justify-center pb-2 sm:pb-4 pt-1">
        <button onClick={onMinimize} className="p-1 hover:bg-gray-100 active:scale-95 transition-all rounded-full flex flex-col items-center">
          <ChevronDown className="w-6 h-6 text-gray-400 stroke-3" />
        </button>
      </div>
      {children}
    </motion.div>
  </div>
);

const PassengerHeader = ({ order, subtitle, destinationAddress }) => {
  const name = order.customerName || order.user?.name || 'Passenger';
  const phone = order.customerPhone || order.user?.phone || '';
  const isParcel = order.taxi?.serviceType === 'parcel';
  return (
    <div className="flex items-start justify-between mb-5 pb-4 border-b border-gray-50 gap-2">
      <div className="flex gap-3 min-w-0 flex-1">
        <div className="w-14 h-14 shrink-0 bg-[#F0FDF4] rounded-2xl flex items-center justify-center shadow-lg shadow-black/5 overflow-hidden border border-green-100 text-[#16A34A] font-black text-xl">
          {order.user?.profileImage ? (
            <img src={order.user.profileImage} alt={name} className="w-full h-full object-cover" />
          ) : (
            String(name).slice(0, 1).toUpperCase()
          )}
        </div>
        <div className="min-w-0">
          <p className="text-[10px] font-black uppercase tracking-widest text-[#16A34A]">
            {isParcel ? 'Parcel delivery' : 'Taxi ride'}
          </p>
          <h3 className="text-gray-950 text-lg sm:text-xl font-bold break-words">{name}</h3>
          <p className="text-gray-500 text-[10px] font-bold uppercase tracking-widest mt-1">{subtitle}</p>
        </div>
      </div>
      <div className="flex gap-2 shrink-0">
        {phone && (
          <button
            onClick={() => { window.location.href = `tel:${phone}`; }}
            className="w-10 h-10 rounded-full bg-green-50 flex items-center justify-center text-green-600 border border-green-100"
            aria-label="Call passenger"
          >
            <Phone className="w-5 h-5" />
          </button>
        )}
        {destinationAddress && (
          <button
            onClick={() =>
              window.open(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(destinationAddress)}`, '_blank')
            }
            className="w-10 h-10 rounded-full bg-gray-900 flex items-center justify-center text-white shadow-lg"
            aria-label="Navigate"
          >
            <Navigation className="w-5 h-5" />
          </button>
        )}
      </div>
    </div>
  );
};

const AddressRow = ({ label, address, accent = 'bg-[#16A34A]' }) => (
  <div className="flex gap-3 mb-3 min-w-0">
    <div className={`w-3 h-3 rounded-full ${accent} mt-1.5 shrink-0`} />
    <div className="min-w-0">
      <p className="text-[10px] font-black uppercase tracking-widest text-gray-400">{label}</p>
      <p className="text-sm font-bold text-gray-900 break-words [overflow-wrap:anywhere]">{address || 'Address not available'}</p>
    </div>
  </div>
);

/** Photo of the parcel (pickup / handover). Uploads, then records it on the ride. */
const ParcelPhoto = ({ order, stage, done, stopIndex, onSaved }) => {
  const inputRef = useRef(null);
  const [busy, setBusy] = useState(false);

  const handleFile = async (file) => {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      toast.error('Image size should be less than 5MB');
      return;
    }
    setBusy(true);
    try {
      const up = await uploadAPI.uploadMedia(file, { folder: 'appzeto/delivery/parcels' });
      const url = up?.data?.data?.url || up?.data?.data?.secure_url;
      if (!url) throw new Error('Upload failed');
      const saved = await taxiDeliveryAPI.uploadParcelProof(order._id, stage, url, stopIndex);
      onSaved?.(saved?.data?.data?.order);
      toast.success('Parcel photo saved');
    } catch (error) {
      toast.error(error?.response?.data?.message || 'Could not save the parcel photo');
    } finally {
      setBusy(false);
    }
  };

  if (done) {
    return (
      <div className="flex items-center gap-2 py-3 px-4 rounded-2xl bg-green-50 text-green-700 text-xs font-bold border border-green-100">
        <CheckCircle2 className="w-4 h-4" /> Parcel photo saved
      </div>
    );
  }
  if (busy) {
    return (
      <div className="w-full flex items-center justify-center gap-2 py-3 rounded-2xl bg-gray-50 text-gray-400 font-bold text-xs uppercase tracking-widest">
        <Loader2 className="w-4 h-4 animate-spin" /> Uploading...
      </div>
    );
  }
  return (
    <div className="flex items-center gap-3 w-full">
      <button
        onClick={() => openCamera({ onSelectFile: handleFile, fileNamePrefix: `parcel-${stage}-${order._id}` })}
        className="flex-1 flex items-center justify-center gap-2 py-3 rounded-2xl bg-gray-900 text-white font-bold text-xs uppercase tracking-widest shadow-lg active:scale-95 transition-all"
      >
        <Camera className="w-5 h-5" /> Camera
      </button>
      <button
        onClick={() => inputRef.current?.click()}
        className="flex-1 flex items-center justify-center gap-2 py-3 rounded-2xl bg-green-50 text-green-700 border border-green-100 font-bold text-xs uppercase tracking-widest active:scale-95 transition-all"
      >
        <ImageIcon className="w-5 h-5" /> Gallery
      </button>
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          handleFile(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
    </div>
  );
};

/** The four digits the passenger reads out at pickup. */
const RideCodeInput = ({ digits, onChange }) => {
  const refs = [useRef(), useRef(), useRef(), useRef()];
  useEffect(() => {
    const t = setTimeout(() => refs[0].current?.focus(), 300);
    return () => clearTimeout(t);
  }, []);

  const set = (index, raw) => {
    const digit = String(raw || '').slice(-1);
    if (digit && !/^\d$/.test(digit)) return;
    const next = [...digits];
    next[index] = digit;
    onChange(next);
    if (digit && index < 3) refs[index + 1].current?.focus();
  };

  return (
    <div className="flex justify-center gap-3">
      {[0, 1, 2, 3].map((i) => (
        <input
          key={i}
          ref={refs[i]}
          inputMode="numeric"
          maxLength={1}
          value={digits[i] || ''}
          onChange={(e) => set(i, e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Backspace' && !digits[i] && i > 0) refs[i - 1].current?.focus();
          }}
          className="w-14 h-16 text-center text-2xl font-black rounded-2xl border-2 border-gray-200 focus:border-[#16A34A] focus:outline-none bg-gray-50"
        />
      ))}
    </div>
  );
};

/**
 * Dual-option COD collection panel for Driver:
 *   Option 1: Cash or Personal UPI (`cash` / `upi`)
 *   Option 2: Company Razorpay Payment Link / QR (`online_link`) for Sender or Receiver
 */
const CodCollectionPanel = ({
  orderId,
  amountDue,
  isParcel,
  defaultPayerRole = 'sender',
  initialLink = null,
  collectedVia,
  onSelectCollectedVia,
  onPaidOnline,
  onMarkCashOrUpi,
  showMarkCollectedNow = false,
}) => {
  const [mode, setMode] = useState(collectedVia || 'cash');
  const [payerRole, setPayerRole] = useState(defaultPayerRole);
  const [paymentLink, setPaymentLink] = useState(initialLink);
  const [creatingLink, setCreatingLink] = useState(false);
  const [checkingLink, setCheckingLink] = useState(false);
  const [markingCash, setMarkingCash] = useState(false);

  useEffect(() => {
    if (initialLink?.shortUrl) setPaymentLink(initialLink);
  }, [initialLink?.shortUrl, initialLink?.status]);

  useEffect(() => {
    if (mode !== 'online_link' || !paymentLink?.shortUrl || paymentLink?.status === 'paid') {
      return undefined;
    }
    const timer = setInterval(async () => {
      try {
        const res = await taxiDeliveryAPI.getPaymentLinkStatus(orderId);
        const data = res?.data?.data || {};
        if (data.paid) {
          setPaymentLink((prev) => ({ ...(prev || {}), status: 'paid' }));
          toast.success('Online payment received!');
          onPaidOnline?.(data.order);
        }
      } catch {
        // silent poll
      }
    }, 4500);
    return () => clearInterval(timer);
  }, [mode, orderId, paymentLink?.shortUrl, paymentLink?.status, onPaidOnline]);

  const handleGenerateLink = async () => {
    setCreatingLink(true);
    try {
      const res = await taxiDeliveryAPI.createPaymentLink(orderId, isParcel ? payerRole : undefined);
      const data = res?.data?.data || {};
      if (data.paid) {
        toast.success('Payment already received online!');
        onPaidOnline?.(data.order);
        return;
      }
      setPaymentLink({
        id: data.paymentLinkId,
        shortUrl: data.shortUrl,
        status: data.status || 'issued',
        amount: data.amount || amountDue,
      });
      toast.success('Razorpay QR & link ready');
    } catch (error) {
      toast.error(error?.response?.data?.message || 'Could not generate payment link');
    } finally {
      setCreatingLink(false);
    }
  };

  const handleCheckStatus = async () => {
    setCheckingLink(true);
    try {
      const res = await taxiDeliveryAPI.getPaymentLinkStatus(orderId);
      const data = res?.data?.data || {};
      if (data.paid) {
        setPaymentLink((prev) => ({ ...(prev || {}), status: 'paid' }));
        toast.success('Online payment verified!');
        onPaidOnline?.(data.order);
      } else {
        toast.info('Payment still pending from customer');
      }
    } catch (error) {
      toast.error(error?.response?.data?.message || 'Could not verify payment status');
    } finally {
      setCheckingLink(false);
    }
  };

  const handleMarkCollected = async (tender) => {
    setMarkingCash(true);
    try {
      const res = await taxiDeliveryAPI.collectCashOrUpi(orderId, tender);
      const updated = res?.data?.data?.order;
      toast.success(tender === 'upi' ? 'Personal UPI marked collected' : 'Cash marked collected');
      onMarkCashOrUpi?.(updated, tender);
    } catch (error) {
      toast.error(error?.response?.data?.message || 'Could not mark payment collected');
    } finally {
      setMarkingCash(false);
    }
  };

  const selectMode = (next) => {
    setMode(next);
    if (next === 'cash' || next === 'upi') {
      onSelectCollectedVia?.(next);
    }
  };

  const copyLink = async () => {
    if (!paymentLink?.shortUrl) return;
    try {
      await navigator.clipboard.writeText(paymentLink.shortUrl);
      toast.success('Payment link copied');
    } catch {
      toast.info(paymentLink.shortUrl);
    }
  };

  return (
    <div className="mb-5 rounded-2xl border border-gray-200 bg-white p-3.5 space-y-3">
      <p className="text-[10px] font-black uppercase tracking-widest text-gray-400">
        Collect {money(amountDue)} via
      </p>
      <div className="grid grid-cols-3 gap-2">
        {[
          { id: 'cash', label: 'Cash', Icon: Wallet },
          { id: 'upi', label: 'My UPI', Icon: CreditCard },
          { id: 'online_link', label: 'Razorpay QR', Icon: QrCode },
        ].map(({ id, label, Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => selectMode(id)}
            className={`flex flex-col items-center justify-center gap-1 py-2.5 px-2 rounded-xl border-2 font-bold text-xs transition-all ${
              mode === id
                ? 'border-[#16A34A] bg-[#F0FDF4] text-[#16A34A]'
                : 'border-gray-200 text-gray-500'
            }`}
          >
            <Icon className="w-4 h-4" />
            <span>{label}</span>
          </button>
        ))}
      </div>

      {showMarkCollectedNow && (mode === 'cash' || mode === 'upi') && (
        <button
          type="button"
          onClick={() => handleMarkCollected(mode)}
          disabled={markingCash}
          className="w-full py-2.5 rounded-xl bg-gray-900 text-white text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-2 disabled:opacity-50"
        >
          {markingCash ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
          Mark {mode === 'upi' ? 'Personal UPI' : 'Cash'} Collected ({money(amountDue)})
        </button>
      )}

      {mode === 'online_link' && (
        <div className="rounded-xl bg-gray-50 border border-gray-200 p-3 space-y-3">
          {isParcel && !paymentLink?.shortUrl && (
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold text-gray-600">Who is paying?</span>
              <div className="flex gap-1.5">
                {['sender', 'receiver'].map((role) => (
                  <button
                    key={role}
                    type="button"
                    onClick={() => setPayerRole(role)}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold capitalize ${
                      payerRole === role ? 'bg-gray-900 text-white' : 'bg-white border border-gray-200 text-gray-600'
                    }`}
                  >
                    {role}
                  </button>
                ))}
              </div>
            </div>
          )}

          {!paymentLink?.shortUrl ? (
            <button
              type="button"
              onClick={handleGenerateLink}
              disabled={creatingLink}
              className="w-full py-2.5 rounded-xl bg-[#16A34A] text-white text-xs font-black uppercase tracking-wider flex items-center justify-center gap-2 disabled:opacity-50"
            >
              {creatingLink ? <Loader2 className="w-4 h-4 animate-spin" /> : <QrCode className="w-4 h-4" />}
              Generate Razorpay QR / Link
            </button>
          ) : (
            <div className="space-y-2.5 text-center">
              <img
                src={`https://api.qrserver.com/v1/create-qr-code/?size=180x180&data=${encodeURIComponent(paymentLink.shortUrl)}`}
                alt="Razorpay Payment QR"
                className="mx-auto w-40 h-40 rounded-xl border border-gray-200 bg-white p-1.5"
              />
              <p className="text-[11px] font-semibold text-gray-600">
                Ask {isParcel ? payerRole : 'customer'} to scan QR or open link to pay {money(amountDue)}
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={copyLink}
                  className="flex-1 py-2 rounded-lg bg-white border border-gray-200 text-gray-700 text-xs font-bold flex items-center justify-center gap-1"
                >
                  <Copy className="w-3.5 h-3.5" /> Copy
                </button>
                <a
                  href={paymentLink.shortUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="flex-1 py-2 rounded-lg bg-white border border-gray-200 text-gray-700 text-xs font-bold flex items-center justify-center gap-1"
                >
                  <ExternalLink className="w-3.5 h-3.5" /> Open
                </a>
                <button
                  type="button"
                  onClick={handleCheckStatus}
                  disabled={checkingLink}
                  className="flex-1 py-2 rounded-lg bg-gray-900 text-white text-xs font-bold flex items-center justify-center gap-1 disabled:opacity-50"
                >
                  {checkingLink ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
                  Verify
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export const TaxiTripSheet = ({
  order,
  status,
  isWithinRange,
  distanceToTarget,
  eta,
  onReachedPickup,
  onStartRide,
  onReachedDrop,
  onComplete,
  onMinimize,
  onNoShow,
}) => {
  const [digits, setDigits] = useState(['', '', '', '']);
  const code = digits.join('');
  const [starting, setStarting] = useState(false);
  const [collectedVia, setCollectedVia] = useState('cash');
  const [parcel, setParcel] = useState(order?.taxi?.parcel || null);
  const [paidOnlineOverride, setPaidOnlineOverride] = useState(false);
  const [cashCollectedOverride, setCashCollectedOverride] = useState(false);
  const [selectedStopIndex, setSelectedStopIndex] = useState(0);
  const [arrivingStop, setArrivingStop] = useState(false);

  useEffect(() => {
    setParcel(order?.taxi?.parcel || null);
    setPaidOnlineOverride(false);
    setCashCollectedOverride(false);
    const stops = Array.isArray(order?.taxi?.parcel?.pickupStops) ? order.taxi.parcel.pickupStops : [];
    const firstPending = stops.find((s) => s.status !== 'picked_up');
    if (firstPending) {
      setSelectedStopIndex(Number(firstPending.stopIndex || 0));
    }
  }, [order?._id, order?.taxi?.parcel]);

  // Waiting for the customer's online payment at the drop: the trip can be completed as soon as it arrives.
  const awaitingPayment = status === 'REACHED_DROP' && Boolean(order?.taxi?.paymentPending) && !paidOnlineOverride && !cashCollectedOverride;
  useEffect(() => {
    if (!awaitingPayment) return undefined;
    const timer = setInterval(async () => {
      try {
        const res = await taxiDeliveryAPI.getOrderDetails(order._id);
        const fresh = res?.data?.data?.order || res?.data?.data;
        if (fresh?.paymentStatus === 'paid') {
          setPaidOnlineOverride(true);
          toast.success('Customer has paid online');
        }
      } catch {
        // silent poll
      }
    }, 5000);
    return () => clearInterval(timer);
  }, [awaitingPayment, order?._id]);

  if (!order) return null;

  const taxi = order.taxi || {};
  const isParcel = taxi.serviceType === 'parcel';
  const isPaidOnline = paidOnlineOverride
    || String(order.paymentStatus || '').toLowerCase() === 'paid';
  const isCashCollected = cashCollectedOverride || Boolean(taxi.cashCollected);
  // Online trip the customer has not paid: it cannot be completed until they pay, by QR / cash as well.
  const isOnlineUnpaid = !isPaidOnline && !isCashCollected && Boolean(taxi.paymentPending);
  const isCash = !isPaidOnline && String(order.paymentMethod || taxi.paymentMethod || '').toLowerCase() === 'cash';
  const fare = Number(taxi.fare ?? order.pricing?.total ?? 0);
  // COD with an advance: the passenger already paid the advance online, so only the remaining is collected.
  const cod = order.cod || taxi.cod || order.payment?.cod || null;
  const hasCod = Boolean(cod?.enabled);
  const advancePaid = hasCod && cod.advanceStatus === 'paid' ? Number(cod.advanceAmount) || 0 : 0;
  const collect = isOnlineUnpaid ? Number(taxi.amountDue) || 0 : hasCod
    ? Math.max(0, Number(order.amountToCollect ?? order.payment?.amountDue ?? cod.remainingAmount ?? fare - advancePaid) || 0)
    : fare;
  const earning = Number(order.riderEarning || 0);
  const pickupProof = Boolean(parcel?.pickupProof?.url);
  const deliveryProof = Boolean(parcel?.deliveryProof?.url);
  const pickupAddress = order.restaurantAddress || taxi.pickupAddress;
  const dropAddress = order.customerAddress || taxi.dropAddress;
  const heading = `${formatKm(distanceToTarget)} km • ${eta || '--'} min`;

  const reportNoShow = async () => {
    if (!window.confirm('Customer did not come? The ride will be cancelled and you get the advance, less commission.')) return;
    try {
      const res = await taxiDeliveryAPI.reportNoShow(order._id);
      toast.success(res?.data?.message || 'Ride cancelled');
      onNoShow?.();
    } catch (error) {
      toast.error(error?.response?.data?.message || 'Could not cancel the ride');
    }
  };

  const startRide = async () => {
    if (code.length < 4) {
      toast.error('Enter the 4-digit ride code from the passenger');
      return;
    }
    setStarting(true);
    try {
      await onStartRide(code);
    } finally {
      setStarting(false);
    }
  };

  const pickupStops = Array.isArray(parcel?.pickupStops) ? parcel.pickupStops : [];
  const isMultiPickup = isParcel && pickupStops.length > 1;
  const activePickupStop = isMultiPickup
    ? (pickupStops.find((s) => Number(s.stopIndex) === Number(selectedStopIndex))
      || pickupStops.find((s) => s.status !== 'picked_up')
      || pickupStops[0])
    : null;

  const handleArriveStop = async (idx) => {
    setArrivingStop(true);
    try {
      const res = await taxiDeliveryAPI.arrivePickupStop(order._id, idx);
      const updated = res?.data?.data?.order;
      if (updated?.taxi?.parcel) setParcel(updated.taxi.parcel);
      toast.success(`Arrived at Pickup #${Number(idx) + 1}`);
    } catch (error) {
      toast.error(error?.response?.data?.message || 'Could not mark arrival');
    } finally {
      setArrivingStop(false);
    }
  };

  const handleVerifyStop = async () => {
    if (!activePickupStop) return;
    if (code.length < 4) {
      toast.error(`Enter the 4-digit OTP for Pickup #${Number(activePickupStop.stopIndex) + 1}`);
      return;
    }
    setStarting(true);
    try {
      const res = await taxiDeliveryAPI.verifyPickupStop(order._id, activePickupStop.stopIndex, code);
      const data = res?.data?.data || {};
      if (data.order?.taxi?.parcel) setParcel(data.order.taxi.parcel);
      setDigits(['', '', '', '']);
      if (data.allPickupsCompleted) {
        toast.success('All pickups complete — head to Drop!');
      } else {
        toast.success(`Pickup #${Number(activePickupStop.stopIndex) + 1} verified!`);
      }
    } catch (error) {
      toast.error(error?.response?.data?.message || 'OTP verification failed');
    } finally {
      setStarting(false);
    }
  };

  // ---- MULTI-PICKUP PARCEL FLOW (PICKING_UP / REACHED_PICKUP) --------------------------------
  if (isMultiPickup && (status === 'PICKING_UP' || status === 'REACHED_PICKUP')) {
    const doneCount = pickupStops.filter((s) => s.status === 'picked_up').length;
    const stopIdx = Number(activePickupStop?.stopIndex ?? 0);
    const stopArrived = activePickupStop?.status === 'arrived' || activePickupStop?.status === 'picked_up';
    const stopPhotoDone = Boolean(activePickupStop?.pickupProof?.url);
    const stopPickedUp = activePickupStop?.status === 'picked_up';

    return (
      <Shell onMinimize={onMinimize}>
        <PassengerHeader
          order={order}
          subtitle={`Multi-Pickup (${doneCount}/${pickupStops.length} picked) · Tap any stop`}
          destinationAddress={activePickupStop?.address || pickupAddress}
        />

        <div className="mb-4 space-y-2">
          <p className="text-[10px] font-black uppercase tracking-widest text-gray-400">
            Choose Pickup Stop ({doneCount}/{pickupStops.length} done)
          </p>
          <div className="grid grid-cols-3 gap-2">
            {pickupStops.map((s) => {
              const idx = Number(s.stopIndex);
              const selected = idx === stopIdx;
              const isDone = s.status === 'picked_up';
              return (
                <button
                  key={idx}
                  type="button"
                  onClick={() => {
                    setSelectedStopIndex(idx);
                    setDigits(['', '', '', '']);
                  }}
                  className={`py-2 px-2 rounded-xl border-2 text-xs font-bold transition-all ${
                    isDone
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                      : selected
                        ? 'border-[#16A34A] bg-[#F0FDF4] text-[#16A34A]'
                        : 'border-gray-200 bg-white text-gray-600'
                  }`}
                >
                  Pickup #{idx + 1} {isDone ? '✓' : s.status === 'arrived' ? '•' : ''}
                </button>
              );
            })}
          </div>
        </div>

        <AddressRow label={`Pickup #${stopIdx + 1}`} address={activePickupStop?.address || pickupAddress} />
        <AddressRow label="Final Drop" address={dropAddress} accent="bg-[#0A1F0A]" />

        {!stopPickedUp && !stopArrived && (
          <button
            type="button"
            onClick={() => handleArriveStop(stopIdx)}
            disabled={arrivingStop}
            className="mt-4 w-full py-3.5 rounded-2xl bg-[#16A34A] text-white font-black text-xs uppercase tracking-widest shadow-lg flex items-center justify-center gap-2 disabled:opacity-50"
          >
            {arrivingStop ? <Loader2 className="w-4 h-4 animate-spin" /> : <Navigation className="w-4 h-4" />}
            Arrived at Pickup #{stopIdx + 1}
          </button>
        )}

        {!stopPickedUp && stopArrived && (
          <div className="mt-4 space-y-4">
            <div className="space-y-2">
              <p className="text-[10px] font-black uppercase tracking-widest text-gray-400">
                Photo of Parcel at Pickup #{stopIdx + 1}
              </p>
              <ParcelPhoto
                order={order}
                stage="pickup"
                stopIndex={stopIdx}
                done={stopPhotoDone}
                onSaved={(next) => next?.taxi?.parcel && setParcel(next.taxi.parcel)}
              />
            </div>

            {isCash && !isCashCollected && collect > 0 && parcel?.cashPayer !== 'receiver' && (
              <CodCollectionPanel
                orderId={order._id}
                amountDue={collect}
                isParcel
                defaultPayerRole="sender"
                initialLink={order?.payment?.paymentLink || null}
                collectedVia={collectedVia}
                onSelectCollectedVia={setCollectedVia}
                onPaidOnline={() => setPaidOnlineOverride(true)}
                onMarkCashOrUpi={(_updated, tender) => {
                  setCollectedVia(tender);
                  setCashCollectedOverride(true);
                }}
                showMarkCollectedNow
              />
            )}

            <div>
              <div className="flex items-center justify-center gap-2 mb-2 text-[#16A34A]">
                <ShieldCheck className="w-4 h-4" />
                <p className="text-xs font-black uppercase tracking-widest">
                  Enter OTP for Pickup #{stopIdx + 1}
                </p>
              </div>
              <RideCodeInput digits={digits} onChange={setDigits} />
              <button
                type="button"
                onClick={handleVerifyStop}
                disabled={starting || code.length < 4 || !stopPhotoDone}
                className="mt-4 w-full py-3.5 rounded-2xl bg-[#16A34A] text-white font-black text-xs uppercase tracking-widest shadow-lg disabled:opacity-40 flex items-center justify-center gap-2"
              >
                {starting ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                {!stopPhotoDone ? 'Upload pickup photo first' : `Verify & Pick Up #${stopIdx + 1}`}
              </button>
            </div>
          </div>
        )}
      </Shell>
    );
  }

  // ---- PICKING_UP ----------------------------------------------------------------------------
  if (status === 'PICKING_UP') {
    return (
      <Shell onMinimize={onMinimize}>
        <PassengerHeader order={order} subtitle={`${heading} to pickup`} destinationAddress={pickupAddress} />
        <AddressRow label="Pickup" address={pickupAddress} />
        <AddressRow label="Drop" address={dropAddress} accent="bg-[#0A1F0A]" />
        <p className={`text-center text-[10px] font-bold uppercase tracking-widest my-4 ${isWithinRange ? 'text-green-600' : 'text-orange-500 animate-pulse'}`}>
          {isWithinRange ? 'Ready — swipe when you reach the passenger' : 'Heading to the passenger'}
        </p>
        <ActionSlider
          key="taxi-reach"
          label="Slide: Reached pickup"
          successLabel="Reached!"
          disabled={!isWithinRange}
          onConfirm={onReachedPickup}
          color="bg-green-600"
        />
      </Shell>
    );
  }

  // ---- REACHED_PICKUP ------------------------------------------------------------------------
  if (status === 'REACHED_PICKUP') {
    const needsParcelPhoto = isParcel && !pickupProof;
    return (
      <Shell onMinimize={onMinimize}>
        <PassengerHeader order={order} subtitle="Waiting at pickup" destinationAddress={dropAddress} />
        {isParcel && (
          <div className="mb-5 space-y-3">
            <p className="text-[10px] font-black uppercase tracking-widest text-gray-400">Photo of the parcel</p>
            <ParcelPhoto
              order={order}
              stage="pickup"
              done={pickupProof}
              onSaved={(next) => next?.taxi?.parcel && setParcel(next.taxi.parcel)}
            />
          </div>
        )}
        {isParcel && isCash && !isCashCollected && collect > 0 && (
          <>
            {hasCod && advancePaid > 0 && (
              <div className="mb-3 rounded-2xl bg-[#F0FDF4] border border-green-200 px-3.5 py-2.5 text-xs text-[#0A1F0A] flex items-center justify-between">
                <span className="font-semibold">Total {money(fare)} − Advance {money(advancePaid)}</span>
                <span className="font-black text-[#16A34A]">Due: {money(collect)}</span>
              </div>
            )}
            {parcel?.cashPayer === 'receiver' ? (
              <div className="mb-4 rounded-2xl bg-amber-50 border border-amber-200 px-4 py-3 text-xs font-semibold text-amber-900">
                Remaining {money(collect)} is set to be collected from <b>Receiver at Drop</b>.
              </div>
            ) : (
              <CodCollectionPanel
                orderId={order._id}
                amountDue={collect}
                isParcel={isParcel}
                defaultPayerRole="sender"
                initialLink={order?.payment?.paymentLink || null}
                collectedVia={collectedVia}
                onSelectCollectedVia={setCollectedVia}
                onPaidOnline={() => setPaidOnlineOverride(true)}
                onMarkCashOrUpi={(_updated, tender) => {
                  setCollectedVia(tender);
                  setCashCollectedOverride(true);
                }}
                showMarkCollectedNow
              />
            )}
          </>
        )}
        {isParcel && (isPaidOnline || isCashCollected) && (
          <div className="mb-4 flex items-center gap-2 py-2.5 px-4 rounded-2xl bg-green-50 text-green-700 text-xs font-bold border border-green-100">
            <CheckCircle2 className="w-4 h-4" />
            {isPaidOnline ? 'Paid online via Razorpay — nothing to collect at drop' : 'Payment collected at pickup'}
          </div>
        )}
        <div className="flex items-center justify-center gap-2 mb-3 text-[#16A34A]">
          <ShieldCheck className="w-5 h-5" />
          <p className="text-xs font-black uppercase tracking-widest">Ask the passenger for their ride code</p>
        </div>
        <RideCodeInput digits={digits} onChange={setDigits} />
        <button
          onClick={startRide}
          disabled={starting || code.length < 4 || needsParcelPhoto}
          className="mt-6 w-full py-4 rounded-2xl bg-[#16A34A] text-white font-black text-sm uppercase tracking-widest shadow-lg shadow-green-600/30 disabled:opacity-40 active:scale-95 transition-all flex items-center justify-center gap-2"
        >
          {starting ? <Loader2 className="w-5 h-5 animate-spin" /> : <CheckCircle2 className="w-5 h-5" />}
          {needsParcelPhoto ? 'Add the parcel photo first' : 'Start ride'}
        </button>
        {taxi.noShowAvailableAt && (
          <button type="button" onClick={reportNoShow} className="mt-3 w-full py-3 text-xs font-bold text-red-600 underline">
            Customer did not come (after {new Date(taxi.noShowAvailableAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })})
          </button>
        )}
      </Shell>
    );
  }

  // ---- PICKED_UP -----------------------------------------------------------------------------
  if (status === 'PICKED_UP') {
    return (
      <Shell onMinimize={onMinimize}>
        <PassengerHeader order={order} subtitle={`${heading} to drop`} destinationAddress={dropAddress} />
        <AddressRow label="Drop" address={dropAddress} accent="bg-[#0A1F0A]" />
        <div className="grid grid-cols-2 gap-2.5 my-4">
          <div className="p-3 bg-[#F0FDF4] rounded-2xl border border-[#E8F0E8]">
            <span className="text-[10px] text-[#5D6D5D] font-bold uppercase tracking-widest">Fare</span>
            <p className="text-sm font-bold text-[#0A1F0A]">{money(fare)}</p>
          </div>
          <div className="p-3 bg-[#F0FDF4] rounded-2xl border border-[#E8F0E8]">
            <span className="text-[10px] text-[#5D6D5D] font-bold uppercase tracking-widest">You earn</span>
            <p className="text-sm font-bold text-[#16A34A]">{money(earning)}</p>
          </div>
        </div>
        <p className={`text-center text-[10px] font-bold uppercase tracking-widest mb-3 ${isWithinRange ? 'text-green-600' : 'text-orange-500 animate-pulse'}`}>
          {isWithinRange ? 'Ready — swipe when you reach the destination' : 'Ride in progress'}
        </p>
        <ActionSlider
          key="taxi-drop"
          label="Slide: Reached destination"
          successLabel="Arrived ✓"
          disabled={!isWithinRange}
          onConfirm={onReachedDrop}
          color="bg-green-600"
        />
      </Shell>
    );
  }

  // ---- REACHED_DROP --------------------------------------------------------------------------
  const needsHandoverPhoto = isParcel && !deliveryProof;
  return (
    <Shell onMinimize={onMinimize}>
      <PassengerHeader order={order} subtitle="Reached destination" destinationAddress={dropAddress} />
      <div className="rounded-3xl bg-[#0A1F0A] text-white p-5 mb-5 text-center">
        <p className="text-white/60 text-[10px] font-bold uppercase tracking-widest mb-1">
          {isCash && !isCashCollected ? 'Collect from customer' : 'Fare'}
        </p>
        <p className="text-4xl font-black tracking-tight text-[#16A34A]">{money(isCash && !isCashCollected ? collect : fare)}</p>
        {hasCod && advancePaid > 0 && (
          <p className="text-white/70 text-[11px] font-semibold mt-1">Fare {money(fare)} − {money(advancePaid)} paid in advance</p>
        )}
        <p className="text-white/60 text-[11px] font-semibold mt-2">
          {isPaidOnline
            ? 'Paid online — nothing to collect'
            : isOnlineUnpaid
              ? 'Customer has not paid online yet. Show the QR or take cash to complete'
            : isCashCollected
              ? 'Already collected — nothing to collect'
              : (hasCod ? 'COD trip' : 'Cash trip')} · You earn {money(earning)}
        </p>
      </div>

      {((isCash && !isCashCollected) || isOnlineUnpaid) && (
        <CodCollectionPanel
          orderId={order._id}
          amountDue={collect}
          isParcel={isParcel}
          defaultPayerRole={parcel?.cashPayer || 'receiver'}
          initialLink={order?.payment?.paymentLink || null}
          collectedVia={collectedVia}
          onSelectCollectedVia={setCollectedVia}
          onPaidOnline={() => setPaidOnlineOverride(true)}
          onMarkCashOrUpi={(_updated, tender) => {
            setCollectedVia(tender);
            setCashCollectedOverride(true);
          }}
          showMarkCollectedNow={isOnlineUnpaid}
        />
      )}

      {isParcel && (
        <div className="mb-5 space-y-3">
          <p className="text-[10px] font-black uppercase tracking-widest text-gray-400">Photo of the delivered parcel</p>
          <ParcelPhoto
            order={order}
            stage="delivery"
            done={deliveryProof}
            onSaved={(next) => next?.taxi?.parcel && setParcel(next.taxi.parcel)}
          />
        </div>
      )}

      <ActionSlider
        key="taxi-complete"
        label={needsHandoverPhoto ? 'Add the parcel photo first' : isOnlineUnpaid ? 'Take the payment first' : 'Slide: Complete ride'}
        successLabel="Ride completed ✓"
        disabled={needsHandoverPhoto || isOnlineUnpaid}
        onConfirm={() => onComplete({ collectedVia: isCash ? collectedVia : undefined })}
        color="bg-green-600"
      />
    </Shell>
  );
};

export default TaxiTripSheet;
