/**
 * The business printed on every invoice: what the admin saved in Business setup,
 * with the older source (taxi settings / landing page) filling whatever is left blank.
 */
import sharp from 'sharp';

const text = (v) => String(v || '').trim();

export const companyFrom = (business, fallback) => {
  const b = business || {};
  const address = [b.address, b.state, b.pincode].map(text).filter(Boolean).join(', ');
  const phone = text(b.phone?.number) ? `${text(b.phone.countryCode) || '+91'} ${text(b.phone.number)}` : '';
  return {
    ...fallback,
    name: text(b.companyName) || fallback.name,
    // A lone state or pincode is not an address.
    address: text(b.address) ? address : fallback.address,
    email: text(b.email) || fallback.email,
    phone: phone || fallback.phone,
    gstin: text(b.gstin),
    fssai: text(b.fssaiNumber),
  };
};

let cachedLogo = { url: '', png: null };

/** The uploaded logo as a PNG (pdfkit cannot draw WebP); null keeps the built-in logo. */
export const loadLogoPng = async (url) => {
  if (!/^https?:\/\//i.test(url || '')) return null;
  if (cachedLogo.url === url) return cachedLogo.png;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(4000) });
    if (!res.ok) return null;
    const png = await sharp(Buffer.from(await res.arrayBuffer()))
      .resize({ width: 480, height: 152, fit: 'inside', withoutEnlargement: true })
      .png()
      .toBuffer();
    cachedLogo = { url, png };
    return png;
  } catch {
    return null; // an unreachable logo must not stop the invoice
  }
};
