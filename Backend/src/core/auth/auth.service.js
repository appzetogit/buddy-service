import { isPersonName } from "../users/personName.js";
import crypto from "crypto";
import { comparePassword } from "./password.util.js";
import ms from "ms";
import { FoodUser } from "../users/user.model.js";
import { Admin } from '../admin/admin.model.js';
import { AdminResetOtp } from "../admin/adminResetOtp.model.js";
import { FoodRestaurant } from "../../modules/food/restaurant/models/restaurant.model.js";
import {
  ensureDraftRestaurantForPhone,
  resolveOnboardingStatus,
} from "../../modules/food/restaurant/services/restaurantOnboarding.service.js";
import { isRestaurantBanned } from "../../modules/food/restaurant/utils/restaurantBan.util.js";
import { FoodDeliveryPartner } from "../../modules/food/delivery/models/deliveryPartner.model.js";
import { Seller } from "../../modules/quick-commerce/seller/models/seller.model.js";
import { BuddyIdentity } from "../identity/buddyIdentity.model.js";
import { normalizePhone } from "../identity/identity.helpers.js";
import { FoodReferralSettings } from "../../modules/food/admin/models/referralSettings.model.js";
import { createOrUpdateOtp, verifyOtp } from "../otp/otp.service.js";
import { signAccessToken, signRefreshToken } from "./token.util.js";
import { healDriverClaims } from "./driverClaims.js";
import { FoodRefreshToken } from "../refreshTokens/refreshToken.model.js";
import { ValidationError, AuthError } from "./errors.js";
import { config } from "../../config/env.js";
import { logger } from "../../utils/logger.js";
import { sendAdminResetOtpEmail, sendAdminLoginCodeEmail } from "../../utils/email.js";
import { AdminLoginOtp } from "../admin/adminLoginOtp.model.js";
import { resolveAdminAccess, buildAccessProfile } from "../admin/adminAccess.service.js";
import mongoose from "mongoose";
import {
  creditUserReferral,
  ensureShortReferralCode,
  resolveReferrerId,
} from "../../modules/food/user/services/userReferral.service.js";

const ROLES = {
  USER: "USER",
  RESTAURANT: "RESTAURANT",
  DELIVERY_PARTNER: "DELIVERY_PARTNER",
  DRIVER: "DRIVER",
  ADMIN: "ADMIN",
};

const toSafeImageUrl = (value) => {
  if (!value) return "";
  if (typeof value === "string") return value;
  if (typeof value === "object") return value.url || value.secure_url || "";
  return "";
};

const sanitizeUserForAuthResponse = (userDoc = {}) => {
  const id = userDoc?._id?.toString?.() || userDoc?.id?.toString?.() || userDoc?._id || userDoc?.id || null;
  return {
    id,
    _id: id,
    name: userDoc?.name || "",
    phone: userDoc?.phone || "",
    email: userDoc?.email || "",
    role: userDoc?.role || ROLES.USER,
    isVerified: Boolean(userDoc?.isVerified),
    isActive: userDoc?.isActive !== false,
    profileImage: toSafeImageUrl(userDoc?.profileImage),
    gender: userDoc?.gender || null,
    referralCode: userDoc?.referralCode || "",
    refCode: userDoc?.referralCode || "",
    referralCount: Number(userDoc?.referralCount || 0),
    walletAmount: Number(userDoc?.walletAmount || 0),
  };
};

const sanitizeRestaurantForAuthResponse = (restaurantDoc = {}) => {
  const id =
    restaurantDoc?._id?.toString?.() ||
    restaurantDoc?.id?.toString?.() ||
    restaurantDoc?._id ||
    restaurantDoc?.id ||
    null;

  return {
    id,
    _id: id,
    name: restaurantDoc?.restaurantName || restaurantDoc?.name || "",
    restaurantName: restaurantDoc?.restaurantName || "",
    phone: restaurantDoc?.ownerPhone || restaurantDoc?.primaryContactNumber || "",
    email: restaurantDoc?.ownerEmail || "",
    status: restaurantDoc?.status || "",
    profileImage: toSafeImageUrl(restaurantDoc?.profileImage),
  };
};

const sanitizeDeliveryForAuthResponse = (deliveryDoc = {}) => {
  const id =
    deliveryDoc?._id?.toString?.() ||
    deliveryDoc?.id?.toString?.() ||
    deliveryDoc?._id ||
    deliveryDoc?.id ||
    null;

  return {
    id,
    _id: id,
    name: deliveryDoc?.name || "",
    phone: deliveryDoc?.phone || "",
    email: deliveryDoc?.email || "",
    status: deliveryDoc?.status || "",
    profileImage: toSafeImageUrl(deliveryDoc?.profilePhoto),
    walletAmount: Number(deliveryDoc?.walletAmount || 0),
    refCode: deliveryDoc?.referralCode || "",
    zone: deliveryDoc?.zone || null,
  };
};

export const requestUserOtp = async (phone) => {
  if (!phone) {
    throw new ValidationError("Phone is required");
  }

  const user = await FoodUser.findOne({ phone });
  if (user && user.isActive === false) {
    throw new AuthError("Your account has been deactivated. Please contact support.");
  }

  const otp = await createOrUpdateOtp(phone);
  // TODO: integrate SMS provider here
  const shouldExposeOtp =
    config.exposeOtpInResponse;
  return shouldExposeOtp ? { otp } : {};
};

