'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { realtimeHelpers, supabase } from '@/lib/supabaseClient';
import { clearClientCachePrefix, getClientCache, getAdminCacheKey, setClientCache } from '@/lib/clientCache';
import { formatDeliveryResult } from '@/lib/smsTemplates';
import {
  buildRequirementsMap,
  getLocalRequirementsMap,
  getRequirementsForType,
  isMissingRequirementsColumn,
} from '@/lib/assistanceRequirements';
import { resolveAssistanceAmount } from '@/lib/assistanceAmounts.mjs';
import { useDebouncedValue } from '@/lib/useDebouncedValue';
import {
  Card,
  Table,
  Badge,
  Button,
  PageHeader,
  SearchInput,
  FilterBar,
  DataTableFooter,
  Modal,
  DocumentPreviewModal,
} from '@/components';
import { isLikelyImage } from '@/lib/documentPreview';
import styles from './page.module.css';

// Requests are loaded from the `assistance_requests` table in Supabase.
// Shape in state: { id, controlNo, requester, requesterContact, beneficiary, beneficiaryContact, type, amount, rawAmount, status, date, processedBy }
const REQUESTS_CACHE_MAX_AGE = 15_000;
const getRequestsCacheKey = ({ requirementsByType, page, pageSize }) =>
  getAdminCacheKey(`admin-assistance-requests:${page}:${pageSize}:${Object.keys(requirementsByType || {}).sort().join('|')}`);

const typeOptions = [
  { value: '', label: 'All Types' },
  { value: 'Medicine Assistance', label: 'Medicine Assistance' },
  { value: 'Confinement Assistance', label: 'Confinement Assistance' },
  { value: 'Burial Assistance', label: 'Burial Assistance' },
];

const statusOptions = [
  { value: '', label: 'All Status' },
  { value: 'Pending', label: 'Pending' },
  { value: 'Resubmitted', label: 'Resubmitted' },
  { value: 'Approved', label: 'Approved' },
  { value: 'Released', label: 'Released' },
  { value: 'Incomplete', label: 'Incomplete' },
];

const sortOptions = [
  { value: 'date_desc', label: 'Latest First' },
  { value: 'date_asc', label: 'Oldest First' },
  { value: 'registration_type_asc', label: 'Registration Type' },
  { value: 'sector_asc', label: 'Sector' },
  { value: 'status_asc', label: 'Status' },
];

const registrationTypeOptions = [
  { value: '', label: 'All Registration' },
  { value: 'walk-in', label: 'Walk-ins' },
  { value: 'online', label: 'Online' },
];

const sectorOptions = [
  { value: '', label: 'All Sectors' },
  { value: 'PWD', label: 'PWD' },
  { value: 'Senior Citizen', label: 'Senior Citizen' },
  { value: 'Solo Parent', label: 'Solo Parent' },
];

const isCheckedRequirement = (item) => {
  if (item === true || item === 'true' || item === 1 || item === '1') return true;
  const value = item?.checked;
  const completed = item?.completed;
  return (
    value === true ||
    value === 'true' ||
    value === 1 ||
    value === '1' ||
    completed === true ||
    completed === 'true' ||
    completed === 1 ||
    completed === '1'
  );
};

const toBoolean = (value) => {
  if (value === true || value === 'true' || value === 1 || value === '1') return true;
  if (value === false || value === 'false' || value === 0 || value === '0') return false;
  return null;
};

const getRequirementsCompleted = (checklist, fallbackValue) => {
  if (Array.isArray(checklist) && checklist.length > 0) {
    return checklist.every(isCheckedRequirement);
  }

  return toBoolean(fallbackValue) === true;
};

const getExpectedChecklist = (assistanceType, requirementsByType) => {
  const expected = getRequirementsForType(assistanceType, requirementsByType);

  return expected.map((label) => ({
    label,
    checked: true,
  }));
};

const parseRequirementFiles = (value) => {
  if (!value) return [];
  if (Array.isArray(value)) return value.filter(Boolean);
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      if (Array.isArray(parsed)) return parsed.filter(Boolean);
    } catch {
      // ignore
    }
  }
  return [];
};

const getFileNameFromUrl = (fileUrl) => {
  const raw = String(fileUrl || '').trim();
  if (!raw) return 'Document';
  const cleaned = raw.split('?')[0];
  const parts = cleaned.split('/').filter(Boolean);
  return parts[parts.length - 1] || 'Document';
};

const shouldUseInAppPreview = () =>
  typeof window !== 'undefined' &&
  window.matchMedia('(max-width: 1024px), (pointer: coarse)').matches;

const parseLegacyRequirementUrls = (value) => {
  if (!value) return [];
  if (Array.isArray(value)) {
    return value
      .map((v) => {
        if (typeof v === 'string') return v.trim();
        if (v && typeof v === 'object') return String(v.file_url || v.fileUrl || '').trim();
        return '';
      })
      .filter(Boolean);
  }
  const raw = String(value).trim();
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed
        .map((v) => {
          if (typeof v === 'string') return v.trim();
          if (v && typeof v === 'object') return String(v.file_url || v.fileUrl || '').trim();
          return '';
        })
        .filter(Boolean);
    }
  } catch {
    // ignore
  }
  return [raw];
};

const isIncompleteStatus = (status) =>
  status === 'Rejected' || status === 'Archived' || status === 'Incomplete';
const getStatusLabel = (dbStatus) => (isIncompleteStatus(dbStatus) ? 'Incomplete' : dbStatus);

const getSectorLabels = (record) => {
  const sectors = record?.sectors || {};
  const labels = [];
  if (sectors.pwd) labels.push('PWD');
  if (sectors.seniorCitizen) labels.push('Senior Citizen');
  if (sectors.soloParent) labels.push('Solo Parent');
  return labels;
};

