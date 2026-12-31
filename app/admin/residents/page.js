"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Card,
  Badge,
  Button,
  Input,
  Select,
  PageHeader,
  SearchInput,
  FilterBar,
  DataTableFooter,
  Modal,
  Table,
  DocumentPreviewModal,
} from "@/components";
import styles from "./page.module.css";
import { realtimeHelpers, supabase } from '@/lib/supabaseClient';
import { clearClientCachePrefix, getClientCache, getAdminCacheKey, setClientCache } from '@/lib/clientCache';
import { getCooldownInfo, parseDateInput } from '@/lib/requestCooldown';
import {
  buildEligibilityByResidentId,
  buildEligibilityMaps,
  getResidentEligibility,
} from '@/lib/residentEligibility';
import {
  formatCardDate,
  openBeneficiaryIdPrintWindow,
  renderBeneficiaryIdCard,
} from '@/lib/beneficiaryIdCard.client';
import {
  BENEFICIARY_SECTOR_OPTIONS,
  buildSectorPairFromSource,
  deriveSectorFlags,
  getSecondarySectorOptions,
  getSectorLabel,
} from '@/lib/beneficiarySectors';

const statusOptions = [
  { value: "", label: "All Status" },
  { value: "Active", label: "Active" },
  { value: "Expiring Soon", label: "Expiring Soon" },
  { value: "Expired", label: "Expired" },
  { value: "Renewal Pending", label: "Renewal Pending" },
];

const registrationTypeOptions = [
  { value: "", label: "All" },
  { value: "Online", label: "Online" },
  { value: "Walk-In", label: "Walk-In" },
];

const LOCKED_CITIZENSHIP = 'Filipino';
const SEARCH_DEBOUNCE_MS = 300;
const RESIDENTS_ELIGIBILITY_CACHE_KEY = 'admin-residents:eligibility';
const getResidentsCacheKey = ({ page, pageSize, searchTerm, registrationTypeFilter, sectorFilter, qrFilter, sortBy }) =>
  getAdminCacheKey(`admin-residents:list:${page}:${pageSize}:${searchTerm}:${registrationTypeFilter}:${sectorFilter}:${qrFilter}:${sortBy}`);
const RESIDENTS_CACHE_MAX_AGE = 30_000;
const RESIDENTS_ELIGIBILITY_CACHE_MAX_AGE = 60_000;

const sectorOptions = [
  { value: "", label: "All Sectors" },
  { value: "PWD", label: "PWD" },
  { value: "Senior Citizen", label: "Senior Citizen" },
  { value: "Solo Parent", label: "Solo Parent" },
];

const qrOptions = [
  { value: "", label: "All QR" },
  { value: "Valid", label: "Valid" },
  { value: "Expiring Soon", label: "Expiring Soon" },
  { value: "Expired", label: "Expired" },
  { value: "No QR", label: "No QR" },
];

const eligibilityOptions = [
  { value: "", label: "All Eligibility" },
  { value: "eligible", label: "Eligible" },
  { value: "not_eligible", label: "Not Eligible" },
];

const sortOptions = [
  { value: "name_asc", label: "Name (A–Z)" },
  { value: "name_desc", label: "Name (Z–A)" },
  { value: "control_desc", label: "Control No. (Newest–Oldest)" },
  { value: "control_asc", label: "Control No. (Oldest–Newest)" },
  { value: "created_desc", label: "Date Created (Newest First)" },
  { value: "created_asc", label: "Date Created (Oldest First)" },
];

const sexOptions = [
  { value: "male", label: "Male" },
  { value: "female", label: "Female" },
];

const shouldUseInAppPreview = () =>
  typeof window !== 'undefined' &&
  window.matchMedia('(max-width: 1024px), (pointer: coarse)').matches;

const civilStatusOptions = [
  { value: "single", label: "Single" },
  { value: "married", label: "Married" },
  { value: "widowed", label: "Widowed" },
  { value: "separated", label: "Separated" },
  { value: "annulled", label: "Annulled" },
];

const purokOptions = [
  { value: '1A', label: '1A' },
  { value: '1B', label: '1B' },
  { value: '2', label: '2' },
  { value: '3A', label: '3A' },
  { value: '3B', label: '3B' },
  { value: '3C', label: '3C' },
  { value: '3D', label: '3D' },
  { value: '3E', label: '3E' },
  { value: '3F', label: '3F' },
  { value: '4A', label: '4A' },
  { value: '4B', label: '4B' },
  { value: '4C', label: '4C' },
  { value: '4D', label: '4D' },
  { value: '4E', label: '4E' },
  { value: '5A', label: '5A' },
  { value: '5A1', label: '5A1' },
  { value: '5A2', label: '5A2' },
  { value: '5B', label: '5B' },
  { value: '5C', label: '5C' },
  { value: '5D', label: '5D' },
  { value: '5E', label: '5E' },
  { value: '5F', label: '5F' },
  { value: '6A', label: '6A' },
  { value: '6A EXT.', label: '6A EXT.' },
  { value: '6B1', label: '6B1' },
  { value: '6B2', label: '6B2' },
  { value: '6C1', label: '6C1' },
  { value: '6C2', label: '6C2' },
  { value: '6D', label: '6D' },
  { value: '6E', label: '6E' },
  { value: '7', label: '7' },
];

function formatDate(dateString) {
  if (!dateString) return "-";
  const date = new Date(dateString);
  return date.toLocaleString("en-PH", {
    year: "numeric",
    month: "short",
    day: "2-digit",
  });
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

// Ensures values used in <input type="date" /> are always YYYY-MM-DD.
function toDateInputValue(value) {
  if (!value) return '';
  const s = String(value).trim();

  // Already ISO date
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);

  // Common formatted date: MM/DD/YYYY
  const mdy = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (mdy) {
    const mm = pad2(mdy[1]);
    const dd = pad2(mdy[2]);
    const yyyy = mdy[3];
    return `${yyyy}-${mm}-${dd}`;
  }

  // Fallback: parseable date string (avoid timezone shifting by using local parts)
  const d = new Date(s);
  if (!Number.isNaN(d.getTime())) {
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  }

  return '';
}

function buildFullName(resident) {
  if (!resident) return "-";
  const parts = [resident.first_name, resident.middle_name, resident.last_name].filter(Boolean);
  const name = parts.join(" ").trim();
  return name || "-";
}

function getResidentInitials(resident) {
  const initials = [resident?.first_name, resident?.last_name]
    .map((value) => String(value || '').trim().charAt(0))
    .filter(Boolean)
    .join('')
    .toUpperCase();
  return initials || 'B';
}

function displayValue(v) {
  const s = String(v ?? '').trim();
  return s || '-';
}

function formatAddressLine(resident) {
  if (!resident) return '-';

  const houseNo = String(resident.house_no ?? '').trim();
  const purok = String(resident.purok ?? '').trim();
  const barangay = String(resident.barangay ?? '').trim();
  const city = String(resident.city ?? '').trim();

  const parts = [];
  if (houseNo) parts.push(houseNo);
  if (purok) parts.push(`Purok ${purok}`);
  if (barangay) parts.push(barangay);
  if (city) parts.push(city);

  return parts.length ? parts.join(', ') : '-';
}

function computeAgeFromBirthday(birthday) {
  if (!birthday) return null;
  const d = new Date(birthday);
  if (Number.isNaN(d.getTime())) return null;

  const now = new Date();
  let age = now.getFullYear() - d.getFullYear();
  const m = now.getMonth() - d.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < d.getDate())) {
    age -= 1;
  }
  return age >= 0 ? age : null;
}

function getSectorBadges(resident) {
  if (!resident) return [];
  const pair = buildSectorPairFromSource(resident);
  const sectors = [getSectorLabel(pair.primarySector), getSectorLabel(pair.secondarySector)].filter(Boolean);
  const present = new Set(sectors);
  if (resident.is_pwd && !present.has("PWD")) sectors.push("PWD");
  if (resident.is_senior_citizen && !present.has("Senior Citizen")) sectors.push("Senior Citizen");
  if (resident.is_solo_parent && !present.has("Solo Parent")) sectors.push("Solo Parent");
  return sectors;
}

function getSectorClassificationLabels(resident) {
  const pair = buildSectorPairFromSource(resident || {});
  return {
    primary: getSectorLabel(pair.primarySector) || 'Not assigned',
    secondary: getSectorLabel(pair.secondarySector) || 'None',
  };
}

function asArray(value) {
  return Array.isArray(value) ? value.filter((item) => item && typeof item === 'object') : [];
}