export const verifyUserOtpAndLogin = async (
  phone,
  otp,
  ref,
  fcmToken,
  platform,
  name,
) => {
  // A name that is not one (e.g. a phone number typed in) is not saved; login goes on.
  const typedName = typeof name === "string" ? name.trim() : "";
  const trimmedName = isPersonName(typedName) ? typedName : "";
  const existingUser = await FoodUser.findOne({ phone });

  // For first-time signup, require name before OTP verification so OTP is not consumed prematurely.
  if (!existingUser && !trimmedName) {
    throw new ValidationError("Name is required for first-time signup");
  }

  const result = await verifyOtp(phone, otp);

  if (!result.valid) {
    throw new AuthError(result.reason || "OTP verification failed");
  }

  let userDoc = existingUser;
  
  // Ensure user exists and mark as verified on successful OTP.
  // Check if user is new or hasn't provided a name yet
  const needsNamePrompt = !userDoc || !userDoc.name || String(userDoc.name).trim() === "" || String(userDoc.name).toLowerCase() === "null";
  const isNewUser = needsNamePrompt;

  if (!userDoc) {
    userDoc = await FoodUser.create({
      phone,
      isVerified: true,
      name: trimmedName,
    });
  } else {
    let needsSave = false;
    if (!userDoc.isVerified) {
      userDoc.isVerified = true;
      needsSave = true;
    }
    if (trimmedName && !userDoc.name) {
      userDoc.name = trimmedName;
      needsSave = true;
    }
    if (needsSave) await userDoc.save();
  }

  // Block login for deactivated users
  if (userDoc.isActive === false) {
    throw new AuthError(
      "Your account has been deactivated. Please contact support.",
    );
  }

  // Update FCM token if provided
  if (fcmToken) {
    let isModified = false;
    if (platform === "mobile") {
      if (!userDoc.fcmTokenMobile) userDoc.fcmTokenMobile = [];
      if (!userDoc.fcmTokenMobile.includes(fcmToken)) {
        userDoc.fcmTokenMobile.push(fcmToken);
        isModified = true;
      }
    } else {
      // Default to web if not explicitly mobile
      if (!userDoc.fcmTokens) userDoc.fcmTokens = [];
      if (!userDoc.fcmTokens.includes(fcmToken)) {
        userDoc.fcmTokens.push(fcmToken);
        isModified = true;
      }
    }
    if (isModified) {
      await userDoc.save();
    }
  }

  // A short, typeable referral code (older accounts carried their id as the code).
  await ensureShortReferralCode(userDoc);

  // Referral crediting: only for brand new accounts. `ref` is a short code or, from old links, an id.
  const refRaw = typeof ref === "string" ? String(ref).trim() : "";
  const referrerId = isNewUser && refRaw ? await resolveReferrerId(refRaw) : null;
  if (referrerId) {
    if (String(referrerId) !== String(userDoc._id)) {
      try {
        const settingsDoc = await FoodReferralSettings.findOne({ isActive: true })
          .sort({ createdAt: -1 })
          .lean();
        if (settingsDoc) {
          await creditUserReferral(userDoc, referrerId, settingsDoc);
        }
      } catch (e) {
        // Never fail login due to referral errors.
        logger?.warn?.({ err: e }, "Referral crediting failed (user)");
      }
    }
  }

  const user = userDoc.toObject();
  const payload = { userId: user._id.toString(), role: user.role || "USER" };

  const accessToken = signAccessToken(payload);
  const refreshToken = signRefreshToken(payload);

  const ttlMs = ms(config.jwtRefreshExpiresIn || "30d");
  const expiresAt = new Date(Date.now() + ttlMs);

  await FoodRefreshToken.create({
    userId: user._id,
    token: refreshToken,
    expiresAt,
  });

  return {
    token: accessToken,
    accessToken,
    refreshToken,
    user: sanitizeUserForAuthResponse(user),
    isNewUser,
  };
};

export const adminLogin = async (email, password, { loginAs } = {}) => {
  if (!email || !password) {
    throw new ValidationError("Email and password are required");
  }

  const normalizedEmail = String(email).trim().toLowerCase();
  const admin = await Admin.findOne({ email: normalizedEmail }).select("+password +loginCodeHash");
  if (!admin) {
    throw new AuthError("Invalid credentials");
  }

  if (
    admin.isActive === false ||
    admin.active === false ||
    String(admin.status || "").toLowerCase() === "inactive"
  ) {
    throw new AuthError("Admin account is inactive");
  }

  const isMatch = await admin.comparePassword(password);
  if (!isMatch) {
    throw new AuthError("Invalid credentials");
  }

  // The login page asks "sign in as": the main admin or one of the employee roles.
  const wanted = String(loginAs || "").trim();
  const isEmployee = Boolean(admin.adminRoleId);
  if (wanted === "main" && isEmployee) {
    throw new AuthError("This is an employee account. Select your role to sign in.");
  }
  if (wanted && wanted !== "main" && (!isEmployee || String(admin.adminRoleId) !== wanted)) {
    throw new AuthError("This account does not have the selected role.");
  }
  if (isEmployee) {
    const access = await resolveAdminAccess(admin._id);
    if (access.kind !== "employee") {
      throw new AuthError("Your role is inactive. Contact the administrator.");
    }
  }

  // Password is right: the session is only issued after the 4-digit code sent to this admin's email.
  return startAdminLoginChallenge(admin);
};

const LOGIN_CODE_MINUTES = 5;
const LOGIN_CODE_MAX_TRIES = 5;
const LOGIN_CODE_MAX_RESENDS = 3;
const LOGIN_CODE_RESEND_GAP_MS = 30 * 1000;
const LOGIN_CODE_MAX_STARTS = 6; // new codes per admin per 15 minutes

const hashLoginCode = (challengeId, code) =>
  crypto.createHash("sha256").update(`${challengeId}:${code}:${config.jwtAccessSecret}`).digest("hex");

const maskEmail = (email) => {
  const [name = "", domain = ""] = String(email || "").split("@");
  return `${name.slice(0, 2)}${"*".repeat(Math.max(1, Math.min(name.length - 2, 6)))}@${domain}`;
};

const newLoginCode = () =>
  config.useDefaultOtp ? "1234" : String(crypto.randomInt(0, 10000)).padStart(4, "0");

