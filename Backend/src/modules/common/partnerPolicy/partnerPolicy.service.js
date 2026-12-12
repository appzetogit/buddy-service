import { ValidationError } from '../../../core/auth/errors.js';
import { PartnerPolicy, POLICY_AUDIENCES } from './partnerPolicy.model.js';

const DEFAULT_CHECKBOX = 'I have read and accepted all the rules and terms above.';
const DEFAULT_BUTTON = 'Accept & Submit';
const MAX_CONTENT = 60000;

const audienceOf = (value) => {
  const audience = String(value || '').trim().toLowerCase();
  if (!POLICY_AUDIENCES.includes(audience)) throw new ValidationError('Policy audience must be restaurant or seller');
  return audience;
};

const shape = (doc, audience) => ({
  audience,
  title: doc?.title || '',
  content: doc?.content || '',
  checkboxText: doc?.checkboxText || DEFAULT_CHECKBOX,
  buttonText: doc?.buttonText || DEFAULT_BUTTON,
  isActive: doc?.isActive === true,
  version: doc?.version || 0,
  updatedAt: doc?.updatedAt || null,
});

export const getAdminPolicy = async (audienceRaw) => {
  const audience = audienceOf(audienceRaw);
  return shape(await PartnerPolicy.findOne({ audience }).lean(), audience);
};

export const savePolicy = async (audienceRaw, body = {}, adminId = null) => {
  const audience = audienceOf(audienceRaw);
  const title = String(body.title ?? '').trim().slice(0, 200);
  const content = String(body.content ?? '').replace(/\r\n/g, '\n').trim();
  const checkboxText = String(body.checkboxText ?? '').trim().slice(0, 500);
  const buttonText = String(body.buttonText ?? '').trim().slice(0, 60);
  const isActive = body.isActive === true || body.isActive === 'true';
  if (content.length > MAX_CONTENT) throw new ValidationError('Policy is too long');
  if (isActive && !content) throw new ValidationError('Add the policy text before turning it on');

  const existing = await PartnerPolicy.findOne({ audience }).lean();
  const changed = !existing
    || existing.title !== title || existing.content !== content || existing.checkboxText !== checkboxText;
  // Switching an old policy back on counts as new wording for anyone who submitted while it was off.
  const reactivated = existing && existing.isActive !== true && isActive;
  const version = (existing?.version || 0) + (changed || reactivated ? 1 : 0);

  const doc = await PartnerPolicy.findOneAndUpdate(
    { audience },
    { $set: { title, content, checkboxText, buttonText, isActive, version, updatedBy: adminId || null } },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  ).lean();
  return shape(doc, audience);
};

/** What the partner sees on the last onboarding step; `active:false` means no gate. */
export const getPublicPolicy = async (audienceRaw) => {
  const audience = audienceOf(audienceRaw);
  const doc = await PartnerPolicy.findOne({ audience }).lean();
  const policy = shape(doc, audience);
  const active = policy.isActive && Boolean(policy.content);
  return active
    ? { active: true, version: policy.version, title: policy.title, content: policy.content, checkboxText: policy.checkboxText, buttonText: policy.buttonText }
    : { active: false };
};

/**
 * Called when a partner submits onboarding. With an active policy the request must say it accepted
 * that exact version; returns what to store on the partner, or null when no policy is active.
 */
export const assertPolicyAccepted = async (audienceRaw, body = {}) => {
  const policy = await getPublicPolicy(audienceRaw);
  if (!policy.active) return null;
  const accepted = body.policyAccepted === true || body.policyAccepted === 'true';
  if (!accepted || Number(body.policyVersion) !== policy.version) {
    throw new ValidationError('Please read and accept the partner terms before submitting');
  }
  // Keep a copy of the wording: the admin can edit the policy later.
  const { version, title, content, checkboxText } = policy;
  return { version, title, content, checkboxText, acceptedAt: new Date() };
};