export default function RequestsPage() {
  const [searchTerm, setSearchTerm] = useState('');
  const debouncedSearchTerm = useDebouncedValue(searchTerm, 300);
  const [typeFilter, setTypeFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [sortBy, setSortBy] = useState('date_desc');
  const [registrationTypeFilter, setRegistrationTypeFilter] = useState('');
  const [sectorFilter, setSectorFilter] = useState('');
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const [requests, setRequests] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, pageSize: 25, total: 0, totalPages: 1 });
  const [loading, setLoading] = useState(true);
  const [selectedRequest, setSelectedRequest] = useState(null);
  const [alertState, setAlertState] = useState({
    open: false,
    title: '',
    message: '',
    variant: 'info', // info | success | error
  });
  const [showViewModal, setShowViewModal] = useState(false);
  const [showDecisionModal, setShowDecisionModal] = useState(false);
  const [decisionType, setDecisionType] = useState(null);
  const [remarks, setRemarks] = useState('');
  const [status, setStatus] = useState(null);
  const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);
  const [requirementsByType, setRequirementsByType] = useState({});
  const [documentPreview, setDocumentPreview] = useState({ open: false, url: '', path: '' });
  const [realtimeRefreshKey, setRealtimeRefreshKey] = useState(0);
  const [autoOpenRequestRef, setAutoOpenRequestRef] = useState('');
  const autoOpenHandledRef = useRef(false);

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

  useEffect(() => {
    const loadRequirements = async () => {
      try {
        if (!supabase) return;
        const { data, error } = await supabase
          .from('assistance_budgets')
          .select('assistance_type, requirements');

        if (error) {
          if (isMissingRequirementsColumn(error)) {
            setRequirementsByType(getLocalRequirementsMap());
            return;
          }
          console.warn('Error loading assistance requirements', error.message);
          setRequirementsByType(getLocalRequirementsMap());
          return;
        }
        setRequirementsByType(buildRequirementsMap(data || []));
      } catch (err) {
        console.warn('Unexpected error loading assistance requirements', err);
        setRequirementsByType(getLocalRequirementsMap());
      }
    };

    loadRequirements();
  }, []);

  const openAlert = ({ title, message, variant = 'info' }) => {
    setAlertState({ open: true, title, message, variant });
  };

  const closeAlert = () => {
    setAlertState((prev) => ({ ...prev, open: false }));
  };

  useEffect(() => {
    setPagination((prev) => ({ ...prev, page: 1 }));
  }, [searchTerm, typeFilter, statusFilter, registrationTypeFilter, sectorFilter, sortBy]);

  useEffect(() => {
    const loadRequests = async () => {
      const cacheKey = getRequestsCacheKey({
        requirementsByType,
        page: pagination.page,
        pageSize: pagination.pageSize,
      });
      const cached = getClientCache(cacheKey, { maxAge: REQUESTS_CACHE_MAX_AGE });
      const hasCachedData = !!cached;

      if (cached) {
        setRequests(cached.value.requests);
        setPagination((prev) => ({ ...prev, ...cached.value.pagination }));
        setLoading(false);

        if (cached.isFresh) return;
      }

      try {
        const params = new URLSearchParams({
          page: String(pagination.page),
          pageSize: String(pagination.pageSize),
        });
        const { data: sessionData } = await supabase.auth.getSession();
        const token = sessionData?.session?.access_token;
        const response = await fetch(`/api/assistance-requests?${params.toString()}`, {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        });
        const result = await response.json();

        if (!response.ok || result?.error) {
          throw new Error(result?.error || 'Failed to load assistance requests.');
        }

        const rows = Array.isArray(result.data) ? result.data : [];

        const mapped = rows.map((r) => {
          const resident = r.residents || {};

          const residentName = [resident.first_name, resident.middle_name, resident.last_name]
            .map((s) => String(s || '').trim())
            .filter(Boolean)
            .join(' ');

          const residentAddress = [
            resident.house_no,
            resident.purok,
            resident.street,
            resident.barangay,
            resident.city,
          ]
            .map((s) => String(s || '').trim())
            .filter(Boolean)
            .join(', ');

          const parseRequirements = (value) => {
            if (!value) return [];
            if (Array.isArray(value)) {
              return value
                .map((item) => {
                  if (typeof item === 'string') return item.trim();
                  if (item && typeof item === 'object') return String(item.file_url || item.fileUrl || '').trim();
                  return '';
                })
                .filter(Boolean);
            }
            if (typeof value === 'string') {
              try {
                const parsed = JSON.parse(value);
                if (Array.isArray(parsed)) {
                  return parsed
                    .map((item) => {
                      if (typeof item === 'string') return item.trim();
                      if (item && typeof item === 'object') {
                        return String(item.file_url || item.fileUrl || '').trim();
                      }
                      return '';
                    })
                    .filter(Boolean);
                }
              } catch {
                // ignore
              }
            }
            return [];
          };

          const parseChecklist = (value) => {
            if (!value) return [];
            if (Array.isArray(value)) return value.filter(Boolean);
            if (typeof value === 'string') {
              try {
                const parsed = JSON.parse(value);
                if (Array.isArray(parsed)) return parsed.filter(Boolean);
              } catch {
                // ignore
              }
            }
            return [];
          };

          const savedRequirementsChecklist = parseChecklist(r.requirements_checklist);
          const expectedRequirementsChecklist = getRequirementsForType(r.assistance_type, requirementsByType)
            .map((label) => ({
              label,
              checked: false,
            }));

          const requirements = parseRequirements(r.requirements_urls);
          const requirementFileRows = parseRequirementFiles(r.requirements_files);
          const legacySingle = parseLegacyRequirementUrls(r.valid_id_url);
          const requirementUrls = requirements.length ? requirements : legacySingle;
          const normalizedRequirementFiles = requirementFileRows
            .map((row) => {
              const fileUrl = String(row?.file_url || row?.fileUrl || '').trim();
              if (!fileUrl) return null;
              return {
                file_url: fileUrl,
                file_name: String(row?.file_name || row?.fileName || '').trim() || getFileNameFromUrl(fileUrl),
                requirement_type: row?.requirement_type || row?.requirementType || null,
              };
            })
            .filter(Boolean);

          // Merge both sources because older records can have partial requirements_files
          // while requirements_urls/legacy valid_id_url still contains the full set.
          const requirementMap = new Map();
          requirementUrls.forEach((url) => {
            const fileUrl = String(url || '').trim();
            if (!fileUrl) return;
            requirementMap.set(fileUrl, {
              file_url: fileUrl,
              file_name: getFileNameFromUrl(fileUrl),
              requirement_type: null,
            });
          });
          normalizedRequirementFiles.forEach((file) => {
            if (!file?.file_url) return;
            requirementMap.set(file.file_url, file);
          });
          const uploadedRequirementFiles = Array.from(requirementMap.values());
          const explicitRequestSource = String(r.request_source || '').trim().toLowerCase();
          const residentRegistrationType = String(resident.registration_type || '').trim().toLowerCase();
          const residentRequestSource =
            residentRegistrationType === 'walk-in'
              ? 'walk-in'
              : residentRegistrationType === 'online'
                ? 'online'
                : '';
          const inferredRequestSource =
            !explicitRequestSource && !residentRequestSource && savedRequirementsChecklist.length && uploadedRequirementFiles.length === 0
              ? 'walk-in'
              : 'online';
          const requestSource =
            explicitRequestSource === 'walk-in' || explicitRequestSource === 'online'
              ? explicitRequestSource
              : residentRequestSource || inferredRequestSource;
          const requirementFiles = requestSource === 'walk-in' ? [] : uploadedRequirementFiles;
          const displayRequirementUrls = requestSource === 'walk-in' ? [] : requirementUrls;
          const checklistBase = expectedRequirementsChecklist.length
            ? expectedRequirementsChecklist
            : savedRequirementsChecklist;
          const requirementsChecklist =
            requestSource === 'online'
              ? checklistBase.map((item, idx) => {
                  const label = String(item?.label || '').trim();
                  const hasUploadedFile =
                    requirementFiles.some((file) => String(file.requirement_type || '').trim() === label) ||
                    !!displayRequirementUrls[idx];
                  return {
                    ...item,
                    checked: hasUploadedFile,
                  };
                })
              : savedRequirementsChecklist.length
                ? savedRequirementsChecklist
                : expectedRequirementsChecklist;
          const requirementsChecklistSource =
            requestSource === 'online' ? 'uploads' : savedRequirementsChecklist.length ? 'saved' : 'expected';
          const requirementsCompleted = getRequirementsCompleted(
            requirementsChecklist,
            r.requirements_completed,
          );

          const sectors = {
            pwd: !!resident.is_pwd,
            seniorCitizen: !!resident.is_senior_citizen,
            soloParent: !!resident.is_solo_parent,
          };

          const sectorLabels = [];
          if (sectors.pwd) sectorLabels.push('PWD');
          if (sectors.seniorCitizen) sectorLabels.push('Senior Citizen');
          if (sectors.soloParent) sectorLabels.push('Solo Parent');

          const status = r.status || 'Pending';
          const requestKey = r.id || r.request_id || r.control_number;
          const displayAmount = resolveAssistanceAmount(r.assistance_type, r.amount);

          const norm = (v) => String(v || '').trim().toLowerCase();

          const beneficiary = r.beneficiary_name || residentName || '';
          const beneficiaryContact = r.beneficiary_contact || resident.contact_number || '';
          const beneficiaryAddress = r.beneficiary_address || residentAddress || '';

          let representative = r.requester_name || '';
          let representativeContact = r.requester_contact || '';
          let representativeAddress = r.requester_address || '';

          if (requestSource === 'online') {
            representative = beneficiary;
            representativeContact = beneficiaryContact;
            representativeAddress = beneficiaryAddress;
          } else if (
            (!representative || norm(representative) === norm(beneficiary)) &&
            resident.representative_name &&
            norm(resident.representative_name) !== norm(beneficiary)
          ) {
            representative = resident.representative_name;
            if (!representativeContact || norm(representativeContact) === norm(beneficiaryContact)) {
              representativeContact = resident.representative_contact || representativeContact;
            }
          }

          representative = representative || beneficiary;
          representativeContact = representativeContact || beneficiaryContact;
          representativeAddress = representativeAddress || beneficiaryAddress;

          return {
            id: requestKey,
            controlNo: resident.control_number || r.control_number,
            requestControlNo: r.control_number,
            requester: representative,
            requesterContact: representativeContact,
            requesterAddress: representativeAddress,
            beneficiary,
            beneficiaryContact,
            beneficiaryAddress,
            type: r.assistance_type,
            amount: displayAmount,
            rawAmount: r.amount,
            requestDateRaw: r.request_date || r.created_at || null,
            validIdUrl: requestSource === 'walk-in' ? null : r.valid_id_url || null,
            requirementUrls: displayRequirementUrls,
            requirementFiles,
            attachmentCount: requirementFiles.length,
            requestSource,
            requirementsChecklist,
            requirementsCompleted,
            requirementsChecklistSource,
            status,
            statusLabel: getStatusLabel(status),
            date: r.request_date ? new Date(r.request_date).toLocaleDateString() : '',
            processedBy: r.processed_by || '',
            decisionRemarks: r.decision_remarks || '',
            residentControlNumber: resident.control_number || '',
            residentBirthday: resident.birthday ? new Date(resident.birthday).toLocaleDateString() : '',
            residentBirthplace: resident.birthplace || '',
            residentSex: resident.sex || '',
            residentCitizenship: resident.citizenship || '',
            residentCivilStatus: resident.civil_status || '',
            residentRepresentativeName: resident.representative_name || '',
            residentRepresentativeContact: resident.representative_contact || '',
            sectors,
            sectorText: sectorLabels.length ? sectorLabels.join(', ') : 'None',
          };
        });

        setRequests(mapped);
        const nextPagination = {
          page: result.meta?.page || pagination.page,
          pageSize: result.meta?.pageSize || pagination.pageSize,
          total: result.meta?.total ?? mapped.length,
          totalPages: result.meta?.totalPages || 1,
        };
        setPagination((prev) => ({ ...prev, ...nextPagination }));
        setClientCache(cacheKey, { requests: mapped, pagination: nextPagination });
      } catch (err) {
        console.error('Failed to load assistance requests:', err);
        if (!hasCachedData) {
          setRequests([]);
          openAlert({
            title: 'Load failed',
            message: err?.message || 'Failed to load assistance requests. Please try again.',
            variant: 'error',
          });
        }
      } finally {
        if (!hasCachedData) setLoading(false);
      }
    };

    loadRequests();
  }, [pagination.page, pagination.pageSize, realtimeRefreshKey, requirementsByType]);

  useEffect(() => {
    if (!supabase) return undefined;

    const refresh = () => {
      clearClientCachePrefix('admin-');
      clearClientCachePrefix('beneficiary-dashboard:');
      setRealtimeRefreshKey((value) => value + 1);
    };
    const channels = [
      realtimeHelpers.subscribeToTable('assistance_requests', refresh),
      realtimeHelpers.subscribeToTable('residents', refresh),
    ].filter(Boolean);

    return () => {
      channels.forEach((channel) => {
        realtimeHelpers.unsubscribe(channel);
      });
    };
  }, []);

  useEffect(() => {
    if (!requirementsByType || Object.keys(requirementsByType).length === 0) return;
    setRequests((prev) =>
      prev.map((req) => {
        if (req.requirementsChecklistSource !== 'expected') return req;
        const expected = getExpectedChecklist(req.type, requirementsByType);
        return {
          ...req,
          requirementsChecklist: expected,
          requirementsCompleted: getRequirementsCompleted(expected, req.requirementsCompleted),
        };
      }),
    );
  }, [requirementsByType]);

  // Filter requests
  const filteredRequests = requests
    .filter((record) => {
      const search = debouncedSearchTerm.toLowerCase();
      const matchesSearch =
        record.requester.toLowerCase().includes(search) ||
        record.beneficiary.toLowerCase().includes(search) ||
        record.controlNo.toLowerCase().includes(search);
      const matchesType = !typeFilter || record.type === typeFilter;
      const matchesStatus =
        !statusFilter || getStatusLabel(record.status) === statusFilter;
      const matchesRegistrationType =
        !registrationTypeFilter || record.requestSource === registrationTypeFilter;
      const matchesSector =
        !sectorFilter || getSectorLabels(record).includes(sectorFilter);
      return matchesSearch && matchesType && matchesStatus && matchesRegistrationType && matchesSector;
    })
    .sort((a, b) => {
      if (sortBy === 'date_asc' || sortBy === 'date_desc') {
        const aTime = new Date(a.requestDateRaw || 0).getTime() || 0;
        const bTime = new Date(b.requestDateRaw || 0).getTime() || 0;
        return sortBy === 'date_asc' ? aTime - bTime : bTime - aTime;
      }
      if (sortBy === 'registration_type_asc') {
        return String(a.requestSource || '').localeCompare(String(b.requestSource || ''));
      }
      if (sortBy === 'sector_asc') {
        return getSectorLabels(a).join(', ').localeCompare(getSectorLabels(b).join(', '));
      }
      if (sortBy === 'status_asc') {
        return getStatusLabel(a.status).localeCompare(getStatusLabel(b.status));
      }
      return 0;
    });

  const hasActiveFilters =
    searchTerm ||
    typeFilter ||
    statusFilter ||
    registrationTypeFilter ||
    sectorFilter ||
    sortBy !== 'date_desc';
  const activeFilterCount = [
    typeFilter,
    statusFilter,
    registrationTypeFilter,
    sectorFilter,
    sortBy !== 'date_desc' ? sortBy : '',
  ].filter(Boolean).length;

  const handleResetFilters = () => {
    setSearchTerm('');
    setTypeFilter('');
    setStatusFilter('');
    setRegistrationTypeFilter('');
    setSectorFilter('');
    setSortBy('date_desc');
  };

  const handleViewRequest = (request) => {
    setSelectedRequest(request);
    setShowViewModal(true);
  };

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const requestRef = String(params.get('request') || '').trim();
    if (!requestRef) return;

    setAutoOpenRequestRef(requestRef);
    setSearchTerm(requestRef);
  }, []);

  useEffect(() => {
    if (!autoOpenRequestRef || autoOpenHandledRef.current || requests.length === 0) return;

    const target = requests.find((request) =>
      [request.id, request.requestControlNo, request.controlNo]
        .map((value) => String(value || '').trim())
        .includes(autoOpenRequestRef),
    );

    if (!target) return;

    autoOpenHandledRef.current = true;
    setSelectedRequest(target);
    setShowViewModal(true);
  }, [autoOpenRequestRef, requests]);

  const toggleVerificationRequirement = (index) => {
    setSelectedRequest((prev) => {
      if (!prev) return prev;
      if (prev.requestSource !== 'walk-in') return prev;
      const current = Array.isArray(prev.requirementsChecklist) ? prev.requirementsChecklist : [];
      const next = current.map((item, idx) =>
        idx === index
          ? {
              ...item,
              checked: !isCheckedRequirement(item),
            }
          : item,
      );
      return {
        ...prev,
        requirementsChecklist: next,
        requirementsCompleted: getRequirementsCompleted(next, prev.requirementsCompleted),
      };
    });
  };

  const handleOpenDecision = (request, type) => {
    setSelectedRequest(request);
    setDecisionType(type);
    setRemarks('');
    setShowDecisionModal(true);
  };

  const openValidId = async (pathOrUrl) => {
    if (!pathOrUrl) return;

    try {
      // Legacy: stored as full URL
      if (/^https?:\/\//i.test(pathOrUrl)) {
        openDocumentPreview(pathOrUrl, pathOrUrl);
        return;
      }

      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData?.session?.access_token;

      if (!token) {
        throw new Error('Please sign in again.');
      }

      const res = await fetch(`/api/documents/view?path=${encodeURIComponent(pathOrUrl)}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = await res.json();

      if (!res.ok || json?.error) {
        throw new Error(json?.error || 'Unable to open document.');
      }

      const url = json?.data?.url;
      if (!url) throw new Error('Unable to open document.');

      openDocumentPreview(url, pathOrUrl);
    } catch (err) {
      openAlert({
        title: 'Open document failed',
        message: err?.message || 'Unable to open the uploaded ID. Please try again.',
        variant: 'error',
      });
    }
  };

  const handleConfirmDecision = async () => {
    if (!selectedRequest || !decisionType) return;

    const newStatus =
      decisionType === 'approve'
        ? 'Approved'
        : decisionType === 'archive'
          ? 'Rejected'
          : decisionType === 'unarchive'
            ? 'Pending'
            : 'Released';

    // Extra safety guards
    if (
      (decisionType === 'approve' || decisionType === 'archive') &&
      !['Pending', 'Resubmitted'].includes(selectedRequest.status)
    ) {
      setStatus({
        type: 'error',
        message: 'Only pending/resubmitted requests can be approved or marked incomplete.',
      });
      return;
    }

    if (decisionType === 'release' && selectedRequest.status !== 'Approved') {
      setStatus({
        type: 'error',
        message: 'Only approved requests can be marked as released.',
      });
      return;
    }

    if (decisionType === 'unarchive' && !isIncompleteStatus(selectedRequest.status)) {
      setStatus({
        type: 'error',
        message: 'Only incomplete requests can be reopened.',
      });
      return;
    }

    setStatus(null);
    setIsUpdatingStatus(true);

    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData?.session?.access_token;

      if (!token) {
        throw new Error('Unauthorized. Please sign in again.');
      }

      const requestKey = selectedRequest?.requestControlNo || selectedRequest?.id;
      if (!requestKey || requestKey === 'undefined' || requestKey === 'null') {
        throw new Error('Missing request id. Please refresh the page and try again.');
      }

      const response = await fetch(`/api/assistance-requests/${encodeURIComponent(requestKey)}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          status: newStatus,
          decision_remarks: remarks || null,
          control_number: selectedRequest?.requestControlNo || null,
          resident_control_number: selectedRequest?.controlNo || null,
          request_id: selectedRequest?.id || null,
          requirements_checklist: selectedRequest?.requirementsChecklist || [],
          requirements_completed: getRequirementsCompleted(
            selectedRequest?.requirementsChecklist,
            selectedRequest?.requirementsCompleted,
          ),
        }),
      });

      const result = await response.json();
      if (!response.ok || result?.error) {
        throw new Error(result?.error || 'Failed to update request status.');
      }

      clearClientCachePrefix('admin-');
      clearClientCachePrefix('beneficiary-dashboard:');

      const updatedProcessedBy = result?.data?.processed_by;
      const updatedRemarks = result?.data?.decision_remarks;
      const updatedChecklist = result?.data?.requirements_checklist;
      const updatedCompleted = result?.data?.requirements_completed;

      setRequests((prev) =>
        prev.map((req) =>
          req.requestControlNo === selectedRequest.requestControlNo || req.id === selectedRequest.id
            ? {
                ...req,
                status: newStatus,
                statusLabel: getStatusLabel(newStatus),
                processedBy: updatedProcessedBy ?? req.processedBy,
                decisionRemarks: updatedRemarks ?? req.decisionRemarks,
                requirementsChecklist: Array.isArray(updatedChecklist)
                  ? updatedChecklist
                  : req.requirementsChecklist,
                requirementsCompleted: getRequirementsCompleted(
                  Array.isArray(updatedChecklist)
                    ? updatedChecklist
                    : req.requirementsChecklist,
                  updatedCompleted ?? req.requirementsCompleted,
                ),
              }
            : req,
        ),
      );

      const statusLabel = getStatusLabel(newStatus);
      const actionLabel =
        statusLabel === 'Approved'
          ? 'approved'
          : statusLabel === 'Incomplete'
            ? 'marked incomplete'
            : statusLabel === 'Pending'
              ? 'reopened'
              : statusLabel === 'Resubmitted'
                ? 'marked for resubmission'
                : 'marked as released';

      setStatus({
        type: result.notification?.ok === false ? 'error' : 'success',
        message:
          `Request ${selectedRequest.requestControlNo || selectedRequest.controlNo} has been ${actionLabel}.` +
          formatDeliveryResult(result.notification || (result.sms ? { ...result.sms, channel: 'sms' } : null)),
      });

      if (result.sms?.ok === false && !result.sms?.skipped) {
        console.warn('Assistance status SMS failed:', result.sms.error);
      }
    } catch (err) {
      console.error('Failed to update request status:', err);
      openAlert({
        title: 'Update failed',
        message: err?.message || 'Failed to update request status. Please try again.',
        variant: 'error',
      });
      setStatus({
        type: 'error',
        message: 'Failed to update request status. Please try again.',
      });
    } finally {
      setIsUpdatingStatus(false);
      setShowDecisionModal(false);
      setShowViewModal(false);
      setSelectedRequest(null);
      setRemarks('');
    }
  };

  const getStatusBadge = (status) => {
    const label = getStatusLabel(status);
    return <Badge>{label}</Badge>;
  };

  const getTypeBadge = (type) => {
    const variants = {
      'Medicine Assistance': 'green',
      'Confinement Assistance': 'blue',
      'Burial Assistance': 'purple',
      Others: 'secondary',
    };
    return <Badge variant={variants[type] || 'default'}>{type}</Badge>;
  };

  const formatProcessedBy = (value) => {
    const raw = String(value || '').trim();
    if (!raw) return '-';
    return raw.includes('@') ? raw.split('@')[0] : raw;
  };

  const columns = [
    { key: 'controlNo', label: 'Control No.' },
    { key: 'requester', label: 'Requester' },
    { key: 'beneficiary', label: 'Beneficiary' },
    {
      key: 'type',
      label: 'Type',
      render: (type) => getTypeBadge(type),
    },
    { key: 'date', label: 'Date' },

    { key: 'amount', label: 'Amount' },
    {
      key: 'requestSource',
      label: 'Registration Type',
      render: (_, row) =>
        row.requestSource === 'online'
          ? <Badge variant="success">Online</Badge>
          : <Badge variant="secondary">Walk-in</Badge>,
    },
    {
      key: 'status',
      label: 'Status',
      render: (status) => getStatusBadge(status),
    },
    {
      key: 'processedBy',
      label: 'Processed By',
      render: (value) => formatProcessedBy(value),
    },
    {
      key: 'actions',
      label: 'Actions',
      render: (_, row) => (
        <div className={styles.actionButtons}>
          <button 
            className={styles.viewBtn}
            onClick={() => handleViewRequest(row)}
            title="View Details"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
              <circle cx="12" cy="12" r="3" />
            </svg>
          </button>
          {['Pending', 'Resubmitted'].includes(row.status) && (
            <>
              <button 
                className={styles.approveBtn}
                onClick={() => handleOpenDecision(row, 'approve')}
                title="Approve"
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <polyline points="20 6 9 17 4 12" />
                </svg>
              </button>
              <button
                className={styles.archiveBtn}
                onClick={() => handleOpenDecision(row, 'archive')}
                title="Mark incomplete"
              >
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <circle cx="12" cy="12" r="10" />
                  <line x1="15" y1="9" x2="9" y2="15" />
                  <line x1="9" y1="9" x2="15" y2="15" />
                </svg>
              </button>
            </>
          )}
          {isIncompleteStatus(row.status) && (
            <button
              className={styles.releaseBtn}
              onClick={() => handleOpenDecision(row, 'unarchive')}
              title="Reopen"
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M21 8v13H3V8" />
                <path d="M1 3h22v5H1z" />
                <path d="M12 12v5" />
                <path d="M9 15l3 3 3-3" />
              </svg>
            </button>
          )}
          {row.status === 'Approved' && (
            <button
              className={styles.releaseBtn}
              onClick={() => handleOpenDecision(row, 'release')}
              title="Mark as Released"
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M8 3h5a4 4 0 0 1 0 8H8" />
                <line x1="8" y1="3" x2="8" y2="21" />
                <line x1="8" y1="7" x2="16" y2="7" />
                <line x1="8" y1="10" x2="16" y2="10" />
              </svg>
            </button>
          )}
        </div>
      ),
    },
  ];

  const pendingCount = requests.filter((r) => ['Pending', 'Resubmitted'].includes(r.status)).length;

  return (
    <div className={styles.requestsPage}>
      {/* Summary Cards */}
      <div className={styles.summaryCards}>
        <div className={styles.summaryCard}>
          <div className={styles.summaryIcon} style={{ backgroundColor: '#fef3c7', color: '#d97706' }}>
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <circle cx="12" cy="12" r="10" />
              <polyline points="12 6 12 12 16 14" />
            </svg>
          </div>
          <div className={styles.summaryInfo}>
            <span className={styles.summaryValue}>{pendingCount}</span>
            <span className={styles.summaryLabel}>Pending / Resubmitted</span>
          </div>
        </div>
        <div className={styles.summaryCard}>
          <div className={styles.summaryIcon} style={{ backgroundColor: '#dbeafe', color: '#1e40af' }}>
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" />
              <polyline points="22 4 12 14.01 9 11.01" />
            </svg>
          </div>
          <div className={styles.summaryInfo}>
            <span className={styles.summaryValue}>{requests.filter(r => r.status === 'Approved').length}</span>
            <span className={styles.summaryLabel}>Approved</span>
          </div>
        </div>
        <div className={styles.summaryCard}>
          <div className={styles.summaryIcon} style={{ backgroundColor: '#dcfce7', color: '#16a34a' }}>
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M8 3h5a4 4 0 0 1 0 8H8" />
              <line x1="8" y1="3" x2="8" y2="21" />
              <line x1="8" y1="7" x2="16" y2="7" />
              <line x1="8" y1="10" x2="16" y2="10" />
            </svg>
          </div>
          <div className={styles.summaryInfo}>
            <span className={styles.summaryValue}>{requests.filter(r => r.status === 'Released').length}</span>
            <span className={styles.summaryLabel}>Released</span>
          </div>
        </div>
        <div className={styles.summaryCard}>
          <div className={styles.summaryIcon} style={{ backgroundColor: '#fee2e2', color: '#dc2626' }}>
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <circle cx="12" cy="12" r="10" />
              <line x1="15" y1="9" x2="9" y2="15" />
              <line x1="9" y1="9" x2="15" y2="15" />
            </svg>
          </div>
          <div className={styles.summaryInfo}>
            <span className={styles.summaryValue}>
              {requests.filter((r) => isIncompleteStatus(r.status)).length}
            </span>
            <span className={styles.summaryLabel}>Incomplete</span>
          </div>
        </div>
      </div>

      <Card padding={false} className={styles.requestsCard}>
        <PageHeader
          title="Assistance Requests"
          subtitle="Review and process pending assistance requests"
        >
        </PageHeader>

        {status && (
          <div
            className={`${styles.statusBanner} ${
              status.type === 'success'
                ? styles.statusBannerSuccess
                : styles.statusBannerError
            }`}
            role="alert"
          >
            {status.message}
          </div>
        )}

        <FilterBar className={styles.filters}>
          <SearchInput
            value={searchTerm}
            onChange={setSearchTerm}
            placeholder="Search by name or control number..."
            className={styles.searchInput}
          />
          <div className={styles.touchFilterToolbar}>
            <button
              type="button"
              className={`${styles.touchFilterToggle} ${mobileFiltersOpen ? styles.touchFilterToggleOpen : ''}`}
              aria-expanded={mobileFiltersOpen}
              aria-controls="assistance-request-filters"
              onClick={() => setMobileFiltersOpen((open) => !open)}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <path d="M4 6h16M7 12h10M10 18h4" />
              </svg>
              Filters
              {activeFilterCount > 0 ? <span className={styles.touchFilterCount}>{activeFilterCount}</span> : null}
              <svg
                className={styles.touchFilterChevron}
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <polyline points="6 9 12 15 18 9" />
              </svg>
            </button>
            {hasActiveFilters ? (
              <button type="button" className={styles.touchClearFilters} onClick={handleResetFilters}>Clear</button>
            ) : null}
          </div>
          <div
            id="assistance-request-filters"
            className={`${styles.filterSelects} ${mobileFiltersOpen ? styles.filterSelectsOpen : ''}`}
            role="group"
            aria-label="Filter requests"
          >
            <div className={styles.filterGroup}>
              <label className={styles.filterLabel} htmlFor="request-sort">Sort By</label>
              <select id="request-sort" className={styles.select} value={sortBy} onChange={(e) => setSortBy(e.target.value)}>
                {sortOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
              </select>
            </div>
            <div className={styles.filterGroup}>
              <label className={styles.filterLabel} htmlFor="request-registration">Registration Type</label>
              <select id="request-registration" className={styles.select} value={registrationTypeFilter} onChange={(e) => setRegistrationTypeFilter(e.target.value)}>
                {registrationTypeOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
              </select>
            </div>
            <div className={styles.filterGroup}>
              <label className={styles.filterLabel} htmlFor="request-sector">Sector</label>
              <select id="request-sector" className={styles.select} value={sectorFilter} onChange={(e) => setSectorFilter(e.target.value)}>
                {sectorOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
              </select>
            </div>
            <div className={styles.filterGroup}>
              <label className={styles.filterLabel} htmlFor="request-type">Assistance Type</label>
              <select id="request-type" className={styles.select} value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)}>
                {typeOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
              </select>
            </div>
            <div className={styles.filterGroup}>
              <label className={styles.filterLabel} htmlFor="request-status">Status</label>
              <select id="request-status" className={styles.select} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
                {statusOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
              </select>
            </div>
            <Button
              type="button"
              variant="secondary"
              onClick={handleResetFilters}
              disabled={!hasActiveFilters}
              className={styles.resetFiltersBtn}
            >
              Reset
            </Button>
          </div>
        </FilterBar>

        {/* Desktop Table View */}
        <div className={styles.tableView}>
          {loading ? (
            <div className={styles.emptyCard}>Loading requests...</div>
          ) : (
            <Table columns={columns} data={filteredRequests} fitToContainer />
          )}
        </div>

        {/* Mobile Card View */}
        <div className={styles.mobileCardView}>
          {loading ? (
            <div className={styles.emptyCard}>Loading requests...</div>
          ) : filteredRequests.length === 0 ? (
            <div className={styles.emptyCard}>No requests found</div>
          ) : (
            filteredRequests.map((request) => (
              <div key={request.id} className={styles.requestCard}>
                <div className={styles.cardHeader}>
                  <div className={styles.cardHeaderLeft}>
                    <span className={styles.cardMobileName}>{request.beneficiary}</span>
                    <span className={styles.cardControlNo}>{request.controlNo}</span>
                    {getStatusBadge(request.status)}
                  </div>
                  <div className={styles.cardActions}>
                    <button 
                      className={styles.viewBtn}
                      onClick={() => handleViewRequest(request)}
                      title="View Details"
                    >
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                        <circle cx="12" cy="12" r="3" />
                      </svg>
                      <span className={styles.cardMobileViewLabel}>View details</span>
                    </button>
                    {['Pending', 'Resubmitted'].includes(request.status) && (
                      <>
                        <button 
                          className={styles.approveBtn}
                          onClick={() => handleOpenDecision(request, 'approve')}
                          title="Approve"
                        >
                          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                            <polyline points="20 6 9 17 4 12" />
                          </svg>
                        </button>
                        <button
                          className={styles.archiveBtn}
                          onClick={() => handleOpenDecision(request, 'archive')}
                          title="Mark incomplete"
                        >
                          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                            <circle cx="12" cy="12" r="10" />
                            <line x1="15" y1="9" x2="9" y2="15" />
                            <line x1="9" y1="9" x2="15" y2="15" />
                          </svg>
                        </button>
                      </>
                    )}
                    {isIncompleteStatus(request.status) && (
                      <button
                        className={styles.releaseBtn}
                        onClick={() => handleOpenDecision(request, 'unarchive')}
                        title="Reopen"
                      >
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                          <path d="M21 8v13H3V8" />
                          <path d="M1 3h22v5H1z" />
                          <path d="M12 12v5" />
                          <path d="M9 15l3 3 3-3" />
                        </svg>
                      </button>
                    )}
                    {request.status === 'Approved' && (
                      <button
                        className={styles.releaseBtn}
                        onClick={() => handleOpenDecision(request, 'release')}
                        title="Mark as Released"
                      >
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                          <path d="M8 3h5a4 4 0 0 1 0 8H8" />
                          <line x1="8" y1="3" x2="8" y2="21" />
                          <line x1="8" y1="7" x2="16" y2="7" />
                          <line x1="8" y1="10" x2="16" y2="10" />
                        </svg>
                      </button>
                    )}
                  </div>
                </div>
                <div className={styles.cardBody}>
                  <div className={styles.cardRow}>
                    <span className={styles.cardLabel}>Requester</span>
                    <span className={styles.cardValue}>{request.requester}</span>
                  </div>
                  <div className={styles.cardRow}>
                    <span className={styles.cardLabel}>Beneficiary</span>
                    <span className={styles.cardValue}>{request.beneficiary}</span>
                  </div>
                  <div className={styles.cardRow}>
                    <span className={styles.cardLabel}>Type</span>
                    {getTypeBadge(request.type)}
                  </div>
                  <div className={styles.cardRow}>
                    <span className={styles.cardLabel}>Amount</span>
                    <span className={styles.cardValue}>{request.amount}</span>
                  </div>
                  <div className={styles.cardRow}>
                    <span className={styles.cardLabel}>Date</span>
                    <span className={styles.cardValue}>{request.date}</span>
                  </div>
                  <div className={styles.cardRow}>
                    <span className={styles.cardLabel}>Registration Type</span>
                    <span className={styles.cardValue}>
                      {request.requestSource === 'online' ? 'Online' : 'Walk-in'}
                    </span>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>

        <DataTableFooter
          showing={filteredRequests.length}
          total={pagination.total}
          itemName="requests"
          page={pagination.page}
          pageSize={pagination.pageSize}
          totalPages={pagination.totalPages}
          onPageChange={(page) => setPagination((prev) => ({ ...prev, page }))}
          onPageSizeChange={(pageSize) => setPagination((prev) => ({ ...prev, page: 1, pageSize }))}
        />
      </Card>

      {/* View Request Modal */}
      <Modal
        isOpen={showViewModal}
        onClose={() => setShowViewModal(false)}
        title="Request Details"
        size="large"
        footer={
          ['Pending', 'Resubmitted'].includes(selectedRequest?.status) ? (
            <div className={styles.modalFooter}>
              <Button variant="secondary" onClick={() => setShowViewModal(false)}>
                Close
              </Button>
              <Button variant="secondary" onClick={() => handleOpenDecision(selectedRequest, 'archive')}>
                Mark Incomplete
              </Button>
              <Button onClick={() => handleOpenDecision(selectedRequest, 'approve')}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <polyline points="20 6 9 17 4 12" />
                </svg>
                Approve
              </Button>
            </div>
          ) : isIncompleteStatus(selectedRequest?.status) ? (
            <div className={styles.modalFooter}>
              <Button variant="secondary" onClick={() => setShowViewModal(false)}>
                Close
              </Button>
              <Button onClick={() => handleOpenDecision(selectedRequest, 'unarchive')}>
                Reopen
              </Button>
            </div>
          ) : selectedRequest?.status === 'Approved' ? (
            <div className={styles.modalFooter}>
              <Button variant="secondary" onClick={() => setShowViewModal(false)}>
                Close
              </Button>
              <Button onClick={() => handleOpenDecision(selectedRequest, 'release')}>
                Mark as Released
              </Button>
            </div>
          ) : (
            <Button variant="secondary" onClick={() => setShowViewModal(false)}>
              Close
            </Button>
          )
        }
      >
        {selectedRequest && (
          <div className={styles.requestDetails}>
            {(() => {
              const verificationCompleted = getRequirementsCompleted(
                selectedRequest.requirementsChecklist,
                selectedRequest.requirementsCompleted,
              );

              return (
                <>
            <div className={styles.detailsHeader}>
              <div className={styles.controlNumber}>{selectedRequest.controlNo}</div>
              {getStatusBadge(selectedRequest.status)}
            </div>

            {(() => {
              const norm = (v) => String(v || '').trim().toLowerCase();
              const samePerson =
                norm(selectedRequest.requester) === norm(selectedRequest.beneficiary) &&
                norm(selectedRequest.requesterContact) === norm(selectedRequest.beneficiaryContact) &&
                norm(selectedRequest.requesterAddress) === norm(selectedRequest.beneficiaryAddress);

              if (samePerson) {
                return (
                  <div className={styles.detailsGrid}>
                    <div className={`${styles.detailSection} ${styles.selfRequestSection}`}>
                      <div className={styles.detailSectionTitleRow}>
                        <h4>Beneficiary (Self-request)</h4>
                        <span className={styles.selfRequestBadge}>Self-request</span>
                      </div>
                      <p className={styles.selfRequestNote}>
                        No representative. The beneficiary requested directly.
                      </p>
                      <div className={styles.detailFieldsGrid}>
                        <div className={styles.detailField}>
                          <span className={styles.detailFieldLabel}>Name</span>
                          <span className={styles.detailFieldValue}>{selectedRequest.requester || 'Not provided'}</span>
                        </div>
                        <div className={styles.detailField}>
                          <span className={styles.detailFieldLabel}>Contact</span>
                          <span className={styles.detailFieldValue}>{selectedRequest.requesterContact || 'Not provided'}</span>
                        </div>
                        <div className={`${styles.detailField} ${styles.wideDetailField}`}>
                          <span className={styles.detailFieldLabel}>Address</span>
                          <span className={styles.detailFieldValue}>{selectedRequest.requesterAddress || 'Not provided'}</span>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              }

              return (
                <div className={styles.detailsGrid}>
                  <div className={styles.detailSection}>
                    <h4>Representative Information</h4>
                    <div className={styles.detailRow}>
                      <span className={styles.detailLabel}>Name:</span>
                      <span className={styles.detailValue}>{selectedRequest.requester || 'Not provided'}</span>
                    </div>
                    <div className={styles.detailRow}>
                      <span className={styles.detailLabel}>Contact:</span>
                      <span className={styles.detailValue}>{selectedRequest.requesterContact || 'Not provided'}</span>
                    </div>
                    <div className={styles.detailRow}>
                      <span className={styles.detailLabel}>Address:</span>
                      <span className={styles.detailValue}>{selectedRequest.requesterAddress || 'Not provided'}</span>
                    </div>
                  </div>

                  <div className={styles.detailSection}>
                    <h4>Beneficiary Information</h4>
                    <div className={styles.detailRow}>
                      <span className={styles.detailLabel}>Name:</span>
                      <span className={styles.detailValue}>{selectedRequest.beneficiary || 'Not provided'}</span>
                    </div>
                    <div className={styles.detailRow}>
                      <span className={styles.detailLabel}>Contact:</span>
                      <span className={styles.detailValue}>{selectedRequest.beneficiaryContact || 'Not provided'}</span>
                    </div>
                    <div className={styles.detailRow}>
                      <span className={styles.detailLabel}>Address:</span>
                      <span className={styles.detailValue}>{selectedRequest.beneficiaryAddress || 'Not provided'}</span>
                    </div>
                  </div>
                </div>
              );
            })()}

            <div className={`${styles.detailSection} ${styles.profileDetailSection}`}>
              <h4>Beneficiary Personal Information</h4>
              <div className={styles.detailFieldsGrid}>
                {[
                  ['Control No', selectedRequest.residentControlNumber || 'Not provided'],
                  ['Birthday', selectedRequest.residentBirthday || 'Not provided'],
                  ['Birthplace', selectedRequest.residentBirthplace || 'Not provided'],
                  ['Sex', selectedRequest.residentSex || 'Not provided'],
                  ['Citizenship', selectedRequest.residentCitizenship || 'Not provided'],
                  ['Civil Status', selectedRequest.residentCivilStatus || 'Not provided'],
                  ['Sectors', selectedRequest.sectorText || 'None'],
                ].map(([label, value]) => (
                  <div
                    className={label === 'Sectors' ? `${styles.detailField} ${styles.wideDetailField}` : styles.detailField}
                    key={label}
                  >
                    <span className={styles.detailFieldLabel}>{label}</span>
                    <span className={styles.detailFieldValue}>{value}</span>
                  </div>
                ))}
              </div>
            </div>



            <div className={styles.detailSection}>
              <h4>Remarks</h4>
              <div className={styles.detailRow}>
                <span className={styles.detailLabel}>Decision Remarks:</span>
                <span className={styles.detailValue}>
                  {selectedRequest.decisionRemarks || 'None'}
                </span>
              </div>
            </div>

            <div className={styles.assistanceInfo}>
              <div className={styles.infoCard}>
                <span className={styles.infoLabel}>Type of Assistance</span>
                <span className={styles.infoValue}>{selectedRequest.type}</span>
              </div>
              <div className={styles.infoCard}>
                <span className={styles.infoLabel}>Amount</span>
                <span className={styles.infoValue}>{selectedRequest.amount}</span>
              </div>
              <div className={styles.infoCard}>
                <span className={styles.infoLabel}>Date Filed</span>
                <span className={styles.infoValue}>{selectedRequest.date}</span>
              </div>
              <div className={styles.infoCard}>
                <span className={styles.infoLabel}>Processed By</span>
                <span className={styles.infoValue}>{formatProcessedBy(selectedRequest.processedBy)}</span>
              </div>
              <div className={`${styles.infoCard} ${styles.wideInfoCard}`}>
                <span className={styles.infoLabel}>Requirements Verification</span>
                <div className={`${styles.infoValue} ${styles.requirementsContent}`}>
                  <div className={styles.verificationPanel}>
                    <p className={styles.verificationHeading}>Requirements Verification Checklist</p>
                    <div className={styles.verificationChecklist}>
                      {selectedRequest.requirementsChecklist?.length ? (
                        selectedRequest.requirementsChecklist.map((item, idx) => (
                          <label key={String(item?.label || idx)} className={styles.verificationRow}>
                            <input
                              type="checkbox"
                              checked={isCheckedRequirement(item)}
                              onChange={() => toggleVerificationRequirement(idx)}
                              disabled={selectedRequest.requestSource !== 'walk-in'}
                            />
                            <span>{item?.label || `Requirement ${idx + 1}`}</span>
                          </label>
                        ))
                      ) : (
                        <span className={styles.verificationEmpty}>No checklist available for this request.</span>
                      )}
                    </div>
                    <div
                      className={`${styles.verificationStatus} ${
                        verificationCompleted ? styles.verificationStatusComplete : styles.verificationStatusIncomplete
                      }`}
                    >
                      <span>Status</span>
                      <strong>{verificationCompleted ? 'Completed' : 'Incomplete'}</strong>
                    </div>
                    {selectedRequest.requestSource === 'online' ? (
                      <p className={styles.verificationHint}>
                        Online request checklist is auto-checked from uploaded documents.
                      </p>
                    ) : (
                      <p className={styles.verificationHint}>
                        Walk-in request checklist is verified manually from physical requirements.
                      </p>
                    )}
                  </div>

                  {selectedRequest.requestSource === 'online' ? (
                    <div className={styles.uploadedDocsSection}>
                      <p className={styles.uploadedDocsHeading}>
                        Attached Documents: View all submitted files for verification.
                      </p>
                      {selectedRequest.requirementFiles?.length ? (
                        <div className={styles.uploadedDocsList}>
                          {selectedRequest.requirementFiles.map((file, idx) => (
                            <div key={`${file.file_url}-${idx}`} className={styles.uploadedDocItem}>
                              <div className={styles.uploadedDocMeta}>
                                <span className={styles.uploadedDocName}>Document {idx + 1}</span>
                                <span className={styles.uploadedDocType}>
                                  {isLikelyImage(file.file_url) ? 'Image' : 'Document'}
                                </span>
                                {file.file_name ? (
                                  <span className={styles.uploadedDocFilename}>{file.file_name}</span>
                                ) : null}
                              </div>
                              <button
                                type="button"
                                className={styles.validIdLink}
                                onClick={() => openValidId(file.file_url)}
                              >
                                View
                              </button>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <span className={styles.verificationEmpty}>No uploaded files found for this online request.</span>
                      )}
                    </div>
                  ) : (
                    <p className={styles.walkInNotice}>
                      Walk-in / physical requirements submitted. No uploaded images are required; please verify each checklist item.
                    </p>
                  )}
                </div>
              </div>
            </div>
                </>
              );
            })()}
          </div>
        )}
      </Modal>

      <DocumentPreviewModal
        isOpen={documentPreview.open}
        onClose={closeDocumentPreview}
        url={documentPreview.url}
        path={documentPreview.path}
      />

      {/* Decision Confirmation Modal */}
      <Modal
        isOpen={showDecisionModal}
        onClose={() => setShowDecisionModal(false)}
        title={
          decisionType === 'approve'
            ? 'Approve Request'
            : decisionType === 'archive'
              ? 'Mark Incomplete Request'
              : decisionType === 'unarchive'
                ? 'Reopen Request'
                : 'Mark as Released'
        }
        size="small"
        footer={
          <div className={styles.modalFooter}>
            <Button
              variant="secondary"
              onClick={() => setShowDecisionModal(false)}
              disabled={isUpdatingStatus}
            >
              Cancel
            </Button>
            <Button 
              variant={decisionType === 'archive' ? 'secondary' : 'primary'} 
              onClick={handleConfirmDecision}
              disabled={isUpdatingStatus}
            >
              {isUpdatingStatus
                ? 'Saving...'
                : decisionType === 'approve'
                  ? 'Confirm Approval'
                  : decisionType === 'archive'
                    ? 'Confirm Mark Incomplete'
                    : decisionType === 'unarchive'
                      ? 'Confirm Reopen'
                      : 'Confirm Release'}
            </Button>
          </div>
        }
      >
        {selectedRequest && (
          <div className={styles.decisionContent}>
            <div 
              className={styles.decisionIcon}
              style={{ 
                backgroundColor:
                  decisionType === 'approve'
                    ? '#dcfce7'
                    : decisionType === 'archive'
                      ? '#fee2e2'
                      : '#dbeafe',
                color:
                  decisionType === 'approve'
                    ? '#16a34a'
                    : decisionType === 'archive'
                      ? '#dc2626'
                      : '#2563eb',
              }}
            >
              {decisionType === 'approve' ? (
                <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <polyline points="20 6 9 17 4 12" />
                </svg>
              ) : decisionType === 'archive' ? (
                <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <circle cx="12" cy="12" r="10" />
                  <line x1="15" y1="9" x2="9" y2="15" />
                  <line x1="9" y1="9" x2="15" y2="15" />
                </svg>
              ) : decisionType === 'unarchive' ? (
                <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M21 8v13H3V8" />
                  <path d="M1 3h22v5H1z" />
                  <path d="M12 12v5" />
                  <path d="M9 15l3 3 3-3" />
                </svg>
              ) : (
                <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M8 3h5a4 4 0 0 1 0 8H8" />
                  <line x1="8" y1="3" x2="8" y2="21" />
                  <line x1="8" y1="7" x2="16" y2="7" />
                  <line x1="8" y1="10" x2="16" y2="10" />
                </svg>
              )}
            </div>
            <h4 className={styles.decisionTitle}>
              {decisionType === 'approve'
                ? 'Approve this assistance request?'
                : decisionType === 'archive'
                  ? 'Mark this assistance request as incomplete?'
                  : decisionType === 'unarchive'
                    ? 'Reopen this assistance request?'
                    : 'Mark this assistance request as released?'}
            </h4>
            <p className={styles.decisionDesc}>
              Control No: <strong>{selectedRequest.controlNo}</strong><br />
              Requester: <strong>{selectedRequest.requester}</strong><br />
              Amount: <strong>{selectedRequest.amount}</strong>
              {decisionType === 'archive' ? (
                <>
                  <br />
                  <br />
                  The request will be marked incomplete, not deleted. You can reopen it from the Incomplete list.
                </>
              ) : null}
            </p>
            <div className={styles.remarksSection}>
              <label className={styles.remarksLabel}>Remarks (Optional)</label>
              <textarea
                className={styles.remarksInput}
                value={remarks}
                onChange={(e) => setRemarks(e.target.value)}
                placeholder={
                  decisionType === 'approve'
                    ? 'Add any notes for this approval...'
                    : decisionType === 'archive'
                      ? 'List missing documents or requirements (sent via SMS)...'
                      : 'Add any notes (optional)...'
                }
                rows={3}
              />
            </div>
          </div>
        )}
      </Modal>

      {/* Alert Modal */}
      <Modal
        isOpen={!!alertState.open}
        onClose={closeAlert}
        title={alertState.title || 'Notice'}
        size="small"
        footer={
          <div className={styles.modalFooter}>
            <Button onClick={closeAlert}>OK</Button>
          </div>
        }
      >
        <p>{alertState.message}</p>
      </Modal>
    </div>
  );
}