/** Make a fresh 4-digit code for `challenge`, store its hash and email it. */
const sendLoginCode = async (admin, challenge) => {
  const code = newLoginCode();
  challenge.codeHash = hashLoginCode(challenge.challengeId, code);
  challenge.expiresAt = new Date(Date.now() + LOGIN_CODE_MINUTES * 60 * 1000);
  challenge.attempts = 0;
  challenge.lastSentAt = new Date();
  await challenge.save();

  if (config.useDefaultOtp) logger.info(`Admin login code for ${admin.email}: ${code}`);
  const sent = await sendAdminLoginCodeEmail({
    to: admin.email,
    name: admin.name,
    code,
    minutes: LOGIN_CODE_MINUTES,
  });
  // With a fixed code the admin can still sign in when the email is slow or wrong, so do not fail the login.
  if (!sent && !config.useDefaultOtp && !admin.loginCodeHash) {
    await AdminLoginOtp.deleteOne({ _id: challenge._id });
    throw new AuthError("Could not send the sign-in code to your email. Please try again.");
  }
  return sent;
};

const startAdminLoginChallenge = async (admin) => {
  const since = new Date(Date.now() - 15 * 60 * 1000);
  const recent = await AdminLoginOtp.countDocuments({ adminId: admin._id, createdAt: { $gte: since } });
  if (recent >= LOGIN_CODE_MAX_STARTS) {
    throw new AuthError("Too many sign-in attempts. Please wait a few minutes and try again.");
  }
  const challenge = new AdminLoginOtp({
    adminId: admin._id,
    challengeId: crypto.randomBytes(24).toString("hex"),
    codeHash: "pending",
    expiresAt: new Date(Date.now() + LOGIN_CODE_MINUTES * 60 * 1000),
  });
  const emailSent = await sendLoginCode(admin, challenge);
  return {
    requiresOtp: true,
    hasFixedCode: Boolean(admin.loginCodeHash),
    emailSent: Boolean(emailSent),
    challengeId: challenge.challengeId,
    email: maskEmail(admin.email),
    expiresInSeconds: LOGIN_CODE_MINUTES * 60,
    otpLength: 4,
  };
};

/** The same wrong-code answer for every failure so a probe learns nothing. */
const BAD_CODE = "That code is not correct or has expired. Sign in again to get a new one.";

export const adminResendLoginCode = async (challengeId) => {
  const challenge = await AdminLoginOtp.findOne({ challengeId: String(challengeId || "") });
  if (!challenge || challenge.expiresAt < new Date()) throw new AuthError(BAD_CODE);
  if (Date.now() - new Date(challenge.lastSentAt).getTime() < LOGIN_CODE_RESEND_GAP_MS) {
    throw new ValidationError("Please wait a few seconds before asking for a new code.");
  }
  if (challenge.resends >= LOGIN_CODE_MAX_RESENDS) {
    await AdminLoginOtp.deleteOne({ _id: challenge._id });
    throw new AuthError("Too many new codes asked. Sign in again.");
  }
  const admin = await Admin.findById(challenge.adminId).select("+loginCodeHash");
  if (!admin) throw new AuthError(BAD_CODE);
  challenge.resends += 1;
  await sendLoginCode(admin, challenge);
  return {
    challengeId: challenge.challengeId,
    email: maskEmail(admin.email),
    expiresInSeconds: LOGIN_CODE_MINUTES * 60,
  };
};

export const adminVerifyLoginCode = async (challengeId, code) => {
  const digits = String(code || "").replace(/\D/g, "");
  const challenge = await AdminLoginOtp.findOne({ challengeId: String(challengeId || "") });
  if (!challenge || challenge.expiresAt < new Date()) throw new AuthError(BAD_CODE);
  if (challenge.attempts >= LOGIN_CODE_MAX_TRIES) {
    await AdminLoginOtp.deleteOne({ _id: challenge._id });
    throw new AuthError(BAD_CODE);
  }

  const given = Buffer.from(hashLoginCode(challenge.challengeId, digits));
  const real = Buffer.from(challenge.codeHash);
  const emailOk = digits.length === 4 && given.length === real.length && crypto.timingSafeEqual(given, real);
  // The admin may also have a fixed code set by the main admin; either one signs them in.
  const adminDoc = await Admin.findById(challenge.adminId).select("+loginCodeHash");
  const fixedOk =
    digits.length === 4 && Boolean(adminDoc?.loginCodeHash) && (await comparePassword(digits, adminDoc.loginCodeHash));
  const ok = emailOk || fixedOk;
  if (!ok) {
    await AdminLoginOtp.updateOne({ _id: challenge._id }, { $inc: { attempts: 1 } });
    throw new AuthError(BAD_CODE);
  }

  // One use only.
  const used = await AdminLoginOtp.findOneAndDelete({ _id: challenge._id });
  if (!used) throw new AuthError(BAD_CODE);

  const admin = await Admin.findById(challenge.adminId);
  if (
    !admin ||
    admin.isActive === false ||
    admin.active === false ||
    String(admin.status || "").toLowerCase() === "inactive"
  ) {
    throw new AuthError("Admin account is inactive");
  }
  if (admin.adminRoleId) {
    const access = await resolveAdminAccess(admin._id);
    if (access.kind !== "employee") throw new AuthError("Your role is inactive. Contact the administrator.");
  }
  await Admin.updateOne({ _id: admin._id }, { lastLogin: new Date() });
  return issueAdminSession(admin);
};