function asPositiveInt(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

async function readJsonSafe(response) {
  try {
    return await response.json();
  } catch {
    return { ok: false, data: null, error: 'Server returned an invalid response.' };
  }
}

function getApiError(payload, fallback) {
  return String(payload?.error || payload?.message || fallback || 'Request failed.');
}

export default function ResidentsPage() {
  const router = useRouter();
  const [searchTerm, setSearchTerm] = useState("");
  const [debouncedSearchTerm, setDebouncedSearchTerm] = useState("");
  const [registrationTypeFilter, setRegistrationTypeFilter] = useState("");
  const [sectorFilter, setSectorFilter] = useState("");
  const [qrFilter, setQrFilter] = useState("");
  const [eligibilityFilter, setEligibilityFilter] = useState("");
  const [sortBy, setSortBy] = useState("created_desc");
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const [residents, setResidents] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, pageSize: 25, total: 0, totalPages: 1 });
  const [loading, setLoading] = useState(true);
  const [eligibilityByResidentId, setEligibilityByResidentId] = useState({});
  const [eligibilityMaps, setEligibilityMaps] = useState(() => buildEligibilityMaps([]));
  const [eligibilityLoading, setEligibilityLoading] = useState(true);
  const [selectedResident, setSelectedResident] = useState(null);
  const [processing, setProcessing] = useState(false);
  const [resetPassword, setResetPassword] = useState('');
  const [resetPasswordConfirm, setResetPasswordConfirm] = useState('');
  const [resetAdminPassword, setResetAdminPassword] = useState('');
  const [resetModalOpen, setResetModalOpen] = useState(false);
  const [verifyResetOpen, setVerifyResetOpen] = useState(false);
  const [verifyResetProcessing, setVerifyResetProcessing] = useState(false);
  const [editVerifyOpen, setEditVerifyOpen] = useState(false);
  const [editVerifyProcessing, setEditVerifyProcessing] = useState(false);
  const [editAdminPassword, setEditAdminPassword] = useState('');
  const [issuingCard, setIssuingCard] = useState(false);
  const [issuedCard, setIssuedCard] = useState(null); // { token, card, qrUrl, cardImageUrl, action }
  const [cardModalOpen, setCardModalOpen] = useState(false);
  const [alertState, setAlertState] = useState({
    open: false,
    title: '',
    message: '',
    subject: '',
    tone: '',
  });

  const [isAdmin, setIsAdmin] = useState(false);
  const [residentDetails, setResidentDetails] = useState(null); // { resident, signup }
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyRequests, setHistoryRequests] = useState([]);
  const [realtimeRefreshKey, setRealtimeRefreshKey] = useState(0);

  const [editProfileOpen, setEditProfileOpen] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [editErrors, setEditErrors] = useState({ contact_number: '' });
  const [documentPreview, setDocumentPreview] = useState({ open: false, url: '', path: '' });
  const residentsRequestSeqRef = useRef(0);
  const [editForm, setEditForm] = useState({
    first_name: '',
    middle_name: '',
    last_name: '',
    birthday: '',
    birthplace: '',
    sex: '',
    citizenship: LOCKED_CITIZENSHIP,
    civil_status: '',
    representative_name: '',
    representative_contact: '',
    representative_relationship: '',
    representative_valid_id_url: '',
    contact_number: '',
    house_no: '',
    purok: '',
    barangay: '',
    city: '',
    is_pwd: false,
    is_senior_citizen: false,
    is_solo_parent: false,
    primary_sector: '',
    secondary_sector: '',
    status: 'Active',
  });

  const openAlert = ({ title, message, subject = '', tone = '' }) => {
    setAlertState({ open: true, title, message, subject, tone });
  };

  const openDocumentPreview = (url, path = '') => {
    setDocumentPreview({
      open: true,
      url: String(url || ''),
      path: String(path || ''),
    });
  };

  const closeDocumentPreview = () => {
    setDocumentPreview({ open: false, url: '', path: '' });
  };

  const closeAlert = () => {
    setAlertState((prev) => ({ ...prev, open: false }));
  };

  const formatHistoryDate = (value) => {
    if (!value) return '-';
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return '-';
    return d.toLocaleDateString('en-PH', { year: 'numeric', month: 'short', day: '2-digit' });
  };

  const formatAmount = (value) =>
    (Number(value) || 0).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  const getAssistanceTypeLabel = (row) => {
    const value = row?.assistance_type || row?.service_type || row?.other_service || '';
    const label = String(value || '').trim();
    return label || 'Assistance';
  };

  const getHistoryTypeBadge = (type) => {
    const variants = {
      'Medicine Assistance': 'green',
      'Confinement Assistance': 'blue',
      'Burial Assistance': 'purple',
      Others: 'secondary',
    };
    return <Badge variant={variants[type] || 'default'}>{type}</Badge>;
  };

  const formatEligibilityDate = (value) => {
    const parsed = parseDateInput(value);
    if (!parsed) return null;
    return parsed.toLocaleDateString('en-PH', { year: 'numeric', month: 'short', day: '2-digit' });
  };

  const getEligibilityBadge = (info) => {
    if (!info) return <Badge variant="secondary">—</Badge>;

    if (info.isEligible || info.status === 'Eligible') {
      return <Badge variant="success">Eligible</Badge>;
    }

    return <Badge variant="danger">Not Eligible</Badge>;
  };

  const getEligibleAgainText = (info) => {
    if (!info || info.isEligible || info.status === 'Eligible') return null;
    const eligibleOn = formatEligibilityDate(info.nextEligibleDate);
    return eligibleOn ? `Eligible again: ${eligibleOn}` : null;
  };

  const renderEligibleAgainText = (info) => {
    const text = getEligibleAgainText(info);
    return text ? <span className={styles.eligibleAgainText}>{text}</span> : null;
  };

  const getRowEligibility = (residentId) => {
    if (eligibilityByResidentId[residentId]) {
      return eligibilityByResidentId[residentId];
    }
    return getResidentEligibility(residentId, eligibilityMaps);
  };

  const getCooldownHint = (eligibility) => {
    if (!eligibility || eligibility.canCreateRequest) return null;
    if (eligibility.blockReason === 'active') {
      return eligibility.activeRequest?.status === 'Approved'
        ? 'An approved request is waiting to be released.'
        : 'A request is still under review.';
    }
    if (eligibility.blockReason === 'incomplete') {
      return 'Edit and resubmit the existing incomplete request.';
    }
    const info = eligibility.cooldownInfo;
    if (info?.nextEligibleDate) {
      return `${info.daysRemaining} day(s) remaining • Eligible on ${formatEligibilityDate(info.nextEligibleDate)}`;
    }
    if (info?.daysRemaining > 0) {
      return `${info.daysRemaining} day(s) remaining before the next request.`;
    }
    return 'Not eligible for a new request yet.';
  };

  const renderNewRequestAction = (row) => {
    const residentId = row?.id ? String(row.id) : '';
    const eligibility = getRowEligibility(residentId);
    const canRequest = !eligibilityLoading && eligibility.canCreateRequest;
    const isLocked = !eligibilityLoading && !canRequest;
    const requestIcon = canRequest ? (
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round">
        <path d="M12 5v14" />
        <path d="M5 12h14" />
      </svg>
    ) : (
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round">
        <rect x="5" y="11" width="14" height="10" rx="2" />
        <path d="M8 11V8a4 4 0 0 1 8 0v3" />
      </svg>
    );

    return (
      <Button
        size="small"
        className={`${styles.actionButton} ${styles.requestActionButton} ${isLocked ? styles.lockedRequestActionButton : ''}`}
        icon={requestIcon}
        disabled={eligibilityLoading}
        href={canRequest && residentId ? `/admin/registration?residentId=${encodeURIComponent(residentId)}` : undefined}
        onClick={
          isLocked
            ? () => {
                openAlert({
                  title: 'Request locked',
                  subject: buildFullName(row),
                  message: getCooldownHint(eligibility),
                  tone: 'locked',
                });
              }
            : undefined
        }
      >
        {eligibilityLoading ? 'Checking' : canRequest ? 'Request' : 'Locked'}
      </Button>
    );
  };

  const handleSearchChange = (value) => {
    setSearchTerm(value);
    setPagination((prev) => (prev.page === 1 ? prev : { ...prev, page: 1 }));
  };

  useEffect(() => {
    const timeoutId = window.setTimeout(() => {
      setDebouncedSearchTerm(searchTerm.trim());
    }, SEARCH_DEBOUNCE_MS);

    return () => window.clearTimeout(timeoutId);
  }, [searchTerm]);

  useEffect(() => {
    setPagination((prev) => ({ ...prev, page: 1 }));
  }, [registrationTypeFilter, sectorFilter, qrFilter, eligibilityFilter, sortBy]);

  useEffect(() => {
    try {
      const raw = typeof window !== 'undefined' ? window.localStorage.getItem('adminUser') : null;
      const user = raw ? JSON.parse(raw) : null;
      setIsAdmin(user?.role === 'Admin');
    } catch {
      setIsAdmin(false);
    }

    fetchResidents();
  // fetchResidents is intentionally kept as the existing page loader; realtimeRefreshKey re-runs it.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    pagination.page,
    pagination.pageSize,
    debouncedSearchTerm,
    registrationTypeFilter,
    sectorFilter,
    qrFilter,
    sortBy,
    realtimeRefreshKey,
  ]);

  useEffect(() => {
    if (!supabase) return undefined;

    const refresh = () => {
      clearClientCachePrefix('admin-');
      clearClientCachePrefix('beneficiary-dashboard:');
      setRealtimeRefreshKey((value) => value + 1);
    };
    const channels = [
      realtimeHelpers.subscribeToTable('residents', refresh),
      realtimeHelpers.subscribeToTable('account_requests', refresh),
      realtimeHelpers.subscribeToTable('assistance_requests', refresh),
    ].filter(Boolean);

    return () => {
      channels.forEach((channel) => {
        realtimeHelpers.unsubscribe(channel);
      });
    };
  }, []);

  const getAuthHeaders = async () => {
    if (!supabase) throw new Error('Supabase client not initialized.');

    const { data, error } = await supabase.auth.getSession();
    let session = data?.session;

    const isExpired = session?.expires_at ? session.expires_at * 1000 <= Date.now() + 5000 : false;
    if (!error && session && !isExpired) {
      return { Authorization: `Bearer ${session.access_token}` };
    }

    // Session can be stale in memory; attempt refresh before failing.
    const { data: refreshData, error: refreshError } = await supabase.auth.refreshSession();
    session = refreshData?.session;
    if (refreshError || !session) throw new Error('Not authenticated. Please log in again.');

    return { Authorization: `Bearer ${session.access_token}` };
  };

  const fetchResidents = async () => {
    const eligibilityCacheKey = getAdminCacheKey(RESIDENTS_ELIGIBILITY_CACHE_KEY);
    const cacheKey = getResidentsCacheKey({
      page: pagination.page,
      pageSize: pagination.pageSize,
      searchTerm: debouncedSearchTerm,
      registrationTypeFilter,
      sectorFilter,
      qrFilter,
      sortBy,
    });
    const cached = getClientCache(cacheKey, { maxAge: RESIDENTS_CACHE_MAX_AGE });
    const cachedEligibility = getClientCache(eligibilityCacheKey, {
      maxAge: RESIDENTS_ELIGIBILITY_CACHE_MAX_AGE,
    });
    const hasCachedData = !!cached;
    const hasFreshEligibility = !!cachedEligibility?.isFresh;

    if (cached) {
      setResidents(asArray(cached.value?.residents));
      setPagination((prev) => ({ ...prev, ...(cached.value?.pagination || {}) }));
      setEligibilityMaps(
        cachedEligibility?.value?.eligibilityMaps ||
          cached.value?.eligibilityMaps ||
          buildEligibilityMaps([]),
      );
      setEligibilityByResidentId(
        cachedEligibility?.value?.eligibilityByResidentId ||
          cached.value?.eligibilityByResidentId ||
          {},
      );
      setLoading(false);
      setEligibilityLoading(false);

      if (cached.isFresh) return;
    } else if (cachedEligibility?.value) {
      setEligibilityMaps(cachedEligibility.value.eligibilityMaps || buildEligibilityMaps([]));
      setEligibilityByResidentId(cachedEligibility.value.eligibilityByResidentId || {});
      setEligibilityLoading(false);
    } else {
      setEligibilityLoading(true);
    }

    const requestSeq = ++residentsRequestSeqRef.current;

    try {
      const headers = await getAuthHeaders();
      const params = new URLSearchParams({
        page: String(pagination.page),
        pageSize: String(pagination.pageSize),
        sortBy,
      });
      if (debouncedSearchTerm) params.set('search', debouncedSearchTerm);
      if (registrationTypeFilter) params.set('registrationType', registrationTypeFilter);
      if (sectorFilter) params.set('sector', sectorFilter);
      if (qrFilter) params.set('qrValidity', qrFilter);
      const residentsPromise = fetch(`/api/residents?${params.toString()}`, { headers });
      const eligibilityPromise = hasFreshEligibility
        ? Promise.resolve(null)
        : fetch('/api/assistance-requests/eligibility', { headers });
      const [residentsResponse, requestsResponse] = await Promise.all([residentsPromise, eligibilityPromise]);

      const residentsResult = await readJsonSafe(residentsResponse);
      const requestsResult = requestsResponse ? await readJsonSafe(requestsResponse) : null;

      if (requestSeq !== residentsRequestSeqRef.current) return;

      if (!residentsResponse.ok || residentsResult.error) {
        throw new Error(getApiError(residentsResult, 'Failed to fetch beneficiaries.'));
      }

      const nextResidents = asArray(residentsResult.data);
      const nextPagination = {
        page: asPositiveInt(residentsResult.meta?.page, pagination.page),
        pageSize: asPositiveInt(residentsResult.meta?.pageSize, pagination.pageSize),
        total: Math.max(0, Number(residentsResult.meta?.total ?? nextResidents.length) || 0),
        totalPages: Math.max(1, Number(residentsResult.meta?.totalPages || 1) || 1),
      };
      let nextEligibilityMaps =
        cachedEligibility?.value?.eligibilityMaps ||
        cached?.value?.eligibilityMaps ||
        buildEligibilityMaps([]);
      let nextEligibilityByResidentId =
        cachedEligibility?.value?.eligibilityByResidentId ||
        cached?.value?.eligibilityByResidentId ||
        {};

      if (!requestsResponse) {
        // Reuse the dedicated eligibility cache while searching/paginating.
      } else if (!requestsResponse.ok || requestsResult.error) {
        console.warn('Failed to load request eligibility:', getApiError(requestsResult, 'Unknown error'));
      } else {
        const requestRows = asArray(requestsResult.data);
        const { maps, byId } = buildEligibilityByResidentId(requestRows);
        nextEligibilityMaps = maps;
        nextEligibilityByResidentId = byId;
        setClientCache(eligibilityCacheKey, {
          eligibilityMaps: nextEligibilityMaps,
          eligibilityByResidentId: nextEligibilityByResidentId,
        });
      }

      setResidents(nextResidents);
      setPagination((prev) => ({ ...prev, ...nextPagination }));
      setEligibilityMaps(nextEligibilityMaps);
      setEligibilityByResidentId(nextEligibilityByResidentId);
      setClientCache(cacheKey, {
        residents: nextResidents,
        pagination: nextPagination,
        eligibilityMaps: nextEligibilityMaps,
        eligibilityByResidentId: nextEligibilityByResidentId,
      });
    } catch (error) {
      if (requestSeq !== residentsRequestSeqRef.current) return;
      console.warn('Failed to fetch beneficiaries:', error?.message || error);
      if (!hasCachedData) {
        openAlert({
          title: 'Load failed',
          message: error?.message || 'Failed to fetch beneficiaries.',
        });
        setResidents([]);
        setEligibilityMaps(buildEligibilityMaps([]));
        setEligibilityByResidentId({});
      }
    } finally {
      if (requestSeq === residentsRequestSeqRef.current && !hasCachedData) {
        setLoading(false);
        setEligibilityLoading(false);
      }
    }
  };

  const normalizeContactNumber = (input) => {
    const digits = String(input || '').replace(/\D/g, '');

    if (digits.length === 12 && digits.startsWith('63')) {
      return `0${digits.slice(2)}`;
    }

    if (digits.length === 10) {
      return `0${digits}`;
    }

    if (digits.length > 11) {
      return digits.slice(-11);
    }

    return digits;
  };

  const fetchResidentDetails = async (residentId) => {
    if (!residentId) return;

    setDetailsLoading(true);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch(`/api/residents/${residentId}`, {
        headers,
      });

      const json = await readJsonSafe(res);
      if (!res.ok || json?.error) {
        throw new Error(getApiError(json, 'Failed to load beneficiary details.'));
      }

      setResidentDetails(json?.data && typeof json.data === 'object' ? json.data : null);
    } catch (err) {
      console.warn('Failed to load beneficiary details:', err?.message || err);
      setResidentDetails(null);
      openAlert({ title: 'Load failed', message: err?.message || 'Failed to load beneficiary details.' });
    } finally {
      setDetailsLoading(false);
    }
  };

  const loadHistory = async (residentId) => {
    if (!residentId) return;
    setHistoryLoading(true);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch(
        `/api/assistance-requests?residentId=${encodeURIComponent(residentId)}&status=Released`,
        { headers },
      );
      const json = await readJsonSafe(res);
      if (!res.ok || json?.error) {
        throw new Error(getApiError(json, 'Failed to load assistance history.'));
      }
      const rows = asArray(json?.data);
      const released = rows.filter(
        (row) => String(row?.status || '').toLowerCase() === 'released',
      );
      const normalized = released
        .map((row) => ({
          ...row,
          _historyTime: new Date(row?.request_date || row?.created_at || 0).getTime() || 0,
        }))
        .sort((a, b) => b._historyTime - a._historyTime);
      setHistoryRequests(normalized);
    } catch (err) {
      console.warn('Failed to load assistance history:', err?.message || err);
      setHistoryRequests([]);
      openAlert({
        title: 'Load failed',
        message: err?.message || 'Failed to load assistance history.',
      });
    } finally {
      setHistoryLoading(false);
    }
  };

  const handleOpenHistory = () => {
    if (!selectedResident) return;
    setHistoryOpen(true);
    loadHistory(selectedResident.id);
  };

  const handleCloseHistory = () => {
    setHistoryOpen(false);
    setHistoryRequests([]);
    setHistoryLoading(false);
  };

  const openDocument = async (pathOrUrl) => {
    if (!pathOrUrl) return;

    try {
      if (/^https?:\/\//i.test(pathOrUrl)) {
        openDocumentPreview(pathOrUrl, pathOrUrl);
        return;
      }

      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData?.session?.access_token;
      if (!token) throw new Error('Please sign in again.');

      const res = await fetch(`/api/documents/view?path=${encodeURIComponent(pathOrUrl)}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = await readJsonSafe(res);

      if (!res.ok || json?.error) {
        throw new Error(getApiError(json, 'Unable to open document.'));
      }

      const url = json?.data?.url;
      if (!url) throw new Error('Unable to open document.');

      openDocumentPreview(url, pathOrUrl);
    } catch (err) {
      openAlert({
        title: 'Open document failed',
        message: err?.message || 'Unable to open the uploaded ID. Please try again.',
      });
    }
  };

  useEffect(() => {
    if (!selectedResident) {
      setResidentDetails(null);
      setDetailsLoading(false);
      setHistoryRequests([]);
      setHistoryLoading(false);
      return;
    }

    fetchResidentDetails(selectedResident.id);
    setHistoryRequests([]);
    loadHistory(selectedResident.id);
  }, [selectedResident, isAdmin]);

  const cooldownInfo = useMemo(() => {
    if (selectedResident?.id) {
      const rowEligibility =
        eligibilityByResidentId[selectedResident.id] ||
        getResidentEligibility(selectedResident.id, eligibilityMaps);
      if (rowEligibility?.blockReason === 'active') {
        return rowEligibility.cooldownInfo;
      }
    }

    const latestReleased = historyRequests[0];
    const lastRequestDate = latestReleased?.request_date || latestReleased?.created_at || null;
    return getCooldownInfo(lastRequestDate);
  }, [historyRequests, selectedResident, eligibilityByResidentId, eligibilityMaps]);

  const openEditProfile = () => {
    if (!isAdmin || !selectedResident) {
      openAlert({ title: 'Forbidden', message: 'Only Admin accounts can edit beneficiary profiles.' });
      return;
    }

    const base = residentDetails?.resident || selectedResident;
    const sectorPair = buildSectorPairFromSource(base);
    const sectorFlags = deriveSectorFlags(sectorPair.primarySector, sectorPair.secondarySector);

    setEditErrors({ contact_number: '' });
    setEditForm({
      first_name: base.first_name || '',
      middle_name: base.middle_name || '',
      last_name: base.last_name || '',
      birthday: toDateInputValue(base.birthday),
      birthplace: base.birthplace || '',
      sex: base.sex || '',
      citizenship: LOCKED_CITIZENSHIP,
      civil_status: base.civil_status || '',
      representative_name: base.representative_name || '',
      representative_contact: base.representative_contact || '',
      representative_relationship: base.representative_relationship || '',
      representative_valid_id_url: base.representative_valid_id_url || '',
      contact_number: base.contact_number || '',
      house_no: base.house_no || '',
      purok: base.purok || '',
      barangay: base.barangay || '',
      city: base.city || '',
      primary_sector: sectorPair.primarySector,
      secondary_sector: sectorPair.secondarySector,
      is_pwd: sectorFlags.is_pwd,
      is_senior_citizen: sectorFlags.is_senior_citizen,
      is_solo_parent: sectorFlags.is_solo_parent,
      status: base.status || 'Active',
    });

    setEditProfileOpen(true);
  };

  const handleEditChange = (e) => {
    const { name, type, checked, value } = e.target;
    const nextValue = type === 'checkbox' ? checked : value;

    if (name === 'primary_sector' || name === 'secondary_sector') {
      setEditForm((prev) => {
        const nextPrimary = name === 'primary_sector' ? value : prev.primary_sector;
        let nextSecondary = name === 'secondary_sector' ? value : prev.secondary_sector;
        if (nextPrimary && nextSecondary === nextPrimary) nextSecondary = '';
        const flags = deriveSectorFlags(nextPrimary, nextSecondary);
        return {
          ...prev,
          primary_sector: nextPrimary,
          secondary_sector: nextSecondary,
          is_pwd: flags.is_pwd,
          is_senior_citizen: flags.is_senior_citizen,
          is_solo_parent: flags.is_solo_parent,
        };
      });
      return;
    }

    if (name === 'representative_contact') {
      setEditForm((prev) => ({ ...prev, representative_contact: String(value || '').replace(/\D/g, '').slice(0, 11) }));
      return;
    }

    if (name === 'contact_number' && editErrors.contact_number) {
      setEditErrors((prev) => ({ ...prev, contact_number: '' }));
    }

    setEditForm((prev) => ({ ...prev, [name]: nextValue }));
  };

  const handleSaveProfile = async () => {
    if (!selectedResident || savingProfile) return;

    const contact = normalizeContactNumber(editForm.contact_number);
    if (!contact || contact.length !== 11) {
      setEditErrors({ contact_number: 'Contact number must be 11 digits.' });
      return;
    }
    if (editForm.representative_contact && String(editForm.representative_contact).trim().length !== 11) {
      openAlert({ title: 'Save failed', message: 'Guardian/Representative contact number must be exactly 11 digits.' });
      return;
    }

    if (!editForm.first_name?.trim() || !editForm.last_name?.trim()) {
      openAlert({ title: 'Save failed', message: 'First name and last name are required.' });
      return;
    }
    if (!editForm.primary_sector) {
      openAlert({ title: 'Save failed', message: 'Primary Sector is required.' });
      return;
    }

    setSavingProfile(true);
    try {
      const headers = await getAuthHeaders();
      const res = await fetch(`/api/residents/${selectedResident.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify({
          ...editForm,
          citizenship: LOCKED_CITIZENSHIP,
          contact_number: contact,
        }),
      });

      const json = await readJsonSafe(res);

      if (!res.ok) {
        const msg = getApiError(json, 'Failed to update beneficiary profile.');

        // Show contact-number uniqueness/validation problems inline
        if (res.status === 409 || /contact number/i.test(msg) || /already in use/i.test(msg) || /duplicate/i.test(msg)) {
          setEditErrors({ contact_number: msg });
          return;
        }

        throw new Error(msg);
      }

      // If server accepted the save but key fields remain blank, surface it loudly.
      const attempted = {
        birthplace: editForm.birthplace,
        sex: editForm.sex,
        citizenship: LOCKED_CITIZENSHIP,
        civil_status: editForm.civil_status,
      };

      if (json?.error) {
        throw new Error(json.error);
      }

      const updated = json?.data;

      if (updated?.id) {
        clearClientCachePrefix('admin-');
        setResidents((prev) => asArray(prev).map((r) => (r.id === updated.id ? { ...r, ...updated } : r)));
        setSelectedResident((prev) => (prev?.id === updated.id ? { ...prev, ...updated } : prev));
        setResidentDetails((prev) => (prev?.resident?.id === updated.id ? { ...prev, resident: { ...prev.resident, ...updated } } : prev));
      }

      const normalize = (v) => String(v ?? '').trim();
      const stillBlank =
        (normalize(attempted.birthplace) && !normalize(updated?.birthplace)) ||
        (normalize(attempted.sex) && !normalize(updated?.sex)) ||
        (normalize(attempted.citizenship) && !normalize(updated?.citizenship)) ||
        (normalize(attempted.civil_status) && !normalize(updated?.civil_status));

      if (stillBlank) {
        openAlert({
          title: 'Saved partially',
          message:
            'Some fields could not be saved (Birthplace / Sex / Citizenship / Civil Status).\n\n' +
            "Run in Supabase SQL Editor: NOTIFY pgrst, 'reload schema'; then try saving again.",
        });
        return;
      }

      setEditProfileOpen(false);
      openAlert({ title: 'Saved', message: 'Beneficiary profile updated successfully.' });
    } catch (err) {
      openAlert({ title: 'Save failed', message: err?.message || 'Unable to save changes.' });
    } finally {
      setSavingProfile(false);
    }
  };

  const filteredResidents = useMemo(() => {
    if (!eligibilityFilter) return residents;
    if (eligibilityLoading) return [];

    return residents.filter((resident) => {
      const eligibility =
        eligibilityByResidentId[resident.id] ||
        getResidentEligibility(resident.id, eligibilityMaps);
      return eligibilityFilter === 'eligible'
        ? eligibility.canCreateRequest
        : !eligibility.canCreateRequest;
    });
  }, [residents, eligibilityFilter, eligibilityLoading, eligibilityByResidentId, eligibilityMaps]);

  const historySummary = useMemo(() => {
    const totalCount = historyRequests.length;
    const totalAmount = historyRequests.reduce((sum, row) => sum + (Number(row?.amount) || 0), 0);
    const latest = historyRequests[0] || null;
    return {
      totalCount,
      totalAmount,
      lastDate: latest ? formatHistoryDate(latest.request_date || latest.created_at) : '-',
    };
  }, [historyRequests]);

  const historyColumns = [
    {
      key: 'controlNo',
      label: 'Control No.',
      render: (value) => <span className={styles.historyControlNo}>{value}</span>,
    },
    { key: 'requester', label: 'Requester' },
    { key: 'beneficiary', label: 'Beneficiary' },
    {
      key: 'type',
      label: 'Type',
      render: (value) => getHistoryTypeBadge(value),
    },
    { key: 'date', label: 'Date' },
    {
      key: 'amount',
      label: 'Amount',
      render: (value) => <span style={{ fontWeight: 600 }}>{value}</span>,
    },
    {
      key: 'status',
      label: 'Status',
      render: (value) => <Badge variant="success">{value}</Badge>,
    },
  ];

  const columns = [
    {
      key: "beneficiary",
      label: "Beneficiary",
      render: (_, row) => (
        <div>
          <div className={styles.tableBeneficiaryName}>{buildFullName(row)}</div>
          <div className={styles.tableBeneficiaryContact}>
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" />
            </svg>
            {row.contact_number || "-"}
          </div>
        </div>
      ),
    },
    {
      key: "control_number",
      label: "Control No.",
      render: (value) => (
        <span className={styles.controlNumberPill}>
          {value || "-"}
        </span>
      ),
    },
    {
      key: "sector",
      label: "Sector Classification",
      render: (_, row) => {
        const sectors = getSectorClassificationLabels(row);
        return (
          <div className={styles.badges}>
            <Badge variant="secondary">Primary: {sectors.primary}</Badge>
            <Badge variant="secondary">Secondary: {sectors.secondary}</Badge>
          </div>
        );
      },
    },
    {
      key: "address",
      label: "Address",
      render: (_, row) => (
        <div className={`${styles.tableMutedText} ${styles.tableAddress}`}>
          {formatAddressLine(row)}
        </div>
      ),
    },
    {
      key: "qr_validity",
      label: "QR Validity",
      render: (_, row) => {
        const status = String(row?.qr_validity || 'Not Setup');
        const variant =
          status === 'Valid'
            ? 'success'
            : status === 'Expiring Soon'
              ? 'warning'
              : status === 'Expired'
                ? 'danger'
              : status === 'No QR'
                ? 'secondary'
                : status === 'Not Setup'
                  ? 'secondary'
                  : status === 'Unavailable'
                    ? 'warning'
                    : 'secondary';

        return (
          <div className={styles.qrStatusCell}>
            <Badge variant={variant}>
              <span className={styles.badgeContent}>
                {status === 'Valid' && (
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="20 6 9 17 4 12"></polyline>
                  </svg>
                )}
                {status}
              </span>
            </Badge>
          </div>
        );
      },
    },
    {
      key: "registration_type",
      label: "Registration Type",
      render: (type) => (
        <Badge variant={type === "Online" ? "success" : "secondary"}>{type || "Walk-In"}</Badge>
      ),
    },
    {
      key: "created_at",
      label: "Created",
      render: (value) => <span className={styles.tableMutedText}>{formatDate(value)}</span>,
    },
    {
      key: 'eligibility',
      label: 'Eligibility',
      render: (_, row) => {
        if (eligibilityLoading) {
          return <span className={styles.eligibilityLoading}>Checking…</span>;
        }
        return getEligibilityBadge(getRowEligibility(row.id).cooldownInfo);
      },
    },
    {
      key: "actions",
      label: "Actions",
      render: (_, row) => (
        <div className={styles.rowActions}>
          <Button
            variant="secondary"
            size="small"
            className={`${styles.actionButton} ${styles.iconActionButton}`}
            title="View beneficiary details"
            icon={
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z" />
                <circle cx="12" cy="12" r="3" />
              </svg>
            }
            onClick={() => setSelectedResident(row)}
          >
            <span className={styles.srOnly}>View</span>
          </Button>
          {renderNewRequestAction(row)}
        </div>
      ),
    },
  ];

  const handleOpenReset = () => {
    setVerifyResetOpen(true);
  };

  const handleOpenEditVerify = () => {
    setEditVerifyOpen(true);
  };

  const handleCloseEditVerify = () => {
    if (editVerifyProcessing) return;
    setEditVerifyOpen(false);
    setEditAdminPassword('');
  };

  const handleContinueReset = async () => {
    if (!resetAdminPassword) {
      openAlert({ title: 'Verification required', message: 'Enter your admin password first.' });
      return;
    }

    setVerifyResetProcessing(true);
    try {
      const { data: authUserData, error: authUserError } = await supabase.auth.getUser();
      const adminEmail = authUserData?.user?.email;
      if (authUserError || !adminEmail) {
        throw new Error('Not authenticated. Please log in again.');
      }

      const { error: signInError } = await supabase.auth.signInWithPassword({
        email: adminEmail,
        password: resetAdminPassword,
      });
      if (signInError) {
        throw new Error('Admin password verification failed.');
      }

      setResetPassword('');
      setResetPasswordConfirm('');
      setResetModalOpen(true);
      setVerifyResetOpen(false);
    } catch (error) {
      const message = error.message || 'Invalid admin password.';
      openAlert({
        title: 'Verification failed',
        message: message === 'Unauthorized.'
          ? 'Your admin session has expired. Please log in again.'
          : message,
      });
    } finally {
      setVerifyResetProcessing(false);
    }
  };

  const handleContinueEditVerify = async () => {
    if (!editAdminPassword) {
      openAlert({ title: 'Verification required', message: 'Enter your admin password first.' });
      return;
    }

    setEditVerifyProcessing(true);
    try {
      const { data: authUserData, error: authUserError } = await supabase.auth.getUser();
      const adminEmail = authUserData?.user?.email;
      if (authUserError || !adminEmail) {
        throw new Error('Not authenticated. Please log in again.');
      }

      const { error: signInError } = await supabase.auth.signInWithPassword({
        email: adminEmail,
        password: editAdminPassword,
      });
      if (signInError) {
        throw new Error('Admin password verification failed.');
      }

      setEditVerifyOpen(false);
      setEditAdminPassword('');
      openEditProfile();
    } catch (error) {
      const message = error.message || 'Invalid admin password.';
      openAlert({
        title: 'Verification failed',
        message: message === 'Unauthorized.'
          ? 'Your admin session has expired. Please log in again.'
          : message,
      });
    } finally {
      setEditVerifyProcessing(false);
    }
  };

  const handleCloseReset = () => {
    setResetModalOpen(false);
    setVerifyResetOpen(false);
    setResetPassword('');
    setResetPasswordConfirm('');
    setResetAdminPassword('');
  };

  const handleConfirmReset = async () => {
    if (!selectedResident || processing) return;

    if (!resetPassword || resetPassword.length < 8) {
      openAlert({ title: 'Reset failed', message: 'Password must be at least 8 characters.' });
      return;
    }

    if (resetPassword !== resetPasswordConfirm) {
      openAlert({ title: 'Reset failed', message: 'Passwords do not match.' });
      return;
    }

    if (!resetAdminPassword) {
      openAlert({ title: 'Reset failed', message: 'Your password is required for verification.' });
      return;
    }

    setProcessing(true);
    try {
      const headers = await getAuthHeaders();
      const response = await fetch(`/api/residents/${selectedResident.id}/reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify({ newPassword: resetPassword }),
      });

      const result = await readJsonSafe(response);
      if (!response.ok || result?.success === false) {
        throw new Error(getApiError(result, 'Failed to reset password'));
      }

      handleCloseReset();
      openAlert({ title: 'Password reset', message: 'Beneficiary password updated successfully.' });
    } catch (error) {
      console.error('Reset resident password error:', error);
      openAlert({ title: 'Reset failed', message: error.message || 'Unknown error' });
    } finally {
      setProcessing(false);
    }
  };

  const canSaveResetPassword =
    resetPassword.length >= 8 &&
    resetPasswordConfirm.length >= 8 &&
    resetPassword === resetPasswordConfirm &&
    !processing;

  const handleOpenRenewalRequests = () => {
    if (!selectedResident?.id) return;
    router.push(
      `/admin/renewal-requests?residentId=${encodeURIComponent(selectedResident.id)}`,
    );
  };

  const handlePrintIdCard = async () => {
    if (!effectiveResident?.qr_card || issuingCard) return;

    const printWindow = window.open('', '_blank', 'width=520,height=760');
    if (!printWindow) {
      openAlert({
        title: 'Print preview blocked',
        message: 'Allow pop-ups for this site, then try printing the ID card again.',
      });
      return;
    }

    printWindow.document.write(`
      <!doctype html>
      <html>
        <head><title>Preparing Beneficiary ID</title></head>
        <body style="font-family: Arial, sans-serif; padding: 24px; color: #334155;">
          Preparing the beneficiary ID card…
        </body>
      </html>
    `);
    printWindow.document.close();

    setIssuingCard(true);
    try {
      const card = effectiveResident.qr_card;
      const cardReference = String(card.id || '').slice(0, 8).toUpperCase();
      const qrcodeMod = await import('qrcode');
      const QRCode = qrcodeMod.default ?? qrcodeMod;
      const qrUrl = await QRCode.toDataURL(cardReference, { margin: 1, width: 420 });
      const sectorLabel = getSectorBadges(effectiveResident).join(' / ') || 'General';
      const cardImageUrl = await renderBeneficiaryIdCard({
        qrUrl,
        fullName: buildFullName(effectiveResident),
        sectorLabel,
        cardReference,
        contactNumber: effectiveResident?.contact_number || '-',
        address: formatAddressLine(effectiveResident),
        issuedAt: card?.issued_at,
        expiresAt: card?.expires_at,
        profilePhotoUrl: effectiveResident?.profile_photo_url || null,
      });

      const opened = openBeneficiaryIdPrintWindow(cardImageUrl, printWindow);
      if (!opened) throw new Error('Unable to open the ID card print preview.');
    } catch (error) {
      if (!printWindow.closed) printWindow.close();
      const msg = String(error?.message || error || 'Unknown error');
      console.warn('Print ID card failed:', msg);
      openAlert({ title: 'Print failed', message: msg });
    } finally {
      setIssuingCard(false);
    }
  };

  const effectiveResident = selectedResident
    ? { ...selectedResident, ...(residentDetails?.resident || {}) }
    : residentDetails?.resident || null;
  const idCardExpiry = effectiveResident?.qr_card?.expires_at;
  const hasExistingIdCard = !!effectiveResident?.qr_card?.id;
  const canRenewIdCard = isAdmin && hasExistingIdCard;
  const signupInfo = residentDetails?.signup || null;
  const isOnlineRegistration = effectiveResident?.registration_type === 'Online';
  const isResidentActionModalOpen =
    historyOpen ||
    editVerifyOpen ||
    editProfileOpen ||
    verifyResetOpen ||
    resetModalOpen ||
    cardModalOpen ||
    documentPreview.open ||
    alertState.open;
  const isResidentDetailsOpen = !!selectedResident && !isResidentActionModalOpen;
  const residentControlNo = effectiveResident?.control_number || '-';
  const historyTableData = historyRequests.map((row) => ({
    id: row?.id || row?.control_number,
    controlNo: residentControlNo,
    requester: row?.requester_name || '-',
    beneficiary: row?.beneficiary_name || '-',
    type: getAssistanceTypeLabel(row),
    date: formatHistoryDate(row?.request_date || row?.created_at),
    amount: `₱${formatAmount(row?.amount)}`,
    status: 'Released',
  }));
  const activeFilterCount = [
    registrationTypeFilter,
    sectorFilter,
    qrFilter,
    eligibilityFilter,
    sortBy !== 'created_desc' ? sortBy : '',
  ].filter(Boolean).length;

  const clearFilters = () => {
    setRegistrationTypeFilter('');
    setSectorFilter('');
    setQrFilter('');
    setEligibilityFilter('');
    setSortBy('created_desc');
  };

  return (
    <div className={styles.residentsPage}>
      <Card padding={false} className={styles.residentsCard}>
        <PageHeader
          title="Beneficiaries"
          subtitle="Search existing beneficiaries before creating walk-in assistance requests"
        />

        <FilterBar className={styles.beneficiaryFilterBar}>
          <SearchInput
            value={searchTerm}
            onChange={handleSearchChange}
            placeholder="Search by name, contact number, or control number..."
            className={styles.beneficiarySearch}
          />
          <div className={styles.mobileFilterToolbar}>
            <button
              type="button"
              className={`${styles.mobileFilterToggle} ${mobileFiltersOpen ? styles.mobileFilterToggleOpen : ''}`}
              aria-expanded={mobileFiltersOpen}
              aria-controls="resident-filter-controls"
              onClick={() => setMobileFiltersOpen((open) => !open)}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <path d="M4 6h16M7 12h10M10 18h4" />
              </svg>
              <span>Filters</span>
              {activeFilterCount > 0 ? (
                <span className={styles.activeFilterCount}>{activeFilterCount}</span>
              ) : null}
              <svg
                className={`${styles.mobileFilterChevron} ${mobileFiltersOpen ? styles.mobileFilterChevronOpen : ''}`}
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                aria-hidden="true"
              >
                <polyline points="6 9 12 15 18 9" />
              </svg>
            </button>
            {activeFilterCount > 0 ? (
              <button type="button" className={styles.clearFiltersButton} onClick={clearFilters}>
                Clear
              </button>
            ) : null}
          </div>
          <div
            id="resident-filter-controls"
            className={`${styles.filterControls} ${mobileFiltersOpen ? styles.filterControlsOpen : ''}`}
          >
            <div className={styles.filterGroup}>
              <label className={styles.filterLabel}>Sort By</label>
              <select
                className={styles.select}
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value)}
              >
                {sortOptions.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
            <div className={styles.filterGroup}>
              <label className={styles.filterLabel}>Registration Type</label>
              <select
                className={styles.select}
                value={registrationTypeFilter}
                onChange={(e) => setRegistrationTypeFilter(e.target.value)}
              >
                {registrationTypeOptions.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
            <div className={styles.filterGroup}>
              <label className={styles.filterLabel}>Sector</label>
              <select
                className={styles.select}
                value={sectorFilter}
                onChange={(e) => setSectorFilter(e.target.value)}
              >
                {sectorOptions.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
            <div className={styles.filterGroup}>
              <label className={styles.filterLabel}>QR Validity</label>
              <select
                className={styles.select}
                value={qrFilter}
                onChange={(e) => setQrFilter(e.target.value)}
              >
                {qrOptions.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
            <div className={styles.filterGroup}>
              <label className={styles.filterLabel}>Eligibility</label>
              <select
                className={styles.select}
                value={eligibilityFilter}
                onChange={(e) => setEligibilityFilter(e.target.value)}
              >
                {eligibilityOptions.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </FilterBar>

        {loading && <p className={styles.emptyCard}>Loading beneficiaries…</p>}
        {!loading && (
          <>
            <div className={styles.tableView}>
              <Table columns={columns} data={filteredResidents} fitToContainer />
            </div>

            <div className={styles.mobileCardView}>
              {filteredResidents.length === 0 ? (
                <div className={styles.emptyCard}>No beneficiaries found.</div>
              ) : (
                filteredResidents.map((row, index) => (
                  <div key={row.id || row.control_number || index} className={styles.residentCard}>
                    <div className={styles.cardHeader}>
                      <div className={styles.cardNameSection}>
                        <div className={styles.cardName}>{buildFullName(row)}</div>
                        <div className={styles.cardContact}>
                          {row.contact_number || '-'}
                        </div>
                        <div className={styles.cardBadges}>
                          {(() => {
                            const sectors = getSectorClassificationLabels(row);
                            return (
                              <>
                                <span className={styles.cardBadgeItem}>
                                  <Badge>Primary: {sectors.primary}</Badge>
                                </span>
                                <span className={styles.cardBadgeItem}>
                                  <Badge variant="secondary">Secondary: {sectors.secondary}</Badge>
                                </span>
                              </>
                            );
                          })()}
                          <span className={styles.cardBadgeItem}>
                            <Badge variant={row.registration_type === 'Online' ? 'success' : 'secondary'}>
                              {row.registration_type || 'Walk-In'}
                            </Badge>
                          </span>
                        </div>
                      </div>

                      <div className={styles.cardActions}>
                        <Button
                          variant="secondary"
                          size="small"
                          className={`${styles.actionButton} ${styles.iconActionButton}`}
                          icon={
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                              <path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z" />
                              <circle cx="12" cy="12" r="3" />
                            </svg>
                          }
                          onClick={() => setSelectedResident(row)}
                        >
                          <span className={styles.srOnly}>View</span>
                          <span className={styles.mobileViewLabel} aria-hidden="true">View details</span>
                        </Button>
                        {renderNewRequestAction(row)}
                      </div>
                    </div>

                    <div className={styles.cardBody}>
                      <div className={`${styles.cardDetail} ${styles.cardEligibility}`}>
                        <span className={styles.detailLabel}>Eligibility</span>
                        <span className={styles.detailValue}>
                          {eligibilityLoading
                            ? 'Checking…'
                            : getEligibilityBadge(getRowEligibility(row.id).cooldownInfo)}
                        </span>
                      </div>
                      <div className={styles.cardDetails}>
                        <div className={styles.cardDetail}>
                          <span className={styles.detailLabel}>Control No.</span>
                          <span
                            className={`${styles.detailValue} ${styles.cardCode}`}
                          >
                            {row.control_number || '-'}
                          </span>
                        </div>

                        <div className={styles.cardDetail}>
                          <span className={styles.detailLabel}>Address</span>
                          <span className={`${styles.detailValue} ${styles.cardAddress}`}>{formatAddressLine(row)}</span>
                        </div>

                        <div className={styles.cardDetail}>
                          <span className={styles.detailLabel}>Registration Type</span>
                          <span className={styles.detailValue}>{row.registration_type || 'Walk-In'}</span>
                        </div>

                        <div className={styles.cardDetail}>
                          <span className={styles.detailLabel}>Created</span>
                          <span className={styles.detailValue}>{formatDate(row.created_at)}</span>
                        </div>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </>
        )}

        <DataTableFooter
          showing={filteredResidents.length}
          total={pagination.total}
          itemName="beneficiaries"
          page={pagination.page}
          pageSize={pagination.pageSize}
          totalPages={pagination.totalPages}
          onPageChange={(page) => setPagination((prev) => ({ ...prev, page }))}
          onPageSizeChange={(pageSize) => setPagination((prev) => ({ ...prev, page: 1, pageSize }))}
        />
      </Card>

      <Modal
        isOpen={isResidentDetailsOpen}
        onClose={() => {
          setSelectedResident(null);
          setResidentDetails(null);
          setEditProfileOpen(false);
          handleCloseReset();
          handleCloseEditVerify();
          handleCloseHistory();
        }}
        title="Beneficiary Details"
        size="xlarge"
        footer={
          selectedResident ? (
            <div className={styles.residentDetailsFooter}>
              {isAdmin ? (
                <Button
                  variant="secondary"
                  size="small"
                  onClick={handleOpenEditVerify}
                  disabled={processing || issuingCard || detailsLoading}
                >
                  Edit Profile
                </Button>
              ) : null}
              <Button
                variant="secondary"
                size="small"
                onClick={handleOpenHistory}
                disabled={detailsLoading || historyLoading}
              >
                History
              </Button>
              {isAdmin ? (
                <>
                  <Button
                    variant="secondary"
                    size="small"
                    onClick={handleOpenReset}
                    disabled={processing || issuingCard}
                  >
                    Reset Password
                  </Button>
                  {hasExistingIdCard ? (
                    <Button
                      variant="secondary"
                      size="small"
                      onClick={handlePrintIdCard}
                      disabled={processing || issuingCard || detailsLoading}
                    >
                      {issuingCard ? 'Preparing ID…' : 'Print ID Card'}
                    </Button>
                  ) : null}
                  {canRenewIdCard ? (
                    <Button
                      variant="secondary"
                      size="small"
                      onClick={handleOpenRenewalRequests}
                      disabled={processing || issuingCard}
                    >
                      Renew ID Card
                    </Button>
                  ) : null}
                </>
              ) : null}
            </div>
          ) : null
        }
      >
        {selectedResident && (
          <div className={styles.residentDetailsContent}>
            {detailsLoading ? (
              <p className={styles.residentMutedText}>Loading full details…</p>
            ) : null}

            <div className={`${styles.assistanceResidentInfo} ${styles.residentDetailsHero}`}>
              <div className={styles.residentPhotoFrame}>
                {effectiveResident?.profile_photo_url ? (
                  // The saved Cloudinary URL is already transformed for this fixed-size administrative preview.
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={effectiveResident.profile_photo_url}
                    alt={`${buildFullName(effectiveResident)} registered photo`}
                    className={styles.residentPhoto}
                  />
                ) : (
                  <span className={styles.residentPhotoFallback} aria-label="No registered photo">
                    {getResidentInitials(effectiveResident)}
                  </span>
                )}
              </div>
              <div className={styles.assistanceResidentHeader}>
                <div>
                  <p className={styles.assistanceResidentName}>{buildFullName(effectiveResident)}</p>
                  <div className={styles.assistanceResidentMeta}>
                    <span className={styles.assistanceResidentDetail}>
                      Contact: {effectiveResident?.contact_number || "-"}
                    </span>
                    <span className={styles.assistanceResidentDetail}>
                      Control: {effectiveResident?.control_number || "-"}
                    </span>
                    <span className={styles.assistanceResidentDetail}>
                      Gmail: {effectiveResident?.email || "Not provided"}
                    </span>
                    <span className={styles.assistanceResidentDetail}>
                      Registration: {effectiveResident?.registration_type || "Walk-In"}
                    </span>
                    <span
                      className={`${styles.assistanceResidentDetail} ${styles.assistanceResidentDetailBreak}`}
                    >
                      Eligibility: {getEligibilityBadge(cooldownInfo)}
                      {renderEligibleAgainText(cooldownInfo)}
                    </span>
                    {idCardExpiry ? (
                      <span className={styles.assistanceResidentDetail}>
                        ID expires: {formatCardDate(idCardExpiry)}
                      </span>
                    ) : null}
                    <span className={styles.assistanceResidentDetail}>
                      Status:{' '}
                      <Badge variant={effectiveResident?.status === "Active" ? "success" : "secondary"}>
                        {effectiveResident?.status || "-"}
                      </Badge>
                    </span>
                    <span className={styles.assistanceResidentDetail}>
                      Registered: {formatDate(effectiveResident?.created_at)}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            <div className={styles.residentInfoCards}>
              <section className={styles.residentInfoCard}>
                <h3 className={styles.residentInfoTitle}>Address</h3>
                <div className={styles.residentInfoGrid}>
                  <div className={styles.residentInfoRow}>
                    <span className={styles.residentInfoLabel}>Complete Address</span>
                    <strong className={styles.residentInfoValue}>{formatAddressLine(effectiveResident)}</strong>
                  </div>
                  <div className={styles.residentInfoRow}>
                    <span className={styles.residentInfoLabel}>House No.</span>
                    <strong className={styles.residentInfoValue}>{displayValue(effectiveResident?.house_no)}</strong>
                  </div>
                  <div className={styles.residentInfoRow}>
                    <span className={styles.residentInfoLabel}>Purok</span>
                    <strong className={styles.residentInfoValue}>{displayValue(effectiveResident?.purok)}</strong>
                  </div>
                  <div className={styles.residentInfoRow}>
                    <span className={styles.residentInfoLabel}>Street</span>
                    <strong className={styles.residentInfoValue}>{displayValue(effectiveResident?.street)}</strong>
                  </div>
                  <div className={styles.residentInfoRow}>
                    <span className={styles.residentInfoLabel}>Barangay</span>
                    <strong className={styles.residentInfoValue}>{displayValue(effectiveResident?.barangay)}</strong>
                  </div>
                  <div className={styles.residentInfoRow}>
                    <span className={styles.residentInfoLabel}>City/Municipality</span>
                    <strong className={styles.residentInfoValue}>{displayValue(effectiveResident?.city)}</strong>
                  </div>
                </div>
              </section>

              <section className={styles.residentInfoCard}>
                <h3 className={styles.residentInfoTitle}>Personal Information</h3>
                <div className={styles.residentInfoGrid}>
                  <div className={styles.residentInfoRow}>
                    <span className={styles.residentInfoLabel}>Birthday</span>
                    <strong className={styles.residentInfoValue}>
                      {effectiveResident?.birthday
                        ? new Date(effectiveResident.birthday).toLocaleDateString('en-PH', {
                            year: 'numeric',
                            month: 'short',
                            day: '2-digit',
                          })
                        : '-'}
                    </strong>
                  </div>
                  <div className={styles.residentInfoRow}>
                    <span className={styles.residentInfoLabel}>Birthplace</span>
                    <strong className={styles.residentInfoValue}>{effectiveResident?.birthplace || '-'}</strong>
                  </div>
                  <div className={styles.residentInfoRow}>
                    <span className={styles.residentInfoLabel}>Sex</span>
                    <strong className={styles.residentInfoValue}>{effectiveResident?.sex || '-'}</strong>
                  </div>
                  <div className={styles.residentInfoRow}>
                    <span className={styles.residentInfoLabel}>Citizenship</span>
                    <strong className={styles.residentInfoValue}>{effectiveResident?.citizenship || '-'}</strong>
                  </div>
                  <div className={styles.residentInfoRow}>
                    <span className={styles.residentInfoLabel}>Civil Status</span>
                    <strong className={styles.residentInfoValue}>{effectiveResident?.civil_status || '-'}</strong>
                  </div>
                  <div className={styles.residentInfoRow}>
                    <span className={styles.residentInfoLabel}>Age</span>
                    <strong className={styles.residentInfoValue}>
                      {(() => {
                        const stored = Number(effectiveResident?.age);
                        const computed = computeAgeFromBirthday(effectiveResident?.birthday);
                        const value = Number.isFinite(stored) && stored > 0 ? stored : computed;
                        return value == null ? '-' : value;
                      })()}
                    </strong>
                  </div>
                </div>
              </section>

              <section className={styles.residentInfoCard}>
                <h3 className={styles.residentInfoTitle}>Sector Classification</h3>
                {(() => {
                  const sectors = getSectorClassificationLabels(effectiveResident);
                  return (
                    <div className={styles.residentInfoGrid}>
                      <div className={styles.residentInfoRow}>
                        <span className={styles.residentInfoLabel}>Primary Sector</span>
                        <strong className={styles.residentInfoValue}>{sectors.primary}</strong>
                      </div>
                      <div className={styles.residentInfoRow}>
                        <span className={styles.residentInfoLabel}>Secondary Sector</span>
                        <strong className={styles.residentInfoValue}>{sectors.secondary}</strong>
                      </div>
                    </div>
                  );
                })()}
              </section>

              <section className={styles.residentInfoCard}>
                <h3 className={styles.residentInfoTitle}>Guardian / Representative</h3>
                {(effectiveResident?.representative_name ||
                  effectiveResident?.representative_contact ||
                  effectiveResident?.representative_relationship ||
                  effectiveResident?.representative_valid_id_url) ? (
                  <div className={styles.residentInfoGrid}>
                    <div className={styles.residentInfoRow}>
                      <span className={styles.residentInfoLabel}>Full Name</span>
                      <strong className={styles.residentInfoValue}>{effectiveResident?.representative_name || '-'}</strong>
                    </div>
                    <div className={styles.residentInfoRow}>
                      <span className={styles.residentInfoLabel}>Contact Number</span>
                      <strong className={styles.residentInfoValue}>{effectiveResident?.representative_contact || '-'}</strong>
                    </div>
                    <div className={styles.residentInfoRow}>
                      <span className={styles.residentInfoLabel}>Relationship</span>
                      <strong className={styles.residentInfoValue}>{effectiveResident?.representative_relationship || '-'}</strong>
                    </div>
                    <div className={styles.residentInfoRow}>
                      <span className={styles.residentInfoLabel}>Representative ID</span>
                      {effectiveResident?.representative_valid_id_url ? (
                        <Button
                          variant="secondary"
                          size="small"
                          className={styles.uploadedIdButton}
                          onClick={() => openDocument(effectiveResident.representative_valid_id_url)}
                        >
                          View Representative ID
                        </Button>
                      ) : (
                        <strong className={styles.residentInfoValue}>-</strong>
                      )}
                    </div>
                  </div>
                ) : (
                  <p className={styles.residentInfoEmpty}>No guardian or representative recorded.</p>
                )}
              </section>
            </div>

            {isAdmin && isOnlineRegistration ? (
              <section className={styles.residentInfoCard}>
                <h3 className={styles.residentInfoTitle}>Sign-up Submission</h3>
                {signupInfo ? (
                  <div className={styles.residentInfoGrid}>
                    <div className={styles.residentInfoRow}>
                      <span className={styles.residentInfoLabel}>Submitted</span>
                      <strong className={styles.residentInfoValue}>
                        {signupInfo?.created_at
                          ? new Date(signupInfo.created_at).toLocaleString('en-PH', {
                              year: 'numeric',
                              month: 'short',
                              day: '2-digit',
                              hour: '2-digit',
                              minute: '2-digit',
                            })
                          : '-'}
                      </strong>
                    </div>
                    <div className={styles.residentInfoRow}>
                      <span className={styles.residentInfoLabel}>Request Status</span>
                      <strong className={styles.residentInfoValue}>{signupInfo?.status || '-'}</strong>
                    </div>
                    <div className={styles.residentInfoRow}>
                      <span className={styles.residentInfoLabel}>Valid ID</span>
                      {signupInfo?.valid_id_url ? (
                        <Button
                          variant="secondary"
                          size="small"
                          className={styles.uploadedIdButton}
                          onClick={() => openDocument(signupInfo.valid_id_url)}
                        >
                          View Uploaded ID
                        </Button>
                      ) : (
                        <strong className={styles.residentInfoValue}>-</strong>
                      )}
                    </div>
                    {signupInfo?.notes ? (
                      <div className={styles.residentInfoRow}>
                        <span className={styles.residentInfoLabel}>Notes</span>
                        <strong className={styles.residentInfoValue}>{signupInfo.notes}</strong>
                      </div>
                    ) : null}
                    <p className={styles.residentInfoHint}>
                      The submitted values are automatically reflected above.
                    </p>
                  </div>
                ) : (
                  <p className={styles.residentInfoHint}>
                    The online sign-up record is unavailable. The beneficiary information above is from the resident profile.
                  </p>
                )}
              </section>
            ) : null}
          </div>
        )}
      </Modal>

      <Modal
        isOpen={historyOpen}
        onClose={handleCloseHistory}
        title="Assistance History"
        size="large"
        footer={
          <div className={styles.modalFooterEnd}>
            <Button onClick={handleCloseHistory}>Close</Button>
          </div>
        }
      >
        <div className={styles.assistanceModalContent}>
          <div className={styles.assistanceResidentInfo}>
            <div className={styles.assistanceResidentHeader}>
              <div>
                <p className={styles.assistanceResidentName}>
                  {buildFullName(effectiveResident)}
                </p>
                <div className={styles.assistanceResidentMeta}>
                  <span className={styles.assistanceResidentDetail}>
                    Contact: {effectiveResident?.contact_number || '-'}
                  </span>
                  <span className={styles.assistanceResidentDetail}>
                    Control: {effectiveResident?.control_number || '-'}
                  </span>
                  <span
                    className={`${styles.assistanceResidentDetail} ${styles.assistanceResidentDetailBreak}`}
                  >
                    Eligibility: {getEligibilityBadge(cooldownInfo)}
                    {renderEligibleAgainText(cooldownInfo)}
                  </span>
                  <span className={styles.assistanceResidentDetail}>
                    Status:{' '}
                    <Badge variant={effectiveResident?.status === 'Active' ? 'success' : 'secondary'}>
                      {effectiveResident?.status || '-'}
                    </Badge>
                  </span>
                </div>
              </div>
            </div>
          </div>

          <div className={styles.assistanceSummaryRow}>
            <div className={styles.assistanceSummaryStat}>
              <span className={styles.assistanceSummaryValue}>{historySummary.totalCount}</span>
              <span className={styles.assistanceSummaryLabel}>Released Requests</span>
            </div>
            <div className={styles.assistanceSummaryStat}>
              <span className={styles.assistanceSummaryValue}>₱{formatAmount(historySummary.totalAmount)}</span>
              <span className={styles.assistanceSummaryLabel}>Total Amount</span>
            </div>
            <div className={styles.assistanceSummaryStat}>
              <span className={styles.assistanceSummaryValue}>{historySummary.lastDate}</span>
              <span className={styles.assistanceSummaryLabel}>Last Released</span>
            </div>
          </div>

          {historyLoading ? (
            <div className={styles.assistanceEmpty}>
              <p>Loading released requests...</p>
            </div>
          ) : historyRequests.length === 0 ? (
            <div className={styles.assistanceEmpty}>
              <p>No released assistance requests found.</p>
            </div>
          ) : (
            <Table columns={historyColumns} data={historyTableData} />
          )}
        </div>
      </Modal>

      <DocumentPreviewModal
        isOpen={documentPreview.open}
        onClose={closeDocumentPreview}
        url={documentPreview.url}
        path={documentPreview.path}
      />

      <Modal
        isOpen={!!selectedResident && editVerifyOpen}
        onClose={handleCloseEditVerify}
        title="Verify Admin Password"
        footer={
          <>
            <Button variant="secondary" onClick={handleCloseEditVerify}>
              Cancel
            </Button>
            <Button onClick={handleContinueEditVerify} disabled={editVerifyProcessing}>
              {editVerifyProcessing ? 'Verifying...' : 'Continue'}
            </Button>
          </>
        }
      >
        <Input
          label="Your Password"
          name="verifyEditAdminPassword"
          type="password"
          value={editAdminPassword}
          onChange={(e) => setEditAdminPassword(e.target.value)}
          placeholder="Enter your password to continue"
          required
        />
      </Modal>

      {/* Edit Beneficiary Profile Modal (Admin only) */}
      <Modal
        isOpen={!!selectedResident && editProfileOpen}
        onClose={() => {
          if (savingProfile) return;
          setEditProfileOpen(false);
        }}
        title={effectiveResident ? `Edit Profile: ${buildFullName(effectiveResident)}` : 'Edit Profile'}
        footer={
          <>
            <Button variant="secondary" onClick={() => setEditProfileOpen(false)} disabled={savingProfile}>
              Cancel
            </Button>
            <Button onClick={handleSaveProfile} disabled={savingProfile}>
              {savingProfile ? 'Saving…' : 'Save Changes'}
            </Button>
          </>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12 }}>
            <Input
              label="First Name"
              name="first_name"
              value={editForm.first_name}
              onChange={handleEditChange}
              required
            />
            <Input
              label="Middle Name"
              name="middle_name"
              value={editForm.middle_name}
              onChange={handleEditChange}
              optional
            />
            <Input
              label="Last Name"
              name="last_name"
              value={editForm.last_name}
              onChange={handleEditChange}
              required
            />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <Input
              label="Birthday"
              type="date"
              name="birthday"
              value={editForm.birthday}
              onChange={handleEditChange}
              max={new Date().toISOString().slice(0, 10)}
            />
            <Input
              label="Birthplace"
              name="birthplace"
              value={editForm.birthplace}
              onChange={handleEditChange}
              optional
            />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <Select
              label="Sex"
              name="sex"
              value={editForm.sex}
              onChange={handleEditChange}
              options={sexOptions}
              placeholder="Select sex"
            />
            <Select
              label="Civil Status"
              name="civil_status"
              value={editForm.civil_status}
              onChange={handleEditChange}
              options={civilStatusOptions}
              placeholder="Select civil status"
            />
          </div>

          <Input
            label="Citizenship"
            name="citizenship"
            value={editForm.citizenship}
            onChange={handleEditChange}
            readOnly
            disabled
          />

          <Input
            label="Contact Number"
            type="tel"
            name="contact_number"
            value={editForm.contact_number}
            onChange={handleEditChange}
            placeholder="+63 XXX XXX XXXX"
            mask="ph-contact"
            error={editErrors.contact_number}
          />

          <div style={{ display: 'grid', gap: 8 }}>
            <p style={{ margin: 0, fontWeight: 600, color: '#374151' }}>Guardian / Representative</p>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
              <Input
                label="Full Name"
                name="representative_name"
                value={editForm.representative_name}
                onChange={handleEditChange}
                optional
              />
              <Input
                label="Contact Number"
                name="representative_contact"
                value={editForm.representative_contact}
                onChange={handleEditChange}
                placeholder="+63 XXX XXX XXXX"
                optional
              />
              <Input
                label="Relationship"
                name="representative_relationship"
                value={editForm.representative_relationship}
                onChange={handleEditChange}
                optional
              />
              <Input
                label="Representative Valid ID URL"
                name="representative_valid_id_url"
                value={editForm.representative_valid_id_url}
                onChange={handleEditChange}
                optional
              />
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <Input
              label="House No."
              name="house_no"
              value={editForm.house_no}
              onChange={handleEditChange}
              optional
            />
            <Select
              label="Purok"
              name="purok"
              value={editForm.purok}
              onChange={handleEditChange}
              options={purokOptions}
              placeholder="Select purok"
            />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <Input
              label="Barangay"
              name="barangay"
              value={editForm.barangay}
              onChange={handleEditChange}
              optional
            />
            <Input
              label="City"
              name="city"
              value={editForm.city}
              onChange={handleEditChange}
              optional
            />
          </div>

          <div style={{ display: 'grid', gap: 8 }}>
            <p style={{ margin: 0, fontWeight: 600, color: '#374151' }}>Sector Classification</p>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
              <Select
                label="Primary Sector"
                name="primary_sector"
                value={editForm.primary_sector}
                onChange={handleEditChange}
                options={BENEFICIARY_SECTOR_OPTIONS}
                placeholder="Select primary sector"
                required
              />
              <Select
                label="Secondary Sector"
                name="secondary_sector"
                value={editForm.secondary_sector}
                onChange={handleEditChange}
                options={getSecondarySectorOptions(editForm.primary_sector)}
                placeholder="No secondary sector"
                allowEmptyOption
              />
            </div>
          </div>

          <Select
            label="Status"
            name="status"
            value={editForm.status}
            onChange={handleEditChange}
            options={statusOptions.filter((o) => o.value)}
            placeholder="Select status"
          />

          <p style={{ margin: 0, fontSize: 13, color: '#6b7280' }}>
            Note: “Sign-up submission” fields are shown separately and remain as originally submitted.
          </p>
        </div>
      </Modal>

      {/* Reset Password Modal */}
      <Modal
        isOpen={!!selectedResident && verifyResetOpen}
        onClose={() => setVerifyResetOpen(false)}
        title="Verify Admin Password"
        footer={
          <>
            <Button variant="secondary" onClick={() => setVerifyResetOpen(false)}>
              Cancel
            </Button>
            <Button onClick={handleContinueReset} disabled={verifyResetProcessing}>
              {verifyResetProcessing ? 'Verifying...' : 'Continue'}
            </Button>
          </>
        }
      >
        <Input
          label="Your Password"
          name="verifyAdminPassword"
          type="password"
          value={resetAdminPassword}
          onChange={(e) => setResetAdminPassword(e.target.value)}
          placeholder="Enter your password to continue"
          required
        />
      </Modal>

      {/* Reset Password Modal */}
      <Modal
        isOpen={!!selectedResident && resetModalOpen}
        onClose={handleCloseReset}
        title="Reset Beneficiary Password"
        footer={
          <>
            <Button variant="secondary" onClick={handleCloseReset} disabled={processing}>
              Cancel
            </Button>
            <Button onClick={handleConfirmReset} disabled={!canSaveResetPassword}>
              {processing ? 'Saving…' : 'Save Password'}
            </Button>
          </>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <Input
            label="New Password"
            name="newPassword"
            type="password"
            value={resetPassword}
            onChange={(e) => setResetPassword(e.target.value)}
            placeholder="At least 8 characters"
          />
          <Input
            label="Confirm Password"
            name="confirmPassword"
            type="password"
            value={resetPasswordConfirm}
            onChange={(e) => setResetPasswordConfirm(e.target.value)}
          />
          <p style={{ margin: 0, color: '#6b7280', fontSize: 13 }}>
            Admin verification was completed before this step.
          </p>
        </div>
      </Modal>

      {/* Issued ID Card Modal */}
      <Modal
        isOpen={!!selectedResident && cardModalOpen}
        onClose={() => setCardModalOpen(false)}
        title={issuedCard?.action === 'renewed' ? 'Beneficiary ID Renewed' : 'Beneficiary ID Card'}
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => {
                if (!issuedCard?.qrUrl) return;
                const a = document.createElement('a');
                a.href = issuedCard.qrUrl;
                a.download = `${selectedResident?.control_number || 'beneficiary'}_id_qr.png`;
                document.body.appendChild(a);
                a.click();
                document.body.removeChild(a);
              }}
              disabled={!issuedCard?.qrUrl}
            >
              Download QR
            </Button>
            <Button
              onClick={() => openBeneficiaryIdPrintWindow(issuedCard?.cardImageUrl)}
              disabled={!issuedCard?.cardImageUrl}
            >
              Print ID
            </Button>
            <Button onClick={() => setCardModalOpen(false)}>Close</Button>
          </>
        }
      >
        {issuedCard ? (
          <div className={styles.issuedIdCardContent}>
            <div className={styles.issuedIdCardPreviewFrame}>
              {issuedCard.cardImageUrl ? (
                <img
                  src={issuedCard.cardImageUrl}
                  alt="ALAGA Beneficiary ID Card"
                  className={styles.issuedIdCardPreviewImage}
                />
              ) : (
                <div className={styles.issuedIdCardPreviewLoading}>Preparing ID card...</div>
              )}
            </div>
            <div className={styles.issuedIdCardMeta}>
              <p className={styles.issuedIdCardName}>{buildFullName(effectiveResident)}</p>
              <dl className={styles.issuedIdCardDetails}>
                <div>
                  <dt>Card No.</dt>
                  <dd>{issuedCard.cardReference || '-'}</dd>
                </div>
                <div>
                  <dt>Category</dt>
                  <dd>{getSectorBadges(effectiveResident).join(' / ') || 'General'}</dd>
                </div>
                <div>
                  <dt>Expires</dt>
                  <dd>{formatCardDate(issuedCard.card?.expires_at)}</dd>
                </div>
              </dl>
              <p className={styles.issuedIdCardHint}>
                {issuedCard.action === 'renewed'
                  ? 'The old QR/card was replaced. QR verification now uses this renewed ID card.'
                  : 'QR verification uses this ID card on the Verify Beneficiary ID page.'}
              </p>
            </div>
          </div>
        ) : (
          <p style={{ margin: 0 }}>No card issued yet.</p>
        )}
      </Modal>

      {/* Alert Modal */}
      <Modal
        isOpen={!!alertState.open}
        onClose={closeAlert}
        title={alertState.title || 'Message'}
        footer={
          <>
            <Button onClick={closeAlert}>OK</Button>
          </>
        }
      >
        {alertState.tone === 'locked' ? (
          <div className={styles.lockedRequestModal}>
            <div className={styles.lockedRequestIcon} aria-hidden="true">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round">
                <rect x="5" y="11" width="14" height="10" rx="2" />
                <path d="M8 11V8a4 4 0 0 1 8 0v3" />
              </svg>
            </div>
            <div className={styles.lockedRequestText}>
              <p className={styles.lockedRequestLead}>
                {alertState.subject || 'This beneficiary'} cannot start a new assistance request yet.
              </p>
              <div className={styles.lockedRequestReason}>
                <span className={styles.lockedRequestReasonLabel}>Reason</span>
                <span>{alertState.message || 'Request access is temporarily locked.'}</span>
              </div>
            </div>
          </div>
        ) : (
          <p style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{alertState.message}</p>
        )}
      </Modal>
    </div>
  );
}


