/**
 * Every handover code of an order in one list for the admin panel (Food and Marketplace orders share the shape):
 * the shop/restaurant pickup code(s), each driver's code on a two-driver order, or the customer's drop code.
 * `order` is a plain (lean) order read with the secret code fields selected.
 * Entry: { key, role: 'restaurant'|'seller'|'customer', label, code, verified }
 */
const clean = (v) => String(v ?? '').trim();

export function buildAdminOtps(order, { shopRole = 'restaurant', singleShopName = '' } = {}) {
  if (!order) return [];
  const out = [];
  const shopWord = shopRole === 'seller' ? 'Shop' : 'Restaurant';
  const pickups = Array.isArray(order.pickups) ? order.pickups : [];
  const live = pickups.filter((p) => p && !p.permanentlyDropped);

  if (live.length) {
    live.forEach((p, i) => {
      const code = clean(p.pickupOtp);
      if (!code) return;
      const name = clean(p.restaurantName || p.name) || `${shopWord} ${i + 1}`;
      out.push({ key: `pickup-${i}`, role: shopRole, label: `${shopWord} pickup OTP - ${name}`, code, verified: Boolean(p.pickupOtpVerified) });
    });
  } else if (clean(order.pickupOtp)) {
    const name = clean(singleShopName);
    out.push({ key: 'pickup-0', role: shopRole, label: `${shopWord} pickup OTP${name ? ` - ${name}` : ''}`, code: clean(order.pickupOtp), verified: Boolean(order.pickupOtpVerified) });
  }

  const legs = Array.isArray(order.legs) ? order.legs.filter((l) => clean(l?.otp)) : [];
  if (legs.length > 1) {
    legs.forEach((l, i) => {
      out.push({ key: `leg-${i}`, role: 'customer', label: `Customer drop OTP - driver ${(Number.isFinite(Number(l.legIndex)) ? Number(l.legIndex) : i) + 1}`, code: clean(l.otp), verified: Boolean(l.otpVerified) });
    });
  } else {
    // Quick Commerce clears the live code once delivered; the archive copy keeps it visible afterwards.
    const code = clean(order.deliveryOtp) || clean(order.deliveryOtpArchive);
    const delivered = /deliver/i.test(String(order.orderStatus || ''));
    if (code) {
      out.push({ key: 'drop', role: 'customer', label: 'Customer drop OTP', code, verified: Boolean(order.deliveryVerification?.dropOtp?.verified) || delivered });
    } else if (delivered) {
      // delivered before the code was archived: say so instead of showing nothing
      out.push({ key: 'drop', role: 'customer', label: 'Customer drop OTP', code: '', note: 'Used at delivery (code was not saved for this older order)', verified: true });
    }
  }
  return out;
}