const issueAdminSession = async (admin) => {
  const payload = {
    userId: admin._id.toString(),
    role: admin.role,
    sub: admin._id.toString(),
    id: admin._id.toString(),
  };

  const accessToken = signAccessToken(payload);
  const refreshToken = signRefreshToken(payload);

  const ttlMs = ms(config.jwtRefreshExpiresIn || "30d");
  const expiresAt = new Date(Date.now() + ttlMs);

  await FoodRefreshToken.create({
    userId: admin._id,
    token: refreshToken,
    expiresAt,
  });

  const userObj = admin.toObject();
  delete userObj.password;
  // Employees carry their role, pages and zones so the app can show only what they may use.
  userObj.access = await buildAccessProfile(admin._id);
  return { accessToken, refreshToken, user: userObj };
};

export const requestRestaurantOtp = async (phone) => {
  if (!phone) {
    throw new ValidationError("Phone is required");
  }
  const otp = await createOrUpdateOtp(phone, { role: 'restaurant' });
  // Only expose OTP in response when in default/dev mode — never in production with real SMS
  const shouldExposeOtp =
    config.exposeOtpInResponse;
  return shouldExposeOtp ? { otp } : {};
};

export const verifyRestaurantOtpAndLogin = async (phone, otp, fcmToken, platform) => {
  const result = await verifyOtp(phone, otp, { role: 'restaurant' });
  if (!result.valid) {
    throw new AuthError(result.reason || "OTP verification failed");
  }

  // Restaurants may store ownerPhone with country code or formatting.
  // Match by exact phone, last-10 digits, or suffix match to avoid false "needsRegistration".
  const digits = String(phone || "").replace(/\D/g, "");
  const last10 = digits.slice(-10);
  const phoneCandidates = [phone, digits, last10].filter(Boolean);
  const phoneOrFields = (field) => [
    { [field]: { $in: phoneCandidates } },
    ...(last10 ? [{ [field]: { $regex: new RegExp(last10 + "$") } }] : []),
  ];

  const matches = await FoodRestaurant.find({
    $or: [
      ...phoneOrFields("ownerPhone"),
      ...phoneOrFields("primaryContactNumber"),
    ],
  }).limit(20);
  // Owners with several outlets log in once: the main restaurant (or the main of a matched outlet).
  let restaurant = matches.find((r) => !r.parentRestaurantId) || null;
  if (!restaurant && matches[0]?.parentRestaurantId) {
    restaurant = await FoodRestaurant.findById(matches[0].parentRestaurantId);
  }

  const issueRestaurantTokens = async (restaurantDoc) => {
    const payload = {
      userId: restaurantDoc._id.toString(),
      role: ROLES.RESTAURANT,
    };
    const accessToken = signAccessToken(payload);
    const refreshToken = signRefreshToken(payload);
    const ttlMs = ms(config.jwtRefreshExpiresIn || "30d");
    const expiresAt = new Date(Date.now() + ttlMs);

    await FoodRefreshToken.create({
      userId: restaurantDoc._id,
      token: refreshToken,
      expiresAt,
    });

    return {
      token: accessToken,
      accessToken,
      refreshToken,
      user: sanitizeRestaurantForAuthResponse(
        restaurantDoc?.toObject?.() || restaurantDoc,
      ),
      needsRegistration: false,
    };
  };

  let activeRestaurant = restaurant;
  if (!activeRestaurant) {
    activeRestaurant = await ensureDraftRestaurantForPhone(phone);
  }

  if (isRestaurantBanned(activeRestaurant)) {
    throw new AuthError('Your restaurant account has been banned. Please contact support.');
  }

  // Update FCM token if provided
  if (fcmToken) {
    let isModified = false;
    if (platform === "mobile") {
      if (!activeRestaurant.fcmTokenMobile) activeRestaurant.fcmTokenMobile = [];
      if (!activeRestaurant.fcmTokenMobile.includes(fcmToken)) {
        activeRestaurant.fcmTokenMobile.push(fcmToken);
        isModified = true;
      }
    } else {
      if (!activeRestaurant.fcmTokens) activeRestaurant.fcmTokens = [];
      if (!activeRestaurant.fcmTokens.includes(fcmToken)) {
        activeRestaurant.fcmTokens.push(fcmToken);
        isModified = true;
      }
    }
    if (isModified) {
      await activeRestaurant.save();
    }
    // New-order alerts for every outlet of this owner reach this device.
    await FoodRestaurant.updateMany(
      { parentRestaurantId: activeRestaurant._id },
      { $addToSet: platform === "mobile" ? { fcmTokenMobile: fcmToken } : { fcmTokens: fcmToken } },
    );
  }

  const onboardingStatus = resolveOnboardingStatus(activeRestaurant);

  if (
    onboardingStatus === "SUBMITTED" ||
    onboardingStatus === "UNDER_REVIEW" ||
    (activeRestaurant.status === "pending" &&
      onboardingStatus !== "IN_PROGRESS" &&
      onboardingStatus !== "REJECTED" &&
      onboardingStatus !== "NOT_STARTED" &&
      activeRestaurant.pendingUpdateReason === "New Registration")
  ) {
    return {
      pendingApproval: true,
      status: activeRestaurant.status || "pending",
      onboardingStatus,
      isRejected: false,
      rejectionReason: null,
      phone,
    };
  }

  if (onboardingStatus === "REJECTED" || activeRestaurant.status === "rejected") {
    const tokens = await issueRestaurantTokens(activeRestaurant);
    return {
      ...tokens,
      pendingApproval: true,
      isRejected: true,
      onboardingStatus: "REJECTED",
      rejectionReason:
        activeRestaurant.adminRemarks ||
        activeRestaurant.rejectionReason ||
        null,
      rejectionStep: activeRestaurant.rejectionStep || activeRestaurant.currentStep || 1,
      phone,
    };
  }

  if (onboardingStatus === "APPROVED" || activeRestaurant.status === "approved") {
    return issueRestaurantTokens(activeRestaurant);
  }

  const tokens = await issueRestaurantTokens(activeRestaurant);
  return {
    ...tokens,
    onboardingStatus,
    currentStep: activeRestaurant.currentStep || 1,
    isNewOnboarding: onboardingStatus === "IN_PROGRESS",
  };
};

