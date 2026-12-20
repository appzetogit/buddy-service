import React, { useEffect, useMemo, useState } from 'react';
import { GoogleMap, MarkerF } from '@react-google-maps/api';
import {
  ArrowLeft,
  Calendar,
  CircleUserRound,
  ChevronRight,
  Download,
  Eye,
  PencilLine,
  Mail,
  MapPin,
  Phone,
  CheckCircle2,
} from 'lucide-react';
import { useLocation, useNavigate, useParams } from '@taxi/shared/router';
import { adminService } from '../../services/adminService';
import { uploadService } from '../../../../shared/services/uploadService';
import { DELHI_CENTER, HAS_VALID_GOOGLE_MAPS_KEY, useBaseGoogleMapsLoader } from '../../utils/googleMaps';
import BikeIcon from '@taxi/assets/icons/bike.png';
import CarIcon from '@taxi/assets/icons/car.png';
import AutoIcon from '@taxi/assets/icons/auto.png';
import TruckIcon from '@taxi/assets/icons/truck.png';
import EhcvIcon from '@taxi/assets/icons/ehcv.png';
import HcvIcon from '@taxi/assets/icons/hcv.png';
import LcvIcon from '@taxi/assets/icons/LCV.png';
import McvIcon from '@taxi/assets/icons/mcv.png';
import LuxuryIcon from '@taxi/assets/icons/Luxury.png';
import PremiumIcon from '@taxi/assets/icons/Premium.png';
import SuvIcon from '@taxi/assets/icons/SUV.png';
import { TAXI_API_BASE, BACKEND_ORIGIN, getAdminToken } from '@taxi/shared/api/session';
import VerificationChecklist from "@shared/components/VerificationChecklist"

const mapContainerStyle = { width: '100%', height: '100%' };

const getMapIconForVehicle = (iconType = '') => {
  const raw = String(iconType || '').trim();
  if (/^(https?:|data:image\/|blob:|\/uploads\/|\/images\/|\/[^/])/.test(raw)) {
    return raw;
  }

  const value = raw.toLowerCase();

  if (value.includes('bike')) return BikeIcon;
  if (value.includes('auto')) return AutoIcon;
  if (value.includes('ehc')) return EhcvIcon;
  if (value.includes('hcv')) return HcvIcon;
  if (value.includes('lcv')) return LcvIcon;
  if (value.includes('mcv')) return McvIcon;
  if (value.includes('truck')) return TruckIcon;
  if (value.includes('lux')) return LuxuryIcon;
  if (value.includes('premium')) return PremiumIcon;
  if (value.includes('suv')) return SuvIcon;

  return CarIcon;
};

const getDocumentImages = (doc = {}) => {
  const rawImages = Array.isArray(doc?.images) && doc.images.length
    ? doc.images
    : [
        doc?.imageUrl,
        doc?.previewUrl,
        doc?.secureUrl,
        doc?.image,
        doc?.url,
        doc?.fileUrl,
        doc?.document,
        doc?.file,
      ];

  return [...new Set(rawImages.filter(Boolean).map((value) => String(value).trim()))];
};

const getDocumentReviewStatus = (doc = {}) =>
  String(
    doc?.status ??
    doc?.verificationStatus ??
    doc?.approvalStatus ??
    doc?.reviewStatus ??
    '',
  ).trim().toLowerCase();

const getDocumentReason = (doc = {}) =>
  String(
    doc?.comment ??
    doc?.remarks ??
    doc?.reason ??
    doc?.admin_comment ??
    doc?.rejection_reason ??
    '',
  ).trim();

const getDocumentProviderVerificationStatus = (doc = {}) => {
  const explicit = String(doc?.verificationStatus ?? '').trim().toLowerCase();
  if (explicit) {
    return explicit;
  }

  if (doc?.verificationResponse || doc?.verificationReferenceId || doc?.verifiedAt) {
    return 'verified';
  }

  return 'not_started';
};

const toSentenceCase = (str) => {
  if (!str) return '';
  const lower = String(str).toLowerCase().replace(/_/g, ' ');
  return lower.charAt(0).toUpperCase() + lower.slice(1);
};

