import { ValidationError } from '../auth/errors.js';

/** undefined = leave as is, '' = remove the fixed code, 4 digits = set it. */
export const normalizeLoginCode = (v) => {
  if (v === undefined) return undefined;
  const s = String(v ?? '').trim();
  if (!s) return '';
  if (!/^\d{4}$/.test(s)) throw new ValidationError('Fixed login code must be exactly 4 digits');
  if (/^(\d)\1{3}$/.test(s)) throw new ValidationError('Fixed login code is too easy to guess (like 1111). Choose another.');
  return s;
};

// Domains people mistype, so the sign-in code would be mailed to a stranger or nobody.
const MISTYPED_DOMAINS = new Set([
  'gamil.com', 'gmial.com', 'gmai.com', 'gmail.co', 'gmaill.com', 'gnail.com', 'gmail.con', 'gmal.com', 'gmail.cm',
  'yaho.com', 'yahooo.com', 'yahoo.con', 'hotmial.com', 'hotmai.com', 'outlok.com', 'outllok.com',
]);

export const assertEmailLooksRight = (email) => {
  const domain = String(email || '').split('@')[1]?.toLowerCase() || '';
  if (MISTYPED_DOMAINS.has(domain)) {
    throw new ValidationError(`The email domain "${domain}" looks mistyped. Please check the email address.`);
  }
};