/** Fresh session for another outlet of the same owner (caller has already checked they belong together). */
export const issueRestaurantSession = async (restaurantDoc) => {
  if (isRestaurantBanned(restaurantDoc)) {
    throw new AuthError('This outlet has been banned. Please contact support.');
  }
  const payload = { userId: restaurantDoc._id.toString(), role: ROLES.RESTAURANT };
  const accessToken = signAccessToken(payload);
  const refreshToken = signRefreshToken(payload);
  const expiresAt = new Date(Date.now() + ms(config.jwtRefreshExpiresIn || "30d"));
  await FoodRefreshToken.create({ userId: restaurantDoc._id, token: refreshToken, expiresAt });
  return {
    token: accessToken,
    accessToken,
    refreshToken,
    user: sanitizeRestaurantForAuthResponse(restaurantDoc?.toObject?.() || restaurantDoc),
  };
};

export const requestDeliveryOtp = async (phone) => {
  if (!phone) {
    throw new ValidationError("Phone is required");
  }
  const otp = await createOrUpdateOtp(phone, { role: 'driver' });
  // Only expose OTP in response when in default/dev mode — never in production with real SMS
  const shouldExposeOtp =
    config.exposeOtpInResponse;
  return shouldExposeOtp ? { otp } : {};
};

const normalizePhoneForDelivery = (phone) => {
  const digits = String(phone || "").replace(/\D/g, "");
  return digits.slice(-10) || null;
};

export const verifyDeliveryOtpAndLogin = async (phone, otp, fcmToken, platform) => {
  const result = await verifyOtp(phone, otp);
  if (!result.valid) {
    throw new AuthError(result.reason || "OTP verification failed");
  }

  const normalized = normalizePhoneForDelivery(phone);
  if (!normalized) {
    return { needsRegistration: true, phone };
  }

  const deliveryPartner = await FoodDeliveryPartner.findOne({
    $or: [
      { phone: normalized },
      { phone: { $regex: new RegExp(normalized + "$") } },
    ],
  }).populate('zone');

  if (!deliveryPartner) {
    return { needsRegistration: true, phone };
  }

  if (deliveryPartner.isActive === false) {
    throw new AuthError("Your account has been deactivated by admin. Please contact support.");
  }
  if (deliveryPartner.identityId) {
    const ident = await BuddyIdentity.findById(deliveryPartner.identityId).select("isActive").lean();
    if (ident && ident.isActive === false) {
      throw new AuthError("Your account has been deactivated by admin. Please contact support.");
    }
  }

  // Update FCM token if provided - CRITICAL: do this BEFORE returning pendingApproval
  // so we can notify them when approved.
  if (fcmToken) {
    let isModified = false;
    if (platform === "mobile") {
      if (!deliveryPartner.fcmTokenMobile) deliveryPartner.fcmTokenMobile = [];
      if (!deliveryPartner.fcmTokenMobile.includes(fcmToken)) {
        deliveryPartner.fcmTokenMobile.push(fcmToken);
        isModified = true;
      }
    } else {
      if (!deliveryPartner.fcmTokens) deliveryPartner.fcmTokens = [];
      if (!deliveryPartner.fcmTokens.includes(fcmToken)) {
        deliveryPartner.fcmTokens.push(fcmToken);
        isModified = true;
      }
    }
    if (isModified) {
      await deliveryPartner.save();
    }
  }

  if (deliveryPartner.status && deliveryPartner.status !== "approved") {
    const isRejected = deliveryPartner.status === "rejected";
    return {
      pendingApproval: true,
      isRejected,
      rejectionReason: isRejected ? deliveryPartner.rejectionReason : null,
      message:
        isRejected
          ? (deliveryPartner.rejectionReason 
              ? `Your account was rejected: ${deliveryPartner.rejectionReason}`
              : "Your delivery account was not approved. Please contact support.")
          : "Your account is pending admin verification. You will be notified once approved.",
    };
  }

  // The unified-auth endpoints (driver onboarding, driver mode, etc.) require a token
  // carrying identityId. This legacy login never touched BuddyIdentity, so a driver who
  // only ever logged in here had no identityId and 401'd on every unified endpoint.
  // Link (or create) the BuddyIdentity by phone, the same key the unified flow uses.
  const phoneLast10 = normalizePhone(deliveryPartner.phone) || normalized;
  const identity = await BuddyIdentity.findOneAndUpdate(
    { phone: phoneLast10 },
    {
      $setOnInsert: {
        phone: phoneLast10,
        countryCode: "+91",
        isVerified: true,
        name: deliveryPartner.name || "",
        onboardingComplete: true,
        onboardingStep: "done",
      },
      $addToSet: { roles: "DRIVER" },
      $set: {
        lastLoginAt: new Date(),
        "identityRefs.foodPartnerId": deliveryPartner._id,
      },
    },
    { new: true, upsert: true, setDefaultsOnInsert: true },
  );
  if (!deliveryPartner.identityId) {
    deliveryPartner.identityId = identity._id;
    await deliveryPartner.save();
  }

  const serviceStatuses = identity.serviceStatuses || {};
  const capabilities = {
    food: serviceStatuses?.food?.status && serviceStatuses.food.status !== "not_enabled"
      ? serviceStatuses.food.status
      : (deliveryPartner.status || "approved"),
    quickCommerce: serviceStatuses?.quickCommerce?.status || "not_enabled",
    taxi: serviceStatuses?.taxi?.status || (deliveryPartner.taxiApproved ? "approved" : "not_enabled"),
  };

  const payload = {
    userId: deliveryPartner._id.toString(),
    role: ROLES.DELIVERY_PARTNER,
    identityId: String(identity._id),
    sub: String(identity._id),
    capabilities,
  };
  const accessToken = signAccessToken(payload);
  const refreshToken = signRefreshToken(payload);
  const ttlMs = ms(config.jwtRefreshExpiresIn || "30d");
  const expiresAt = new Date(Date.now() + ttlMs);

  await FoodRefreshToken.create({
    userId: deliveryPartner._id,
    token: refreshToken,
    expiresAt,
  });

  return {
    token: accessToken,
    accessToken,
    refreshToken,
    user: sanitizeDeliveryForAuthResponse(
      deliveryPartner?.toObject?.() || deliveryPartner,
    ),
    capabilities,
    services: Array.isArray(identity.onboardingServices) && identity.onboardingServices.length > 0
      ? identity.onboardingServices
      : ["food"],
    onboardingComplete: Boolean(identity.onboardingComplete),
    onboardingServices: Array.isArray(identity.onboardingServices) ? identity.onboardingServices : [],
    serviceStatuses,
    needsOnboarding: false,
    needsRegistration: false,
  };
};