const toTitleCase = (str) => {
  if (!str) return '';
  return String(str)
    .toLowerCase()
    .split(/[\s_]+/)
    .map(word => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
};

const getDocumentProviderVerificationMessage = (doc = {}) =>
  String(
    doc?.verificationMessage ??
    doc?.msg ??
    doc?.providerMessage ??
    '',
  ).trim();

const getDocumentVerificationType = (doc = {}, fallbackKey = '') => {
  const explicitType = String(doc?.verificationType ?? doc?.verification_type ?? '').trim().toLowerCase();
  if (['driving_license', 'pan', 'gstin', 'rc', 'bank_account'].includes(explicitType)) {
    return explicitType;
  }

  // The admin configured this document type and said it needs no external
  // check, so stop here. Guessing from the key below is only for documents
  // with no configured type, and it reads the storage key rather than the
  // document: the insurance paper is stored under `panCard`, which made the
  // page announce "PAN Verify" over a photo of an insurance certificate.
  if (doc?.hasTemplate) {
    return 'none';
  }

  const haystack = [
    doc?.sourceKey,
    fallbackKey,
    doc?.key,
    doc?.documentKey,
    doc?.type,
    doc?.name,
    doc?.label,
    doc?.identify_number_key,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  if (/\bdriving[_\s-]*license\b|\bdl\b|\blicense\b/.test(haystack)) return 'driving_license';
  if (/\bpan\b|\bpancard\b|\bpan[_\s-]*card\b/.test(haystack)) return 'pan';
  if (/\bgst\b|\bgstin\b/.test(haystack)) return 'gstin';
  if (/\brc\b|\bvehicle[_\s-]*rc\b|\bregistration certificate\b/.test(haystack)) return 'rc';
  if (/\bbank\b|\baccount\b|\bifsc\b/.test(haystack)) return 'bank_account';
  return 'none';
};

const getDocumentVerificationLabel = (type = 'none', fallbackName = 'Document') => {
  if (type === 'pan') return 'PAN Verify';
  if (type === 'bank_account') return 'Bank Verify';
  if (type === 'driving_license') return 'DL Verify';
  if (type === 'rc') return 'RC Verify';
  if (type === 'gstin') return 'GSTIN Verify';
  return fallbackName || 'Document';
};

const toDisplayValue = (value) => {
  if (value === null || value === undefined) return '';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  return String(value).trim();
};

const normalizeCheckStatus = (value) => {
  if (typeof value === 'boolean') {
    return value ? 'pass' : 'fail';
  }

  const normalized = String(value || '').trim().toLowerCase();
  if (!normalized) return 'unknown';
  if (['yes', 'true', 'active', 'valid', 'commercial', 'transport', 'available', 'present'].includes(normalized)) {
    return 'pass';
  }
  if (['no', 'false', 'expired', 'invalid', 'private', 'non transport', 'non-transport', 'missing', 'unavailable'].includes(normalized)) {
    return 'fail';
  }
  return 'unknown';
};

const getCheckTone = (status = 'unknown') => {
  if (status === 'pass') return 'border-emerald-200 bg-emerald-50 text-emerald-700';
  if (status === 'fail') return 'border-rose-200 bg-rose-50 text-rose-700';
  return 'border-slate-200 bg-slate-50 text-slate-600';
};

const getDocumentVerificationFacts = (doc = {}) => {
  const verificationType = getDocumentVerificationType(doc, doc?.sourceKey);
  const response = doc?.verificationResponse || {};
  const result = response?.cardData?.result || {};
  const sourceOutput = result?.source_output || {};
  const bankAccountDetails = response?.cardData?.response?.account_details || {};

  if (verificationType === 'pan') {
    return [
      { label: 'PAN Number', value: doc.identify_number || result?.pan || '' },
      { label: 'Verified Name', value: result?.name || result?.registered_name || doc?.verifiedName || '' },
      { label: 'PAN Status', value: result?.status || doc?.panValid || '' },
      { label: 'Name Validated', value: result?.name_validated || '' },
    ].filter((item) => toDisplayValue(item.value));
  }

  if (verificationType === 'bank_account') {
    return [
      { label: 'Account Number', value: doc.identify_number || '' },
      { label: 'IFSC', value: doc?.ifsc || '' },
      { label: 'Verified Name', value: bankAccountDetails?.beneficiary_name || doc?.verifiedName || '' },
      { label: 'Bank', value: bankAccountDetails?.bank_name || doc?.verifiedBankName || '' },
      { label: 'Branch', value: bankAccountDetails?.branch_name || doc?.verifiedBranchName || '' },
    ].filter((item) => toDisplayValue(item.value));
  }

  if (verificationType === 'driving_license') {
    return [
      { label: 'License Number', value: doc.identify_number || '' },
      { label: 'Verified Name', value: sourceOutput?.name || doc?.verifiedName || '' },
      { label: 'DL Status', value: sourceOutput?.dl_status || doc?.dlStatus || '' },
      { label: 'DOB', value: sourceOutput?.dob || doc?.verifiedDob || doc?.birthDate || '' },
      { label: 'Issuing RTO', value: sourceOutput?.issuing_rto_name || doc?.issuingRtoName || '' },
    ].filter((item) => toDisplayValue(item.value));
  }

  if (verificationType === 'rc') {
    return [
      { label: 'RC Number', value: doc.identify_number || '' },
      { label: 'Owner Name', value: result?.owner_name || doc?.verifiedName || '' },
      { label: 'RC Status', value: result?.status || doc?.rcStatus || '' },
      { label: 'Vehicle Model', value: result?.model || doc?.vehicleModel || '' },
      { label: 'Manufacturer', value: result?.vehicle_manufacturer_name || doc?.vehicleManufacturer || '' },
      { label: 'Registration Date', value: result?.reg_date || doc?.vehicleRegistrationDate || '' },
    ].filter((item) => toDisplayValue(item.value));
  }

  return [];
};

const getRcVerificationChecks = (doc = {}) => {
  const verificationType = getDocumentVerificationType(doc, doc?.sourceKey);
  if (verificationType !== 'rc') {
    return [];
  }

  const response = doc?.verificationResponse || {};
  const result = response?.cardData?.result || {};
  const seatCapacity = result?.seat_capacity ?? result?.seating_capacity ?? result?.seating_cap ?? result?.no_of_seat ?? result?.seat ?? '';
  const insuranceUpto = result?.vehicle_insurance_upto ?? result?.insurance_upto ?? result?.insurance_expiry ?? doc?.vehicleInsuranceUpto ?? '';
  const puccUpto = result?.pucc_upto ?? result?.puc_upto ?? result?.pollution_upto ?? result?.vehicle_pucc_upto ?? '';
  const commercialValue =
    result?.commercial_vehicle ??
    result?.is_commercial ??
    result?.commercial ??
    result?.vehicle_type ??
    result?.vehicle_category ??
    result?.registration_type ??
    result?.class ??
    '';

  return [
    {
      label: 'Seat Capacity Check',
      value: seatCapacity,
      status: toDisplayValue(seatCapacity) ? 'pass' : 'unknown',
    },
    {
      label: 'Insurance Check',
      value: insuranceUpto,
      status: normalizeCheckStatus(result?.insurance_status || insuranceUpto),
    },
    {
      label: 'PUCC Check',
      value: puccUpto,
      status: normalizeCheckStatus(result?.pucc_status || result?.puc_status || puccUpto),
    },
    {
      label: 'Commercial Vehicle Check',
      value: commercialValue,
      status: normalizeCheckStatus(commercialValue),
    },
  ];
};

const getProviderStatusTone = (status = '') => {
  const normalized = String(status || '').trim().toLowerCase();
  if (['verified', 'success', 'approved', 'completed'].includes(normalized)) {
    return 'bg-sky-100 text-sky-800';
  }
  if (['failed', 'invalid', 'rejected', 'declined'].includes(normalized)) {
    return 'bg-rose-100 text-rose-800';
  }
  if (['pending', 'processing', 'queued'].includes(normalized)) {
    return 'bg-green-100 text-green-800';
  }
  return 'bg-slate-100 text-slate-600';
};

const toTimestamp = (value) => {
  if (!value) return 0;
  const time = new Date(value).getTime();
  return Number.isFinite(time) ? time : 0;
};

const formatDateTime = (value) => {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return String(value);
  }

  return date.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

const humanizeDocumentKey = (value = '') =>
  String(value || '')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .trim();

const formatServiceCategories = (value) => {
  const rawValues = Array.isArray(value)
    ? value
    : typeof value === 'string'
      ? value.split(',')
      : [];

  const normalized = [...new Set(
    rawValues
      .map((item) => String(item || '').trim().toLowerCase())
      .filter(Boolean),
  )];

  if (!normalized.length) {
    return 'Not set';
  }

  return normalized
    .map((item) => item.charAt(0).toUpperCase() + item.slice(1))
    .join(', ');
};

const getDocumentFileNames = (doc = {}, imageUrls = []) => {
  const rawNames = [];

  if (Array.isArray(doc?.fileNames)) {
    rawNames.push(...doc.fileNames);
  }

  rawNames.push(
    doc?.fileName,
    doc?.filename,
    doc?.originalFilename,
    doc?.originalName,
  );

  imageUrls.forEach((url, index) => {
    try {
      const pathname = new URL(url).pathname;
      const lastSegment = pathname.split('/').filter(Boolean).pop() || '';
      if (lastSegment) {
        rawNames.push(decodeURIComponent(lastSegment));
      }
    } catch {
      const lastSegment = String(url).split('/').filter(Boolean).pop() || '';
      if (lastSegment) {
        rawNames.push(lastSegment);
      }
    }

    if (!rawNames[index]) {
      rawNames.push(`document-${index + 1}`);
    }
  });

  const normalizedNames = [...new Set(rawNames.filter(Boolean).map((value) => String(value).trim()))];

  if (normalizedNames.length > 0) {
    return normalizedNames;
  }

  return [doc?.fileName, doc?.filename, doc?.originalFilename, doc?.originalName, doc?.name, doc?.label]
    .filter(Boolean)
    .map((value) => String(value).trim())
    .filter(Boolean)
    .slice(0, 1);
};

const normalizeDocumentEntry = (doc = {}, fallbackKey = '') => {
  if (typeof doc === 'string') {
    return {
      sourceKey: fallbackKey,
      name: fallbackKey || 'Document',
      fileNames: getDocumentFileNames({}, [doc]),
      identify_number: '',
      expiry_date: '',
      status: '',
      comment: '',
      images: [doc].filter(Boolean),
    };
  }

  const images = getDocumentImages(doc);
  const fileNames = getDocumentFileNames(doc, images);

  return {
    sourceKey: doc?.key || doc?.documentKey || doc?.type || fallbackKey || doc?.name || '',
    // What the admin calls this document type, when the backend matched it to
    // one. Preferred over the storage key everywhere it is shown.
    label: doc?.label || '',
    hasTemplate: Boolean(doc?.hasTemplate),
    name:
      doc?.label ||
      doc?.name ||
      humanizeDocumentKey(doc?.key || doc?.documentKey || doc?.type || fallbackKey) ||
      doc?.fileName ||
      'Document',
    fileNames,
    identify_number: doc?.identify_number ?? doc?.identifyNumber ?? doc?.number ?? doc?.id_number ?? '',
    expiry_date: doc?.expiry_date ?? doc?.expiryDate ?? doc?.expiry ?? '',
    status: getDocumentReviewStatus(doc),
    comment: getDocumentReason(doc),
    providerStatus: getDocumentProviderVerificationStatus(doc),
    providerMessage: getDocumentProviderVerificationMessage(doc),
    verificationReferenceId: String(doc?.verificationReferenceId ?? doc?.reference_id ?? '').trim(),
    verificationResponse: doc?.verificationResponse ?? null,
    verifiedAt: doc?.verifiedAt ?? null,
    images,
    uploadedAt: doc?.uploadedAt ?? doc?.updatedAt ?? doc?.createdAt ?? null,
    reviewedAt: doc?.reviewedAt ?? null,
    reverificationRequestedAt: doc?.reverificationRequestedAt ?? null,
  };
};

const DriverDetails = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { id } = useParams();
  const [activeTab, setActiveTab] = useState('Driver Profile');
  const [profile, setProfile] = useState(null);
  const [upiActionBusy, setUpiActionBusy] = useState(false);
  const [upiEditing, setUpiEditing] = useState(false);
  const [upiIdDraft, setUpiIdDraft] = useState('');
  const [qrDraft, setQrDraft] = useState(''); // data URL of a newly picked QR
  const [walletForm, setWalletForm] = useState({ amount: '', operation: 'set', description: '', isSubmitting: false });
  const [walletHistory, setWalletHistory] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState('');
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [documentActionKey, setDocumentActionKey] = useState('');
  // The document card being edited, and its unsaved values. Only one card is
  // open at a time so a save can never carry another card's draft with it.
  const [editingDocKey, setEditingDocKey] = useState('');
  const [docDraft, setDocDraft] = useState({ identify_number: '', expiry_date: '', image: '', fileName: '' });

  const startEditingDocument = (doc) => {
    const expiry = String(doc.expiry_date || '');
    setEditingDocKey(doc.sourceKey);
    setDocDraft({
      identify_number: doc.identify_number || '',
      // A date input only takes YYYY-MM-DD; anything else starts blank rather
      // than showing a value the input would silently drop.
      expiry_date: /^\d{4}-\d{2}-\d{2}/.test(expiry) ? expiry.slice(0, 10) : '',
      image: '',
      fileName: '',
    });
  };

  const pickReplacementDocument = (file) => {
    if (!file) return;
    if (!file.type.startsWith('image/') && file.type !== 'application/pdf') {
      window.alert('Only an image or a PDF can be uploaded as a document.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => setDocDraft((draft) => ({ ...draft, image: reader.result, fileName: file.name }));
    reader.onerror = () => window.alert('Could not read that file.');
    reader.readAsDataURL(file);
  };

  /// Saves the admin's corrections to one document. The review status is left
  /// as it was: fixing a typo in a number is not an approval or a rejection.
  const saveDocumentEdit = async (doc) => {
    if (!doc.sourceKey) return;

    try {
      setDocumentActionKey(`${doc.sourceKey}:edit`);
      const existing = profile?.documents?.[doc.sourceKey] || {};
      let images = doc.images || existing.images || [];
      let fileNames = doc.fileNames || existing.fileNames || [];

      if (docDraft.image) {
        const uploaded = await uploadService.uploadImage(docDraft.image, 'driver-documents');
        const url = uploaded?.url || uploaded?.data?.url || uploaded?.secureUrl;
        if (!url) throw new Error('Upload finished but returned no file link');
        images = [url];
        fileNames = [docDraft.fileName || doc.name || doc.sourceKey];
      }

      const token = getAdminToken();
      const nextDocuments = {
        ...(profile?.documents || {}),
        [doc.sourceKey]: {
          ...existing,
          key: doc.sourceKey,
          name: doc.name,
          status: existing.status || doc.status || 'pending',
          fileName: fileNames[0] || doc.name || doc.sourceKey,
          previewUrl: images[0] || existing.previewUrl || '',
          secureUrl: images[0] || existing.secureUrl || '',
          images,
          fileNames,
          identify_number: String(docDraft.identify_number || '').trim(),
          expiry_date: docDraft.expiry_date || '',
          ...(docDraft.image ? { uploadedAt: new Date().toISOString() } : {}),
        },
      };

      const response = await fetch(
        `${TAXI_API_BASE}/admin/drivers/${id}`,
        {
          method: 'PATCH',
          headers: {
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ documents: nextDocuments }),
        },
      );
      const data = await response.json();
      if (!response.ok || !data?.success) throw new Error(data?.message || 'Unable to save document');

      setEditingDocKey('');
      await fetchProfile();
    } catch (err) {
      window.alert(err?.message || 'Unable to save document');
    } finally {
      setDocumentActionKey('');
    }
  };

  const tabs = [
    'Driver Profile',
    'Request List',
    'Payment History',
    'Withdrawal History',
    'Review History',
    'Documents',
  ];

  const fetchProfile = async () => {
    setIsLoading(true);
    setError('');
    setAvatarFailed(false);
    try {
      const token = getAdminToken();
      const headers = token ? { Authorization: `Bearer ${token}` } : {};
      const [res, walletRes] = await Promise.all([
        fetch(
          `${TAXI_API_BASE}/admin/drivers/${id}/profile?t=${Date.now()}`,
          {
            headers,
            cache: 'no-store',
          },
        ),
        adminService.getDriverWalletHistory(id).catch(() => null),
      ]);
      const data = await res.json();
      if (res.ok && data.success) {
        setProfile(data.data);
        const walletPayload = walletRes?.data?.data || walletRes?.data || walletRes || {};
        setWalletHistory(Array.isArray(walletPayload?.results) ? walletPayload.results : []);
      } else {
        setError(data.message || 'Unable to load driver profile');
      }
    } catch (err) {
      setError('Unable to load driver profile');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchProfile();
  }, [id]);

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const tab = params.get('tab');
    if (tab && tabs.includes(tab)) {
      setActiveTab(tab);
    }
  }, [location.search]);

  const mapCenter = useMemo(() => {
    if (!profile?.location?.lat || !profile?.location?.lng) return DELHI_CENTER;
    return { lat: profile.location.lat, lng: profile.location.lng };
  }, [profile]);
  const shouldLoadMap = activeTab === 'Driver Profile';
  const { isLoaded, loadError } = useBaseGoogleMapsLoader();
  const vehicleMapIconUrl = useMemo(
    () => getMapIconForVehicle(profile?.vehicleIconType || profile?.vehicle_image || profile?.vehicle?.type),
    [profile],
  );
  const vehicleMarkerIcon = useMemo(() => {
    if (!isLoaded || !globalThis.google?.maps || !vehicleMapIconUrl) {
      return undefined;
    }

    return {
      url: vehicleMapIconUrl,
      scaledSize: new globalThis.google.maps.Size(42, 42),
      anchor: new globalThis.google.maps.Point(21, 21),
    };
  }, [isLoaded, vehicleMapIconUrl]);

  const stats = profile?.stats || {};
  const earnings = profile?.earnings || {};
  const wallet = profile?.wallet || {};
  const requests = profile?.requests || [];
  const withdrawals = profile?.withdrawals || [];
  const reviews = profile?.reviews || [];
  const backRoute = location.state?.from || '/admin/drivers';
  const onboardingVehicle = profile?.onboarding?.vehicle || {};
  const vehicleFieldSummary = useMemo(() => ([
    {
      label: 'Operating City',
      value:
        onboardingVehicle.locationName ||
        profile?.service_location?.name ||
        profile?.service_location?.service_location_name ||
        profile?.city ||
        'Not set',
    },
    {
      label: 'Service Categories',
      value: formatServiceCategories(
        onboardingVehicle.serviceCategories ||
        profile?.service_categories ||
        profile?.serviceCategories ||
        profile?.registerFor ||
        profile?.register_for ||
        profile?.transport_type,
      ),
    },
    {
      label: 'Vehicle Type',
      value:
        onboardingVehicle.vehicleType ||
        profile?.vehicle?.type ||
        profile?.vehicle_type ||
        profile?.car_type ||
        'Not set',
    },
    {
      label: 'Brand / Make',
      value: onboardingVehicle.make || profile?.vehicle?.make || profile?.vehicle_make || profile?.car_make || 'Not set',
    },
    {
      label: 'Model',
      value: onboardingVehicle.model || profile?.vehicle?.model || profile?.vehicle_model || profile?.car_model || 'Not set',
    },
    {
      label: 'Year',
      value: onboardingVehicle.year || profile?.vehicle?.year || profile?.vehicle_year || profile?.car_year || 'Not set',
    },
    {
      label: 'Plate Number',
      value: onboardingVehicle.number || profile?.vehicle?.number || profile?.vehicle_number || profile?.car_number || 'Not set',
    },
    {
      label: 'Exterior Color',
      value: onboardingVehicle.color || profile?.vehicle?.color || profile?.vehicle_color || profile?.car_color || 'Not set',
    },
  ]), [onboardingVehicle, profile]);
  const documents = useMemo(() => {
    const candidateSources = [
      profile?.documents,
      profile?.onboarding?.documents,
      profile?.user_snapshot?.documents,
    ].filter(Boolean);

    const normalized = candidateSources.flatMap((raw) => {
      if (Array.isArray(raw)) {
        return raw.map((doc) => normalizeDocumentEntry(doc));
      }

      if (!raw || typeof raw !== 'object') {
        return [];
      }

      return Object.entries(raw).flatMap(([key, value]) => {
        if (!value) return [];
        return Array.isArray(value)
          ? value.map((doc) => normalizeDocumentEntry(doc, key))
          : [normalizeDocumentEntry(value, key)];
      });
    });

    return normalized.filter(
      (doc, index, items) =>
        (doc.images.length > 0 || doc.name || doc.sourceKey) &&
        items.findIndex(
          (item) =>
            item.sourceKey === doc.sourceKey &&
            item.name === doc.name &&
            JSON.stringify(item.images) === JSON.stringify(doc.images),
        ) === index,
    ).map((doc) => {
      const uploadedAtTime = Math.max(
        toTimestamp(doc.uploadedAt),
        toTimestamp(doc.reverificationRequestedAt),
      );
      const reviewedAtTime = toTimestamp(doc.reviewedAt);

      return {
        ...doc,
        verificationType: getDocumentVerificationType(doc, doc.sourceKey),
        verificationLabel: getDocumentVerificationLabel(getDocumentVerificationType(doc, doc.sourceKey), doc.name),
        verificationFacts: getDocumentVerificationFacts(doc),
        rcChecks: getRcVerificationChecks(doc),
        isReuploaded:
          String(doc.status || '').toLowerCase() === 'pending' &&
          uploadedAtTime > 0 &&
          reviewedAtTime > 0 &&
          uploadedAtTime >= reviewedAtTime,
      };
    });
  }, [profile]);
  const chart = profile?.chart || { months: [], earnings: [], trips: { completed: [], cancelled: [] } };
  const profileImage = String(profile?.image || '').trim();
  const onlineSelfieImage = String(profile?.online_selfie?.imageUrl || '').trim();

  const inr = (value) => `₹${Number(value || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
  const share = (part) => {
    const total = Number(earnings.total_earnings || 0);
    return total > 0 ? `${((Number(part || 0) / total) * 100).toFixed(1)}%` : '0%';
  };
  const acceptanceRate = requests.length
    ? Math.round((stats.completed_trips / requests.length) * 100)
    : 0;
  const cancellationRate = requests.length
    ? Math.round((stats.cancelled_trips / requests.length) * 100)
    : 0;

  if (isLoading) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <div className="w-10 h-10 border-4 border-green-100 border-t-green-600 rounded-full animate-spin"></div>
          <p className="text-sm text-slate-500">Loading driver profile...</p>
        </div>
      </div>
    );
  }

  if (error || !profile) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center">
        <div className="text-center space-y-3">
          <p className="text-sm font-semibold text-rose-600">{error || 'Driver not found'}</p>
          <button
            onClick={() => navigate(-1)}
            className="px-4 py-2 text-sm text-white bg-blue-600 rounded-lg"
          >
            Go Back
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5 text-slate-900">
      <VerificationChecklist admin module="admin" url={`/food/admin/delivery/${id}`} />
      <div className="mb-6">
        <div className="flex items-center gap-1.5 text-xs text-slate-400 mb-2">
          <span>Drivers</span>
          <ChevronRight size={12} />
          <span className="text-slate-700">Driver Profile</span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <h1 className="text-xl text-slate-900 font-bold">Driver Profile</h1>
          <button
            onClick={() => navigate(backRoute)}
            className="flex items-center gap-2 px-4 py-2 text-sm text-slate-600 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors"
          >
            <ArrowLeft size={16} /> Back
          </button>
        </div>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 p-4 mb-4">
        <div className="flex flex-col sm:flex-row gap-4 sm:items-center">
          <div className="flex items-center gap-4">
            <div className="w-16 h-16 rounded-full overflow-hidden bg-slate-100 border border-slate-200">
              {profileImage && !avatarFailed ? (
                <img
                  src={profileImage}
                  alt={profile.name}
                  className="w-full h-full object-cover"
                  onError={() => setAvatarFailed(true)}
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center bg-slate-100 text-slate-400">
                  <CircleUserRound size={32} strokeWidth={1.75} />
                </div>
              )}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-lg text-slate-900 font-bold">{profile.name}</h2>
                <span className="font-mono font-bold text-[10px] uppercase tracking-wider text-white bg-blue-600 px-2 py-0.5 rounded shadow-sm">
                  {profile.driver_code || profile.referralCode || (profile.phone ? `DRV${String(profile.phone).slice(-4)}${String(profile._id || profile.id || '').slice(-6).toUpperCase()}`.replace(/\W/g, '') : 'N/A')}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-3 mt-1 text-xs text-slate-500 font-medium">
                <div className="flex items-center gap-1"><Phone size={12} /> {profile.phone || profile.mobile || 'N/A'}</div>
                <div className="flex items-center gap-1"><Mail size={12} /> {profile.email || 'N/A'}</div>
                <div className="flex items-center gap-1"><MapPin size={12} /> {profile.city || 'India'}</div>
              </div>
            </div>
          </div>
          <div className="flex items-center gap-3 sm:ml-auto">
             <div className="w-12 h-12 rounded-lg overflow-hidden bg-slate-100 border border-slate-200">
              <img
                src={profile.vehicle_image || ''}
                alt="Vehicle"
                className="w-full h-full object-cover"
              />
            </div>
            <div className="text-xs text-slate-600">
              <p className="text-slate-900 font-bold">{profile.vehicle?.type || 'Vehicle'}</p>
              <p>{profile.vehicle?.make} {profile.vehicle?.model}</p>
            </div>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-start gap-3 border-t border-slate-100 pt-4">
          <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider ${profile.isOnline ? 'bg-green-100 text-green-800' : 'bg-slate-100 text-slate-500'}`}>
            <span className={`h-1.5 w-1.5 rounded-full ${profile.isOnline ? 'bg-green-500' : 'bg-slate-400'}`} />
            {profile.isOnline ? 'Driver Online' : 'Driver Offline'}
          </span>

          {onlineSelfieImage ? (
            <div className="flex items-center gap-3 rounded-xl border border-green-100 bg-green-50/60 px-3 py-2">
              <img
                src={onlineSelfieImage}
                alt={`${profile.name} online selfie`}
                className="h-14 w-14 rounded-xl object-cover border border-green-100 bg-white"
              />
              <div className="min-w-0">
                <p className="text-[10px] font-bold uppercase tracking-wider text-green-500">Daily online selfie</p>
                <p className="break-words text-xs font-semibold leading-relaxed text-slate-700">
                  {profile?.online_selfie?.forDate || 'Latest check-in'}
                </p>
              </div>
            </div>
          ) : null}
        </div>
      </div>

      <div className="flex flex-wrap gap-2 mb-4">
        {tabs.map((tab) => (
          <button
            key={tab}
            onClick={() => setActiveTab(tab)}
            className={`px-4 py-2 text-xs font-bold rounded-full transition-colors ${
              activeTab === tab
                ? 'bg-blue-600 text-white shadow-sm'
                : 'bg-white text-slate-500 border border-slate-200 hover:bg-slate-50'
            }`}
          >
            {tab}
          </button>
        ))}
      </div>

      {activeTab !== 'Driver Profile' ? (
        <>
          {activeTab === 'Request List' && (
            <div className="space-y-6">
              <div className="bg-white rounded-xl border border-slate-200 p-6">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  <div className="border border-slate-100 rounded-lg p-4">
                    <p className="text-sm text-slate-500">Completed Rides</p>
                    <p className="text-2xl font-semibold text-slate-900">{stats.completed_trips || 0}</p>
                  </div>
                  <div className="border border-slate-100 rounded-lg p-4">
                    <p className="text-sm text-slate-500">Completion Rate</p>
                    <p className="text-2xl font-semibold text-slate-900">{stats.completion_rate ?? acceptanceRate}%</p>
                  </div>
                  <div className="border border-slate-100 rounded-lg p-4">
                    <p className="text-sm text-slate-500">Cancellation Rate</p>
                    <p className="text-2xl font-semibold text-slate-900">{stats.cancellation_rate ?? cancellationRate}%</p>
                  </div>
                  <div className="border border-slate-100 rounded-lg p-4">
                    <p className="text-sm text-slate-500">Cancelled Rides</p>
                    <p className="text-2xl font-semibold text-slate-900">{stats.cancelled_trips || 0}</p>
                  </div>
                </div>
              </div>

              <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-100 text-xs text-slate-500">
                        <th className="px-6 py-3">Request Id</th>
                        <th className="px-4 py-3">Date</th>
                        <th className="px-4 py-3">User Name</th>
                        <th className="px-4 py-3">Driver Name</th>
                        <th className="px-4 py-3">Trip Status</th>
                        <th className="px-4 py-3">Paid</th>
                        <th className="px-4 py-3">Payment Option</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-sm text-slate-700">
                      {requests.length === 0 ? (
                        <tr>
                          <td colSpan="7" className="px-6 py-12 text-center text-slate-400">No data found.</td>
                        </tr>
                      ) : (
                        requests.map((item) => (
                          <tr key={item.request_id}>
                            <td className="px-6 py-3">{item.request_id.slice(-8).toUpperCase()}</td>
                            <td className="px-4 py-3">
                              {item.date ? new Date(item.date).toLocaleString('en-IN') : 'N/A'}
                            </td>
                            <td className="px-4 py-3">{item.user_name}</td>
                            <td className="px-4 py-3">{item.driver_name}</td>
                            <td className="px-4 py-3 capitalize">{item.trip_status}</td>
                            <td className="px-4 py-3">{item.paid ? 'Yes' : 'No'}</td>
                            <td className="px-4 py-3 capitalize">{item.payment_option}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'Payment History' && (
            <div className="space-y-6">
              <div className="bg-white rounded-xl border border-slate-200 p-6">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="border border-slate-100 rounded-lg p-4">
                    <p className="text-sm text-slate-500">Total Credited</p>
                    <p className="text-2xl font-semibold text-slate-900">₹ {wallet.total_credits || 0}</p>
                  </div>
                  <div className="border border-slate-100 rounded-lg p-4">
                    <p className="text-sm text-slate-500">Total Debited</p>
                    <p className="text-2xl font-semibold text-slate-900">₹ {wallet.total_debits || 0}</p>
                  </div>
                  <div className="border border-slate-100 rounded-lg p-4">
                    <p className="text-sm text-slate-500">Available Balance</p>
                    <p className="text-2xl font-semibold text-slate-900">₹ {wallet.balance || 0}</p>
                  </div>
                </div>
              </div>

              <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
                <div className="px-6 py-4 border-b border-slate-100">
                  <h3 className="text-sm text-slate-900 font-bold">Wallet Transactions</h3>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-100 text-xs text-slate-500">
                        <th className="px-6 py-3">Date</th>
                        <th className="px-4 py-3">Type</th>
                        <th className="px-4 py-3">Amount</th>
                        <th className="px-4 py-3">Description</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-sm text-slate-700">
                      {walletHistory.length === 0 ? (
                        <tr>
                          <td colSpan="4" className="px-6 py-12 text-center text-slate-400">No wallet transactions found.</td>
                        </tr>
                      ) : (
                        walletHistory.map((item) => (
                          <tr key={item._id}>
                            <td className="px-6 py-3">{item.createdAt ? new Date(item.createdAt).toLocaleString('en-IN') : 'N/A'}</td>
                            <td className="px-4 py-3 capitalize">{String(item.type || '').replace(/_/g, ' ') || 'N/A'}</td>
                            <td className={`px-4 py-3 font-semibold ${Number(item.amount || 0) < 0 ? 'text-rose-600' : 'text-emerald-600'}`}>
                              ₹ {Math.abs(Number(item.amount || 0))}
                            </td>
                            <td className="px-4 py-3">{item.description || '-'}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'Withdrawal History' && (
            <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-100 text-xs text-slate-500">
                      <th className="px-6 py-3">Date</th>
                      <th className="px-4 py-3">Name</th>
                      <th className="px-4 py-3">Mobile Number</th>
                      <th className="px-4 py-3">Requested Amount</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm text-slate-700">
                    {withdrawals.length === 0 ? (
                      <tr>
                        <td colSpan="6" className="px-6 py-12 text-center text-slate-400">No data found.</td>
                      </tr>
                    ) : (
                      withdrawals.map((item) => (
                        <tr key={item._id}>
                          <td className="px-6 py-3">{item.date ? new Date(item.date).toLocaleString('en-IN') : 'N/A'}</td>
                          <td className="px-4 py-3">{item.name}</td>
                          <td className="px-4 py-3">{item.mobile}</td>
                          <td className="px-4 py-3">₹ {item.requested_amount}</td>
                          <td className="px-4 py-3 capitalize">{item.status}</td>
                          <td className="px-4 py-3">-</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {activeTab === 'Review History' && (
            <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-100 text-xs text-slate-500">
                      <th className="px-6 py-3">Request Id</th>
                      <th className="px-4 py-3">Date</th>
                      <th className="px-4 py-3">Rider Name</th>
                      <th className="px-4 py-3">Rating</th>
                      <th className="px-4 py-3">Feedback / Comment</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm text-slate-700">
                    {reviews.length === 0 ? (
                      <tr>
                        <td colSpan="5" className="px-6 py-12 text-center text-slate-400">No reviews found.</td>
                      </tr>
                    ) : (
                      reviews.map((rev) => (
                        <tr key={rev._id || rev.request_id}>
                          <td className="px-6 py-3 font-mono text-xs">{String(rev.request_id || rev._id || '').slice(-8).toUpperCase()}</td>
                          <td className="px-4 py-3 text-xs">
                            {rev.date ? new Date(rev.date).toLocaleString('en-IN') : 'N/A'}
                          </td>
                          <td className="px-4 py-3 font-medium text-slate-900">{rev.user_name || 'Rider'}</td>
                          <td className="px-4 py-3">
                            <span className="inline-flex items-center gap-1 font-semibold text-amber-500">
                              ★ {rev.rating || 0}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-slate-600">{rev.comment || 'No comment provided'}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {activeTab === 'Documents' && (
            <div className="space-y-6">
              <div className="bg-white rounded-xl border border-slate-200 p-6">
                <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                  <div>
                    <h3 className="text-base text-slate-900 font-bold">Vehicle Onboarding Details</h3>
                    <p className="mt-1 text-sm text-slate-500">
                      These values mirror the fields collected from the driver on the vehicle setup step.
                    </p>
                  </div>
                  {/* Hidden on request: admin no longer edits driver fields from here (the Edit Driver route still exists).
                  <button
                    type="button"
                    onClick={() => navigate(`/admin/drivers/edit/${id}`, { state: { from: location.pathname + location.search } })}
                    className="inline-flex items-center gap-2 rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50"
                  >
                    <PencilLine size={15} />
                    Edit Driver Fields
                  </button>
                  */}
                </div>

                <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
                  {vehicleFieldSummary.map((item) => (
                    <div key={item.label} className="rounded-xl border border-slate-100 bg-slate-50/70 p-4">
                      <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{item.label}</p>
                      <p className="mt-2 text-sm font-semibold text-slate-900">{item.value || 'Not set'}</p>
                    </div>
                  ))}
                </div>
              </div>

              {/* Payment UPI / QR — the driver's own handle shown to riders at
                  ride-end. Admin verifies it here before it is exposed. */}
              {(() => {
                const pay = profile?.paymentUpi || {};
                const status = String(pay.verificationStatus || 'pending').toLowerCase();
                const hasUpi = Boolean(pay.upiId);
                const resolveUrl = (u) =>
                  !u ? '' : (u.startsWith('http') ? u : `${BACKEND_ORIGIN}${u}`);
                const setUpiStatus = async (next) => {
                  try {
                    setUpiActionBusy(true);
                    const token = getAdminToken();
                    const response = await fetch(
                      `${TAXI_API_BASE}/admin/drivers/${id}`,
                      {
                        method: 'PATCH',
                        headers: {
                          ...(token ? { Authorization: `Bearer ${token}` } : {}),
                          'Content-Type': 'application/json',
                        },
                        body: JSON.stringify({ paymentUpiVerificationStatus: next }),
                      },
                    );
                    const data = await response.json();
                    if (!response.ok || !data?.success) throw new Error(data?.message || 'Unable to update');
                    await fetchProfile();
                  } catch (err) {
                    window.alert(err?.message || 'Unable to update');
                  } finally {
                    setUpiActionBusy(false);
                  }
                };
                const onQrFile = (e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  const reader = new FileReader();
                  reader.onload = () => setQrDraft(String(reader.result || ''));
                  reader.readAsDataURL(file);
                };
                const saveUpiEdit = async () => {
                  try {
                    setUpiActionBusy(true);
                    const token = getAdminToken();
                    const body = { paymentUpiId: upiIdDraft.trim() };
                    if (qrDraft) body.paymentQrImage = qrDraft;
                    const response = await fetch(
                      `${TAXI_API_BASE}/admin/drivers/${id}`,
                      {
                        method: 'PATCH',
                        headers: {
                          ...(token ? { Authorization: `Bearer ${token}` } : {}),
                          'Content-Type': 'application/json',
                        },
                        body: JSON.stringify(body),
                      },
                    );
                    const data = await response.json();
                    if (!response.ok || !data?.success) throw new Error(data?.message || 'Unable to save');
                    setUpiEditing(false);
                    setQrDraft('');
                    await fetchProfile();
                  } catch (err) {
                    window.alert(err?.message || 'Unable to save');
                  } finally {
                    setUpiActionBusy(false);
                  }
                };
                const badge =
                  status === 'verified'
                    ? 'bg-green-100 text-green-700'
                    : status === 'rejected'
                      ? 'bg-red-100 text-red-700'
                      : 'bg-green-100 text-green-700';
                return (
                  <div className="bg-white rounded-xl border border-slate-200 p-6">
                    <div className="flex items-start justify-between gap-4">
                      <div>
                        <h3 className="text-base text-slate-900 font-bold">Payment UPI / QR</h3>
                        <p className="mt-1 text-sm text-slate-500">
                          Shown to riders at ride-end for direct payment. Verify before it goes live.
                        </p>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className={`rounded-full px-3 py-1 text-xs font-semibold capitalize ${badge}`}>{status}</span>
                        {/* Hidden on request: admin no longer edits the driver UPI / QR from here (verify / reject below still work).
                        {!upiEditing && (
                          <button
                            type="button"
                            onClick={() => { setUpiEditing(true); setUpiIdDraft(pay.upiId || ''); setQrDraft(''); }}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                          >
                            <PencilLine size={13} /> Edit
                          </button>
                        )}
                        */}
                      </div>
                    </div>
                    {upiEditing ? (
                      <div className="mt-5 space-y-4">
                        <div>
                          <label className="text-xs font-semibold uppercase tracking-wide text-slate-500">UPI ID</label>
                          <input
                            type="text"
                            value={upiIdDraft}
                            onChange={(e) => setUpiIdDraft(e.target.value)}
                            placeholder="name@bank"
                            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                          />
                        </div>
                        <div>
                          <label className="text-xs font-semibold uppercase tracking-wide text-slate-500">QR scanner image</label>
                          <input type="file" accept="image/*" onChange={onQrFile} className="mt-1 block text-sm" />
                          {(qrDraft || pay.qrCodeImage) ? (
                            <img
                              src={qrDraft || resolveUrl(pay.qrCodeImage)}
                              alt="QR preview"
                              className="mt-3 h-36 w-36 rounded-lg border border-slate-200 object-contain bg-white"
                            />
                          ) : null}
                        </div>
                        <div className="flex gap-3">
                          <button
                            type="button"
                            disabled={upiActionBusy}
                            onClick={saveUpiEdit}
                            className="inline-flex items-center gap-2 rounded-lg bg-sky-600 px-4 py-2 text-sm font-medium text-white hover:bg-sky-700 disabled:opacity-50"
                          >
                            Save
                          </button>
                          <button
                            type="button"
                            disabled={upiActionBusy}
                            onClick={() => { setUpiEditing(false); setQrDraft(''); }}
                            className="inline-flex items-center gap-2 rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : hasUpi ? (
                      <div className="mt-5 flex flex-col gap-5 md:flex-row md:items-start">
                        <div className="flex-1 space-y-2">
                          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">UPI ID</p>
                          <p className="text-sm font-semibold text-slate-900 break-all">{pay.upiId}</p>
                          {pay.verifiedName ? (
                            <p className="text-xs text-slate-500">Name: {pay.verifiedName}</p>
                          ) : null}
                          {pay.verifiedAt ? (
                            <p className="text-xs text-slate-500">Verified: {formatDateTime(pay.verifiedAt)}</p>
                          ) : null}
                          <div className="flex gap-3 pt-3">
                            <button
                              type="button"
                              disabled={upiActionBusy || status === 'verified'}
                              onClick={() => setUpiStatus('verified')}
                              className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-700 disabled:opacity-50"
                            >
                              <CheckCircle2 size={15} /> Verify
                            </button>
                            <button
                              type="button"
                              disabled={upiActionBusy || status === 'rejected'}
                              onClick={() => setUpiStatus('rejected')}
                              className="inline-flex items-center gap-2 rounded-lg border border-red-200 px-4 py-2 text-sm font-medium text-red-600 transition-colors hover:bg-red-50 disabled:opacity-50"
                            >
                              Reject
                            </button>
                          </div>
                        </div>
                        {pay.qrCodeImage ? (
                          <img
                            src={resolveUrl(pay.qrCodeImage)}
                            alt="Driver UPI QR"
                            className="h-40 w-40 rounded-lg border border-slate-200 object-contain bg-white"
                          />
                        ) : null}
                      </div>
                    ) : (
                      <div className="mt-5 text-sm text-slate-400">Driver has not added a payment UPI yet.</div>
                    )}
                  </div>
                );
              })()}

              <div className="space-y-4">
                {documents.length === 0 ? (
                  <div className="bg-white rounded-xl border border-slate-200 p-12 text-center text-slate-400">
                    No documents found.
                  </div>
                ) : (
                  documents.map((doc, idx) => (
                    <div key={`${doc.name}-${idx}`} className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                      {/* Header */}
                      <div className="px-5 py-3 border-b border-slate-100 bg-white flex flex-col md:flex-row md:items-center justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <h4 className="text-sm font-semibold text-slate-900">{doc.label || toTitleCase(doc.verificationLabel || doc.name)}</h4>
                          <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-xs font-medium ${
                            String(doc.status || '').toLowerCase() === 'approved' 
                              ? 'bg-emerald-50 text-emerald-700' 
                              : String(doc.status || '').toLowerCase() === 'rejected' || String(doc.status || '').toLowerCase() === 'declined'
                              ? 'bg-rose-50 text-rose-700'
                              : 'bg-green-50 text-green-700'
                          }`}>
                            {String(doc.status || '').toLowerCase() === 'approved' && <CheckCircle2 size={12} />}
                            {toTitleCase(doc.status || 'Pending')}
                          </span>
                        </div>
                      </div>

                      {/* Content Grid */}
                      <div className="p-5 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
                        {/* Column 1: Document Details */}
                        <div>
                          <h5 className="text-sm font-semibold text-slate-900 mb-4">Document details</h5>
                          {editingDocKey === doc.sourceKey ? (
                            <div className="space-y-3">
                              <label className="block text-sm">
                                <span className="text-slate-500 font-medium">Identify number</span>
                                <input
                                  type="text"
                                  value={docDraft.identify_number}
                                  onChange={(e) => setDocDraft((draft) => ({ ...draft, identify_number: e.target.value }))}
                                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none"
                                />
                              </label>
                              <label className="block text-sm">
                                <span className="text-slate-500 font-medium">Expiry date</span>
                                <input
                                  type="date"
                                  value={docDraft.expiry_date}
                                  onChange={(e) => setDocDraft((draft) => ({ ...draft, expiry_date: e.target.value }))}
                                  className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none"
                                />
                              </label>
                              <label className="block text-sm">
                                <span className="text-slate-500 font-medium">Replace document image (optional)</span>
                                <input
                                  type="file"
                                  accept="image/*,application/pdf"
                                  onChange={(e) => pickReplacementDocument(e.target.files?.[0])}
                                  className="mt-1 block w-full text-xs text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-slate-100 file:px-3 file:py-2 file:text-xs file:font-semibold file:text-slate-700 hover:file:bg-slate-200"
                                />
                                {docDraft.image && (
                                  <img src={docDraft.image} alt="New document preview" className="mt-2 h-24 rounded-lg border border-slate-200 object-contain" />
                                )}
                              </label>
                              <div className="flex gap-2 pt-1">
                                <button
                                  type="button"
                                  onClick={() => saveDocumentEdit(doc)}
                                  disabled={documentActionKey.length > 0}
                                  className="flex-1 py-2 text-xs font-semibold rounded-lg text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50"
                                >
                                  {documentActionKey === `${doc.sourceKey}:edit` ? 'Saving...' : 'Save'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingDocKey('')}
                                  disabled={documentActionKey.length > 0}
                                  className="flex-1 py-2 text-xs font-semibold rounded-lg text-slate-700 bg-slate-100 hover:bg-slate-200 disabled:opacity-50"
                                >
                                  Cancel
                                </button>
                              </div>
                            </div>
                          ) : (
                          <div className="space-y-3">
                            <div className="flex justify-between items-start text-sm border-b border-slate-50 pb-2">
                              <span className="text-slate-500 font-medium">Identify number</span>
                              <span className="font-semibold text-slate-900">{doc.identify_number || '-'}</span>
                            </div>
                            <div className="flex justify-between items-start text-sm border-b border-slate-50 pb-2">
                              <span className="text-slate-500 font-medium">Expiry date</span>
                              <span className="font-semibold text-slate-900">{doc.expiry_date || '-'}</span>
                            </div>
                            {doc.isReuploaded && (
                              <div className="mt-2 text-xs font-medium text-blue-600 bg-blue-50 px-2 py-1 rounded inline-block">
                                Re-uploaded for review
                              </div>
                            )}
                            
                            {/* API Verification Message Compact */}
                            {doc.providerMessage && (
                              <div className="mt-4 flex items-start gap-2">
                                <CheckCircle2 size={16} className="text-emerald-500 shrink-0 mt-0.5" />
                                <div>
                                  <p className="text-sm font-semibold text-slate-900">{doc.providerMessage}</p>
                                  {doc.verifiedAt && <p className="text-xs text-slate-500">Checked: {formatDateTime(doc.verifiedAt)}</p>}
                                </div>
                              </div>
                            )}

                            {/* Compact Rejection/Comment */}
                            {['rejected', 'declined'].includes(String(doc.status || '').toLowerCase()) && doc.comment && (
                              <div className="mt-4 flex items-start gap-2">
                                <div className="text-xs text-rose-600 font-medium">
                                  <span className="font-semibold">Rejection reason:</span> {doc.comment}
                                </div>
                              </div>
                            )}
                            {!['rejected', 'declined'].includes(String(doc.status || '').toLowerCase()) && doc.comment && (
                              <div className="mt-4 flex items-start gap-2">
                                <div className="text-xs text-slate-600 font-medium">
                                  <span className="font-semibold">Comment:</span> {doc.comment}
                                </div>
                              </div>
                            )}
                          </div>
                          )}
                        </div>

                        {/* Column 2: Verification Data */}
                        <div>
                          <h5 className="text-sm font-semibold text-slate-900 mb-4">Verification details</h5>
                          <div className="space-y-3">
                            {doc.verificationFacts?.map((fact) => (
                              <div key={`${doc.sourceKey}-${fact.label}`} className="flex justify-between items-start text-sm border-b border-slate-50 pb-2">
                                <span className="text-slate-500 font-medium pr-4">{toSentenceCase(fact.label)}</span>
                                <span className="font-semibold text-slate-900 text-right">{toTitleCase(toDisplayValue(fact.value)) || '-'}</span>
                              </div>
                            ))}
                            {doc.rcChecks?.map((check) => (
                              <div key={`${doc.sourceKey}-${check.label}`} className="flex justify-between items-start text-sm border-b border-slate-50 pb-2">
                                <span className="text-slate-500 font-medium pr-4">{toSentenceCase(check.label)}</span>
                                <span className="font-semibold text-slate-900 text-right">{toTitleCase(toDisplayValue(check.value)) || '-'}</span>
                              </div>
                            ))}
                            {doc.verificationReferenceId && (
                               <div className="flex justify-between items-start text-sm border-b border-slate-50 pb-2">
                                 <span className="text-slate-500 font-medium pr-4">Verification reference</span>
                                 <span className="font-semibold text-slate-900 text-right">{doc.verificationReferenceId}</span>
                               </div>
                            )}
                            {(!doc.verificationFacts?.length && !doc.rcChecks?.length && !doc.verificationReferenceId) && (
                              <div className="text-sm text-slate-400 py-2">No verification data available</div>
                            )}
                          </div>
                        </div>

                        {/* Column 3: Activity & Actions */}
                        <div className="flex flex-col justify-between">
                          <div>
                            <h5 className="text-sm font-semibold text-slate-900 mb-4">Activity</h5>
                            <div className="space-y-4">
                              {doc.uploadedAt && (
                                <div className="flex gap-3 text-sm">
                                  <div className="flex flex-col items-center">
                                    <div className="w-2 h-2 rounded-full bg-emerald-500 mt-1.5"></div>
                                    <div className="w-px h-full bg-slate-200 mt-1"></div>
                                  </div>
                                  <div className="pb-1">
                                    <p className="font-semibold text-slate-900">Uploaded</p>
                                    <p className="text-xs text-slate-500">{formatDateTime(doc.uploadedAt)}</p>
                                  </div>
                                </div>
                              )}
                              {doc.verifiedAt && (
                                <div className="flex gap-3 text-sm">
                                  <div className="flex flex-col items-center">
                                    <div className="w-2 h-2 rounded-full bg-emerald-500 mt-1.5"></div>
                                    <div className="w-px h-full bg-slate-200 mt-1"></div>
                                  </div>
                                  <div className="pb-1">
                                    <p className="font-semibold text-slate-900">API Verified</p>
                                    <p className="text-xs text-slate-500">{formatDateTime(doc.verifiedAt)}</p>
                                  </div>
                                </div>
                              )}
                              {doc.reviewedAt && (
                                <div className="flex gap-3 text-sm">
                                  <div className="flex flex-col items-center">
                                    <div className="w-2 h-2 rounded-full bg-emerald-500 mt-1.5"></div>
                                  </div>
                                  <div>
                                    <p className="font-semibold text-slate-900">Reviewed</p>
                                    <p className="text-xs text-slate-500">{formatDateTime(doc.reviewedAt)}</p>
                                  </div>
                                </div>
                              )}
                              {(!doc.uploadedAt && !doc.verifiedAt && !doc.reviewedAt) && (
                                <p className="text-xs text-slate-400">No activity logged.</p>
                              )}
                            </div>
                          </div>
                          
                          <div className="mt-6 pt-4 border-t border-slate-100 flex gap-2 w-full">
                            <button
                                type="button"
                                onClick={() => doc.images?.length && window.open(doc.images[0], '_blank', 'noopener,noreferrer')}
                                disabled={!doc.images?.length}
                                className="flex-1 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors disabled:opacity-50"
                            >
                                View doc
                            </button>
                            <button
                              type="button"
                              onClick={() => startEditingDocument(doc)}
                              disabled={documentActionKey.length > 0 || !doc.sourceKey || editingDocKey === doc.sourceKey}
                              className="flex-1 py-2 text-xs font-semibold text-green-700 bg-green-50 hover:bg-green-100 rounded-lg transition-colors disabled:opacity-50"
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                if (!doc.sourceKey) return;
                                const confirmApprove = window.confirm(`Are you sure you want to approve "${doc.name}"?`);
                                if (!confirmApprove) return;

                                try {
                                  setDocumentActionKey(`${doc.sourceKey}:approve`);
                                  const token = getAdminToken();
                                  const nextDocuments = {
                                    ...(profile?.documents || {}),
                                    [doc.sourceKey]: {
                                      ...(profile?.documents?.[doc.sourceKey] || {}),
                                      key: doc.sourceKey,
                                      name: doc.name,
                                      fileName: doc.fileNames?.[0] || doc.name || doc.sourceKey,
                                      previewUrl: doc.images?.[0] || profile?.documents?.[doc.sourceKey]?.previewUrl || '',
                                      secureUrl: doc.images?.[0] || profile?.documents?.[doc.sourceKey]?.secureUrl || '',
                                      images: doc.images || profile?.documents?.[doc.sourceKey]?.images || [],
                                      fileNames: doc.fileNames || profile?.documents?.[doc.sourceKey]?.fileNames || [],
                                      identify_number: doc.identify_number || profile?.documents?.[doc.sourceKey]?.identify_number || '',
                                      expiry_date: doc.expiry_date || profile?.documents?.[doc.sourceKey]?.expiry_date || '',
                                      status: 'approved',
                                      comment: '',
                                      remarks: '',
                                      reason: '',
                                      admin_comment: '',
                                      rejection_reason: '',
                                      reviewedAt: new Date().toISOString(),
                                      reverificationRequestedAt: null,
                                    },
                                  };

                                  const response = await fetch(
                                    `${TAXI_API_BASE}/admin/drivers/${id}`,
                                    {
                                      method: 'PATCH',
                                      headers: {
                                        ...(token ? { Authorization: `Bearer ${token}` } : {}),
                                        'Content-Type': 'application/json',
                                      },
                                      body: JSON.stringify({ documents: nextDocuments }),
                                    },
                                  );
                                  const data = await response.json();
                                  if (!response.ok || !data?.success) throw new Error(data?.message || 'Unable to approve');
                                  await fetchProfile();
                                } catch (err) {
                                  window.alert(err?.message || 'Unable to approve');
                                } finally {
                                  setDocumentActionKey('');
                                }
                              }}
                              disabled={
                                documentActionKey.length > 0 ||
                                !doc.images?.length ||
                                String(doc.status || '').toLowerCase() === 'approved'
                              }
                              className={`flex-1 py-2 text-xs font-semibold rounded-lg transition-colors text-center ${
                                documentActionKey === `${doc.sourceKey}:approve`
                                  ? 'bg-emerald-100 text-emerald-500'
                                  : !doc.images?.length || String(doc.status || '').toLowerCase() === 'approved' || documentActionKey.length > 0
                                    ? 'bg-slate-100 text-slate-400 cursor-not-allowed'
                                    : 'text-emerald-700 bg-emerald-50 hover:bg-emerald-100'
                              }`}
                            >
                              Approve
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                if (!doc.sourceKey) return;
                                const note = window.prompt(`Reason for rejecting "${doc.name}"`, doc.comment || '');
                                if (note === null) return;

                                try {
                                  setDocumentActionKey(`${doc.sourceKey}:reject`);
                                  const token = getAdminToken();
                                  const nextDocuments = {
                                    ...(profile?.documents || {}),
                                    [doc.sourceKey]: {
                                      ...(profile?.documents?.[doc.sourceKey] || {}),
                                      key: doc.sourceKey,
                                      name: doc.name,
                                      fileName: doc.fileNames?.[0] || doc.name || doc.sourceKey,
                                      previewUrl: doc.images?.[0] || profile?.documents?.[doc.sourceKey]?.previewUrl || '',
                                      secureUrl: doc.images?.[0] || profile?.documents?.[doc.sourceKey]?.secureUrl || '',
                                      images: doc.images || profile?.documents?.[doc.sourceKey]?.images || [],
                                      fileNames: doc.fileNames || profile?.documents?.[doc.sourceKey]?.fileNames || [],
                                      identify_number: doc.identify_number || profile?.documents?.[doc.sourceKey]?.identify_number || '',
                                      expiry_date: doc.expiry_date || profile?.documents?.[doc.sourceKey]?.expiry_date || '',
                                      status: 'rejected',
                                      comment: String(note || '').trim(),
                                      remarks: String(note || '').trim(),
                                      reason: String(note || '').trim(),
                                      admin_comment: String(note || '').trim(),
                                      rejection_reason: String(note || '').trim(),
                                      reviewedAt: new Date().toISOString(),
                                      reverificationRequestedAt: null,
                                    },
                                  };

                                  const response = await fetch(
                                    `${TAXI_API_BASE}/admin/drivers/${id}`,
                                    {
                                      method: 'PATCH',
                                      headers: {
                                        ...(token ? { Authorization: `Bearer ${token}` } : {}),
                                        'Content-Type': 'application/json',
                                      },
                                      body: JSON.stringify({ documents: nextDocuments }),
                                    },
                                  );
                                  const data = await response.json();

                                  if (!response.ok || !data?.success) {
                                    throw new Error(data?.message || 'Unable to reject document');
                                  }

                                  await fetchProfile();
                                } catch (err) {
                                  window.alert(err?.message || 'Unable to reject document');
                                } finally {
                                  setDocumentActionKey('');
                                }
                              }}
                              disabled={
                                documentActionKey.length > 0 ||
                                !doc.images?.length ||
                                ['rejected', 'declined'].includes(String(doc.status || '').toLowerCase())
                              }
                              className={`flex-1 py-2 text-xs font-semibold rounded-lg transition-colors text-center ${
                                documentActionKey === `${doc.sourceKey}:reject`
                                  ? 'bg-rose-100 text-rose-500'
                                  : !doc.images?.length || ['rejected', 'declined'].includes(String(doc.status || '').toLowerCase()) || documentActionKey.length > 0
                                    ? 'bg-slate-100 text-slate-400 cursor-not-allowed'
                                    : 'text-rose-700 bg-rose-50 hover:bg-rose-100'
                              }`}
                            >
                              Decline
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

        </>
      ) : (
        <>
          {/* KPI row (Food list-screen tiles) */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
            {[
              { label: 'Wallet balance', value: inr(wallet.balance), hint: wallet.is_blocked ? 'Wallet blocked' : 'Wallet active', bad: Number(wallet.balance || 0) < 0 },
              { label: 'Total trips', value: stats.total_trips || 0, hint: `${stats.ongoing_trips || 0} ongoing` },
              { label: 'Completed', value: stats.completed_trips || 0, hint: `${stats.completion_rate ?? 0}% of finished trips` },
              { label: 'Cancelled', value: stats.cancelled_trips || 0, hint: `${stats.cancellation_rate ?? 0}% of finished trips` },
              { label: 'Rating', value: Number(profile.rating || 0) > 0 ? Number(profile.rating).toFixed(1) : '—', hint: `${profile.rating_count || reviews.length || 0} ratings` },
              { label: 'Driver earnings', value: inr(earnings.driver_earnings), hint: `Avg fare ${inr(earnings.avg_fare)}` },
            ].map((tile) => (
              <div key={tile.label} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                <p className="truncate text-xs font-medium text-slate-500">{tile.label}</p>
                <p className={`mt-1.5 text-2xl font-bold tabular-nums ${tile.bad ? 'text-zinc-900' : 'text-slate-900'}`}>{tile.value}</p>
                <p className="mt-1 truncate text-xs text-slate-400">{tile.hint}</p>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            {/* Earnings: how the numbers add up */}
            <div className="rounded-xl border border-slate-200 bg-white shadow-sm">
              <div className="border-b border-slate-200 px-5 py-4">
                <h3 className="font-semibold text-slate-900">Earnings summary</h3>
                <p className="mt-0.5 text-xs text-slate-500">Completed trips only. Driver earnings = fare − admin commission.</p>
              </div>
              <div className="space-y-4 p-5">
                <dl className="divide-y divide-slate-100 text-sm">
                  <div className="flex items-center justify-between py-2">
                    <dt className="text-slate-600">Total fare (gross)</dt>
                    <dd className="font-semibold tabular-nums text-slate-900">{inr(earnings.total_earnings)}</dd>
                  </div>
                  <div className="flex items-center justify-between py-2">
                    <dt className="text-slate-600">− Admin commission</dt>
                    <dd className="font-semibold tabular-nums text-slate-900">{inr(earnings.admin_commission)}</dd>
                  </div>
                  <div className="flex items-center justify-between py-2">
                    <dt className="font-semibold text-slate-900">= Driver earnings</dt>
                    <dd className="font-bold tabular-nums text-emerald-700">{inr(earnings.driver_earnings)}</dd>
                  </div>
                  <div className="flex items-center justify-between py-2">
                    <dt className="text-slate-600">Average fare per completed trip</dt>
                    <dd className="font-semibold tabular-nums text-slate-900">{inr(earnings.avg_fare)}</dd>
                  </div>
                </dl>

                <div className="grid grid-cols-3 gap-3">
                  {[
                    { label: 'Today', fare: earnings.today_earnings, mine: earnings.today_driver_earnings },
                    { label: 'This week', mine: earnings.week_driver_earnings },
                    { label: 'This month', mine: earnings.month_driver_earnings },
                  ].map((row) => (
                    <div key={row.label} className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                      <p className="text-xs font-medium text-slate-500">{row.label}</p>
                      <p className="mt-1 text-lg font-bold tabular-nums text-slate-900">{inr(row.mine)}</p>
                      <p className="text-[11px] text-slate-400">{row.fare !== undefined ? `Fare ${inr(row.fare)}` : 'driver share'}</p>
                    </div>
                  ))}
                </div>

                <div>
                  <p className="mb-2 text-xs font-semibold text-slate-600">How the fares were paid</p>
                  <div className="overflow-hidden rounded-lg border border-slate-200">
                    <table className="w-full text-left text-sm">
                      <thead className="bg-slate-50">
                        <tr>
                          <th className="px-3 py-2 text-[10px] font-bold uppercase tracking-wider text-slate-500">Mode</th>
                          <th className="px-3 py-2 text-right text-[10px] font-bold uppercase tracking-wider text-slate-500">Fare</th>
                          <th className="px-3 py-2 text-right text-[10px] font-bold uppercase tracking-wider text-slate-500">Share</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        <tr><td className="px-3 py-2 text-slate-700">Cash (collected by driver)</td><td className="px-3 py-2 text-right font-semibold tabular-nums">{inr(earnings.by_cash)}</td><td className="px-3 py-2 text-right text-slate-500">{share(earnings.by_cash)}</td></tr>
                        <tr><td className="px-3 py-2 text-slate-700">Rider wallet</td><td className="px-3 py-2 text-right font-semibold tabular-nums">{inr(earnings.by_wallet)}</td><td className="px-3 py-2 text-right text-slate-500">{share(earnings.by_wallet)}</td></tr>
                        <tr><td className="px-3 py-2 text-slate-700">Online / card</td><td className="px-3 py-2 text-right font-semibold tabular-nums">{inr(earnings.by_card)}</td><td className="px-3 py-2 text-right text-slate-500">{share(earnings.by_card)}</td></tr>
                        {Number(earnings.unpaid_amount || 0) > 0 && (
                          <tr><td className="px-3 py-2 text-slate-700">Not received yet</td><td className="px-3 py-2 text-right font-semibold tabular-nums">{inr(earnings.unpaid_amount)}</td><td className="px-3 py-2 text-right text-slate-500">{share(earnings.unpaid_amount)}</td></tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                  <div className="mt-3 grid grid-cols-1 gap-2 text-xs text-slate-600 sm:grid-cols-2">
                    <div className="rounded-lg border border-slate-200 p-3">
                      <p className="font-semibold text-slate-800">Cash trips</p>
                      <p className="mt-1">Driver keeps {inr(earnings.driver_share_cash)} in hand and owes {inr(earnings.commission_on_cash)} commission.</p>
                    </div>
                    <div className="rounded-lg border border-slate-200 p-3">
                      <p className="font-semibold text-slate-800">Wallet / online trips</p>
                      <p className="mt-1">{inr(earnings.driver_share_digital)} credited to the driver wallet; {inr(earnings.commission_on_digital)} commission kept by admin.</p>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Wallet */}
            <div className="rounded-xl border border-slate-200 bg-white shadow-sm">
              <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
                <div>
                  <h3 className="font-semibold text-slate-900">Driver wallet</h3>
                  <p className="mt-0.5 text-xs text-slate-500">{wallet.transaction_count || 0} transactions</p>
                </div>
                <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${wallet.is_blocked ? 'bg-zinc-900 text-white' : 'bg-emerald-50 text-emerald-700'}`}>
                  {wallet.is_blocked ? 'Blocked' : 'Active'}
                </span>
              </div>
              <div className="space-y-4 p-5">
                <div className="grid grid-cols-2 gap-3">
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                    <p className="text-xs font-medium text-slate-500">Balance</p>
                    <p className="mt-1 text-xl font-bold tabular-nums text-slate-900">{inr(wallet.balance)}</p>
                    <p className="text-[11px] text-slate-400">{Number(wallet.balance || 0) < 0 ? 'Driver owes this amount' : 'Available to the driver'}</p>
                  </div>
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                    <p className="text-xs font-medium text-slate-500">Cash limit</p>
                    <p className="mt-1 text-xl font-bold tabular-nums text-slate-900">{inr(wallet.cash_limit)}</p>
                    <p className="text-[11px] text-slate-400">Max cash the driver may hold</p>
                  </div>
                </div>
                <dl className="divide-y divide-slate-100 text-sm">
                  <div className="flex items-center justify-between py-2"><dt className="text-slate-600">Total credited</dt><dd className="font-semibold tabular-nums text-slate-900">{inr(wallet.total_credits)}</dd></div>
                  <div className="flex items-center justify-between py-2"><dt className="text-slate-600">Total debited</dt><dd className="font-semibold tabular-nums text-slate-900">{inr(wallet.total_debits)}</dd></div>
                  <div className="flex items-center justify-between py-2"><dt className="text-slate-600">Withdrawn so far</dt><dd className="font-semibold tabular-nums text-slate-900">{inr(wallet.withdrawn_total)}</dd></div>
                  <div className="flex items-center justify-between py-2"><dt className="text-slate-600">Pending withdrawal requests</dt><dd className="font-semibold tabular-nums text-slate-900">{inr(wallet.pending_withdrawals)}</dd></div>
                </dl>
                <button
                  type="button"
                  onClick={() => setActiveTab('Payment History')}
                  className="w-full rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  View wallet transactions
                </button>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <div className="rounded-xl border border-slate-200 bg-white shadow-sm">
              <div className="border-b border-slate-200 px-5 py-4">
                <h3 className="font-semibold text-slate-900">Driver location</h3>
              </div>
              <div className="p-5">
                <div className="h-72 overflow-hidden rounded-lg border border-slate-200">
                  {loadError ? (
                    <div className="flex h-full items-center justify-center bg-slate-50 text-sm text-slate-500">Map unavailable.</div>
                  ) : !profile?.location ? (
                    <div className="flex h-full items-center justify-center bg-slate-50 text-sm text-slate-500">Live driver location is not available yet.</div>
                  ) : shouldLoadMap && HAS_VALID_GOOGLE_MAPS_KEY && isLoaded ? (
                    <GoogleMap
                      mapContainerStyle={mapContainerStyle}
                      center={mapCenter}
                      zoom={13}
                      options={{ streetViewControl: false, mapTypeControl: true, fullscreenControl: true }}
                    >
                      <MarkerF position={mapCenter} icon={vehicleMarkerIcon} />
                    </GoogleMap>
                  ) : (
                    <div className="flex h-full items-center justify-center bg-slate-50 text-sm text-slate-500">
                      {HAS_VALID_GOOGLE_MAPS_KEY ? 'Loading map...' : 'Configure `VITE_GOOGLE_MAPS_API_KEY` to show map.'}
                    </div>
                  )}
                </div>
                <div className="mt-3 flex items-center justify-between gap-3 text-xs text-slate-500">
                  <span>{profile?.vehicle?.type || 'Vehicle'} marker</span>
                  {profile?.location ? (
                    <span>{Number(profile.location.lat).toFixed(4)}, {Number(profile.location.lng).toFixed(4)}</span>
                  ) : null}
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white shadow-sm">
              <div className="border-b border-slate-200 px-5 py-4">
                <h3 className="font-semibold text-slate-900">Last 6 months</h3>
                <p className="mt-0.5 text-xs text-slate-500">Driver earnings and trips per month</p>
              </div>
              <div className="space-y-5 p-5">
                <div>
                  <p className="mb-2 text-xs font-semibold text-slate-600">Earnings (driver share)</p>
                  <div className="h-40 rounded-lg border border-slate-200 bg-slate-50 p-3">
                    <div className="relative h-full">
                      <ChartGrid height={130} />
                      <svg viewBox="0 0 400 130" className="absolute inset-0 h-full w-full">
                        <polyline fill="none" stroke="#16a34a" strokeWidth="2.5" points={buildLinePoints(chart.earnings || [], 400, 130)} />
                      </svg>
                    </div>
                  </div>
                  <div className="mt-2 grid grid-cols-6 text-xs text-slate-400">
                    {(chart.months || []).map((m, i) => (
                      <span key={m} className="text-center">
                        {m}
                        <span className="block text-[10px] text-slate-500">{inr((chart.earnings || [])[i])}</span>
                      </span>
                    ))}
                  </div>
                </div>
                <div>
                  <p className="mb-2 text-xs font-semibold text-slate-600">Trips</p>
                  <div className="h-40 rounded-lg border border-slate-200 bg-slate-50 p-3">
                    <div className="relative h-full">
                      <ChartGrid height={130} />
                      <svg viewBox="0 0 400 130" className="absolute inset-0 h-full w-full">
                        <polyline fill="none" stroke="#16a34a" strokeWidth="2.5" points={buildLinePoints(chart.trips?.completed || [], 400, 130)} />
                        <polyline fill="none" stroke="#18181b" strokeWidth="2.5" points={buildLinePoints(chart.trips?.cancelled || [], 400, 130)} />
                      </svg>
                    </div>
                  </div>
                  <div className="mt-2 grid grid-cols-6 text-xs text-slate-400">
                    {(chart.months || []).map((m, i) => (
                      <span key={m} className="text-center">
                        {m}
                        <span className="block text-[10px] text-slate-500">{(chart.trips?.completed || [])[i] || 0} / {(chart.trips?.cancelled || [])[i] || 0}</span>
                      </span>
                    ))}
                  </div>
                  <div className="mt-2 flex items-center gap-4 text-xs text-slate-500">
                    <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-green-600" /> Completed</span>
                    <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-zinc-900" /> Cancelled</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
};

export default DriverDetails;
  const buildLinePoints = (values, width, height, padding = 16) => {
    if (!values.length) return '';
    const maxValue = Math.max(...values, 1);
    const stepX = (width - padding * 2) / (values.length - 1 || 1);
    return values
      .map((value, index) => {
        const x = padding + index * stepX;
        const y = height - padding - (Number(value) / maxValue) * (height - padding * 2);
        return `${x},${y}`;
      })
      .join(' ');
  };

  const ChartGrid = ({ height = 180 }) => (
    <svg viewBox={`0 0 400 ${height}`} className="w-full h-full">
      {[0, 1, 2, 3].map((i) => (
        <line
          key={i}
          x1="24"
          x2="376"
          y1={24 + i * ((height - 48) / 3)}
          y2={24 + i * ((height - 48) / 3)}
          stroke="#e5e7eb"
          strokeDasharray="4 4"
        />
      ))}
    </svg>
  );