export const logout = async (refreshToken, fcmToken, platform) => {
  if (!refreshToken) {
    throw new ValidationError("Refresh token is required");
  }

  // 1. Remove specific FCM token from ALL collections if provided
  if (fcmToken) {
    console.log(`[FCM-Logout] Starting logout-driven token removal: platform=${platform}, tokenPreview=${fcmToken?.slice(0, 10)}...`);
    
    // We try to remove the token from all 4 possible models regardless of the user ID, 
    // ensuring no stale connections are left across any role or app the user was logged into.
    const field = platform === "mobile" ? "fcmTokenMobile" : "fcmTokens";
    const models = [FoodUser, FoodRestaurant, FoodDeliveryPartner, Admin, Seller];
    
    try {
      await Promise.all(
        models.map((model) =>
          model.updateMany(
            { [field]: fcmToken },
            { $pull: { [field]: fcmToken } },
          ),
        ),
      );
      console.log("[FCM-Logout] Token removed from all collections successfully");
    } catch (err) {
      logger.warn({ err }, "Failed to remove FCM token from all collections during logout");
    }
  }

  // 2. Invalidate the refresh token (standard logout procedure)
  const deleted = await FoodRefreshToken.deleteOne({ token: refreshToken });
  return { invalidated: deleted.deletedCount > 0 };
};

export const getProfile = async (userId, role) => {
  if (!userId || !role) {
    throw new AuthError("Invalid token payload");
  }
  let profile = null;
  const id = userId;

  switch (role) {
    case ROLES.USER:
      profile = await FoodUser.findById(id).lean();
      break;
    case ROLES.ADMIN:
      profile = await Admin.findById(id).select("-password").lean();
      if (profile) profile.role = ROLES.ADMIN;
      break;
    case ROLES.RESTAURANT:
      {
        const doc = await FoodRestaurant.findById(id).lean();
        if (!doc) break;

        const location =
          doc.addressLine1 ||
          doc.addressLine2 ||
          doc.area ||
          doc.city ||
          doc.state ||
          doc.pincode ||
          doc.landmark
            ? {
                addressLine1: doc.addressLine1 || "",
                addressLine2: doc.addressLine2 || "",
                area: doc.area || "",
                city: doc.city || "",
                state: doc.state || "",
                pincode: doc.pincode || "",
                landmark: doc.landmark || "",
              }
            : null;

        const menuImages = Array.isArray(doc.menuImages)
          ? doc.menuImages
              .map((m) => (m && (typeof m === "string" ? m : m.url)) || null)
              .filter(Boolean)
              .map((url) => ({ url, publicId: null }))
          : [];

        profile = {
          id: doc._id,
          _id: doc._id,
          // Frontend expects "name" and "location" for restaurant screens.
          name: doc.restaurantName || "",
          restaurantName: doc.restaurantName || "",
          cuisines: Array.isArray(doc.cuisines) ? doc.cuisines : [],
          location,
          ownerName: doc.ownerName || "",
          ownerEmail: doc.ownerEmail || "",
          ownerPhone: doc.ownerPhone || "",
          primaryContactNumber: doc.primaryContactNumber || "",
          profileImage: doc.profileImage ? { url: doc.profileImage } : null,
          menuImages,
          coverImages: [],
          openingTime: doc.openingTime || null,
          closingTime: doc.closingTime || null,
          openDays: Array.isArray(doc.openDays) ? doc.openDays : [],
          status: doc.status || null,
          createdAt: doc.createdAt,
          updatedAt: doc.updatedAt,
          // These fields may not exist yet in DB, keep stable defaults for UI.
          rating: typeof doc.rating === "number" ? doc.rating : 0,
          totalRatings:
            typeof doc.totalRatings === "number" ? doc.totalRatings : 0,
        };
      }
      break;
    case ROLES.DELIVERY_PARTNER:
    case ROLES.DRIVER: {
      // Unified BuddyIdentity issues role=DRIVER; legacy food OTP used DELIVERY_PARTNER.
      // Both resolve against FoodDeliveryPartner (JWT userId is partner._id when onboarded).
      const partner = await FoodDeliveryPartner.findById(id).populate('zone').lean();
      if (!partner) break;
      const deliveryId = partner._id
        ? `DP-${partner._id.toString().slice(-8).toUpperCase()}`
        : null;
      profile = {
        ...partner,
        email: partner.email || null,
        deliveryId,
        status: partner.status === "rejected" ? "blocked" : partner.status,
        profileImage: partner.profilePhoto
          ? { url: partner.profilePhoto }
          : null,
        documents: {
          aadhar:
            partner.aadharPhoto || partner.aadharNumber
              ? {
                  number: partner.aadharNumber || null,
                  document: partner.aadharPhoto || null,
                }
              : null,
          pan:
            partner.panPhoto || partner.panNumber
              ? {
                  number: partner.panNumber || null,
                  document: partner.panPhoto || null,
                }
              : null,
          drivingLicense: partner.drivingLicensePhoto || partner.drivingLicenseNumber
            ? {
                number: partner.drivingLicenseNumber || null,
                document: partner.drivingLicensePhoto || null,
              }
            : null,
          bankDetails:
            partner.bankAccountHolderName ||
            partner.bankAccountNumber ||
            partner.bankIfscCode ||
            partner.bankName ||
            partner.upiId ||
            partner.upiQrCode
              ? {
                  accountHolderName: partner.bankAccountHolderName || null,
                  accountNumber: partner.bankAccountNumber || null,
                  ifscCode: partner.bankIfscCode || null,
                  bankName: partner.bankName || null,
                  upiId: partner.upiId || null,
                  upiQrCode: partner.upiQrCode || null,
                }
              : null,
        },
        location:
          partner.address || partner.city || partner.state
            ? {
                addressLine1: partner.address,
                city: partner.city,
                state: partner.state,
              }
            : null,
        vehicle:
          partner.vehicleType || partner.vehicleName || partner.vehicleNumber
            ? {
                type: partner.vehicleType,
                brand: partner.vehicleName,
                model: partner.vehicleName,
                number: partner.vehicleNumber,
              }
            : null,
      };
      break;
    }
    default:
      throw new AuthError("Unknown role");
  }

  if (!profile) {
    throw new AuthError("Profile not found");
  }
  return { user: profile };
};

// Every vertical an admin can be given access to. Saving a profile used to cut this list down to
// ["food"], silently removing Quick Commerce / Taxi access from the main admin.
const ADMIN_SERVICES_ALLOWED = ["food", "quickCommerce", "taxi"];

/** Update admin profile (name, email, phone, profileImage). Only for ADMIN role. */
export const updateAdminProfile = async (userId, body) => {
  if (!userId) {
    throw new AuthError("Invalid token payload");
  }
  const admin = await Admin.findById(userId);
  if (!admin) {
    throw new AuthError("Profile not found");
  }
  if (body.name !== undefined) admin.name = String(body.name || "").trim();
  if (body.email !== undefined) {
    const normalizedEmail = String(body.email || "")
      .trim()
      .toLowerCase();
    if (!normalizedEmail) {
      throw new ValidationError("Email is required");
    }
    if (normalizedEmail !== admin.email) {
      const duplicateAdmin = await Admin.findOne({
        _id: { $ne: admin._id },
        email: normalizedEmail,
      })
        .select("_id")
        .lean();
      if (duplicateAdmin) {
        throw new ValidationError("Email is already in use");
      }
    }
    admin.email = normalizedEmail;
  }
  if (body.phone !== undefined) admin.phone = String(body.phone || "").trim();
  if (body.profileImage !== undefined)
    admin.profileImage = String(body.profileImage || "").trim();
  // Normalize servicesAccess so legacy values (e.g. 'zomato') don't fail schema validation on save
  if (Array.isArray(admin.servicesAccess)) {
    const valid = admin.servicesAccess.filter((s) =>
      ADMIN_SERVICES_ALLOWED.includes(s),
    );
    admin.servicesAccess = valid.length ? valid : ["food"];
  } else {
    admin.servicesAccess = ["food"];
  }
  await admin.save();
  const profile = admin.toObject();
  delete profile.password;
  return { user: profile };
};

/** Change admin password. Only for ADMIN role. */
export const changeAdminPassword = async (
  userId,
  currentPassword,
  newPassword,
) => {
  if (!userId) {
    throw new AuthError("Invalid token payload");
  }
  const admin = await Admin.findById(userId).select("+password");
  if (!admin) {
    throw new AuthError("Profile not found");
  }
  const isMatch = await admin.comparePassword(currentPassword);
  if (!isMatch) {
    throw new AuthError("Current password is incorrect");
  }
  if (!newPassword || String(newPassword).length < 6) {
    throw new ValidationError("New password must be at least 6 characters");
  }
  admin.password = newPassword;
  await admin.save();

  try {
    const { notifyAdminsSafely } = await import("../../core/notifications/firebase.service.js");
    void notifyAdminsSafely({
      title: "Security Alert: Password Changed 🔐",
      body: `The password for admin account ${admin.email} has been changed. If this was not you, please contact support immediately.`,
      data: {
        type: "security_alert",
        subType: "password_change",
        email: admin.email
      }
    });
  } catch (e) {
    console.error("Failed to notify admins of password change:", e);
  }

  return { success: true };
};

/** Admin forgot password: request OTP. Only accepts email that is registered as admin. */
export const requestAdminForgotPasswordOtp = async (email) => {
  const normalizedEmail = String(email || "")
    .trim()
    .toLowerCase();
  if (!normalizedEmail) {
    throw new ValidationError("Email is required");
  }

  const genericReply = {
    success: true,
    message: "If this email is registered, you will receive an OTP shortly.",
  };
  const admin = await Admin.findOne({ email: normalizedEmail });
  if (!admin) return genericReply;

  // A live code that has already taken guesses is not replaced (that would hand out fresh guesses).
  const live = await AdminResetOtp.findOne({ email: normalizedEmail });
  if (live && live.expiresAt > new Date() && (live.attempts || 0) >= 3) return genericReply;

  const otp = config.useDefaultOtp
    ? "123456"
    : String(crypto.randomInt(100000, 999999));
  const ttlMs = (config.otpExpiryMinutes || 10) * 60 * 1000;
  const expiresAt = new Date(Date.now() + ttlMs);

  await AdminResetOtp.findOneAndUpdate(
    { email: normalizedEmail },
    { otp, expiresAt, attempts: 0 },
    { upsert: true, new: true },
  );

  if (config.useDefaultOtp) {
    logger.info(`Admin reset OTP for ${normalizedEmail}: ${otp}`);
  }

  const sent = await sendAdminResetOtpEmail(normalizedEmail, otp);
  if (!sent && !config.useDefaultOtp) {
    logger.warn(
      `Admin OTP not sent by email to ${normalizedEmail}; check SMTP config.`,
    );
  }

  return {
    success: true,
    message: "If this email is registered, you will receive an OTP shortly.",
  };
};

/** Admin forgot password: verify OTP and set new password in one call. */
export const resetAdminPasswordWithOtp = async (email, otp, newPassword) => {
  const normalizedEmail = String(email || "")
    .trim()
    .toLowerCase();
  const otpStr = String(otp || "").replace(/\D/g, "");
  if (!normalizedEmail || !otpStr) {
    throw new ValidationError("Email and OTP are required");
  }
  if (!newPassword || String(newPassword).length < 6) {
    throw new ValidationError("New password must be at least 6 characters");
  }

  const record = await AdminResetOtp.findOne({ email: normalizedEmail });
  if (!record) {
    throw new AuthError("OTP not found or expired. Please request a new code.");
  }
  if (record.expiresAt < new Date()) {
    await record.deleteOne();
    throw new AuthError("OTP has expired. Please request a new code.");
  }
  if (record.attempts >= (config.otpMaxAttempts || 5)) {
    throw new AuthError("Too many attempts. Please request a new code.");
  }
  record.attempts += 1;
  if (record.otp !== otpStr) {
    await record.save();
    throw new AuthError("Invalid OTP.");
  }

  const admin = await Admin.findOne({ email: normalizedEmail });
  if (!admin) {
    await record.deleteOne();
    throw new AuthError("Account not found.");
  }

  admin.password = newPassword;
  await admin.save();
  await record.deleteOne();

  try {
    const { notifyAdminsSafely } = await import("../../core/notifications/firebase.service.js");
    void notifyAdminsSafely({
      title: "Security Alert: Password Reset Successful 🔐",
      body: `The password for admin account ${admin.email} has been reset via OTP.`,
      data: {
        type: "security_alert",
        subType: "password_reset",
        email: admin.email
      }
    });
  } catch (e) {
    console.error("Failed to notify admins of password reset:", e);
  }

  return { success: true, message: "Password reset successfully." };
};

export const refreshAccessToken = async (token) => {
  if (!token) {
    throw new ValidationError("Refresh token is required");
  }

  const stored = await FoodRefreshToken.findOne({ token }).lean();
  if (!stored) {
    throw new AuthError("Invalid refresh token");
  }

  const jwt = await import("jsonwebtoken");
  let payload;
  try {
    payload = jwt.default.verify(token, config.jwtRefreshSecret, { algorithms: ["HS256"] });
  } catch {
    throw new AuthError("Invalid refresh token");
  }

  // If deactivated user, do not issue fresh access tokens (forces logout on client)
  if (payload?.role === "USER") {
    const u = await FoodUser.findById(payload.userId).select("isActive").lean();
    if (!u || u.isActive === false) {
      throw new AuthError("User account is deactivated");
    }
  }

  if (payload?.role === "ADMIN") {
    const a = await Admin.findById(payload.userId).select("isActive active status").lean();
    if (!a || a.isActive === false || a.active === false || String(a.status || "").toLowerCase() === "inactive") {
      throw new AuthError("Admin account is inactive");
    }
  }

  if (payload?.role === "RESTAURANT") {
    const r = await FoodRestaurant.findById(payload.userId)
      .select("status isActive rejectionReason bannedAt")
      .lean();
    if (!r || isRestaurantBanned(r)) {
      throw new AuthError("Restaurant account has been deactivated or banned");
    }
  }

  if (payload?.role === "DELIVERY_PARTNER" || payload?.role === "DRIVER") {
    if (payload.identityId) {
      const idDoc = await BuddyIdentity.findById(payload.identityId).select("isActive").lean();
      if (!idDoc || idDoc.isActive === false) {
        throw new AuthError("Your account has been deactivated by admin. Please contact support.");
      }
    }
    const partnerDoc = await FoodDeliveryPartner.findById(payload.userId).select("isActive").lean();
    if (partnerDoc && partnerDoc.isActive === false) {
      throw new AuthError("Your account has been deactivated by admin. Please contact support.");
    }
  }

  // Replace a registration-time driver id with the delivery-partner id in the new tokens.
  payload = await healDriverClaims(payload);

  const tokenPayload = {
    userId: String(payload.userId || payload.sub || payload.identityId),
    role: payload.role,
    ...(payload.identityId ? { identityId: String(payload.identityId) } : {}),
    ...(payload.sub ? { sub: String(payload.sub) } : {}),
    ...(payload.capabilities ? { capabilities: payload.capabilities } : {}),
    ...(payload.phone ? { phone: payload.phone } : {}),
    ...(payload.familyId ? { familyId: payload.familyId } : {}),
  };

  const newAccessToken = signAccessToken(tokenPayload);
  const newRefreshToken = signRefreshToken(tokenPayload);

  // Extend expiration in MongoDB (sliding window)
  const ttlMs = ms(config.jwtRefreshExpiresIn || "30d");
  const expiresAt = new Date(Date.now() + ttlMs);

  await FoodRefreshToken.updateOne(
    { _id: stored._id },
    { $set: { expiresAt } }
  ).catch(() => {});

  if (newRefreshToken !== token) {
    try {
      await FoodRefreshToken.create({
        userId: payload.role === "DRIVER" ? tokenPayload.userId : stored.userId,
        token: newRefreshToken,
        expiresAt,
        device: stored.device || null,
        ipAddress: stored.ipAddress || null,
      });
    } catch (_) {
      // Ignore if already created
    }
  }

  return { accessToken: newAccessToken, refreshToken: newRefreshToken };
};
