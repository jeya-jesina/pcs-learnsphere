import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  Award,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  Eye,
  FileSpreadsheet,
  FolderArchive,
  Plus,
  Printer,
  Send,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import toast from 'react-hot-toast';
import { PcsCompletionCertificate } from '../../components/certificates/PcsCompletionCertificate';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { EmptyState } from '../../components/ui/EmptyState';
import { ErrorState } from '../../components/ui/ErrorState';
import { FilterBar } from '../../components/ui/FilterBar';
import { Input } from '../../components/ui/Input';
import { Modal } from '../../components/ui/Modal';
import { PageHeader } from '../../components/ui/PageHeader';
import { PageLoader } from '../../components/ui/Skeleton';
import { StatCard } from '../../components/ui/StatCard';
import api from '../../services/api';
import { formatDate, getApiErrorMessage, showApiErrorToast } from '../../utils/formatters';

const PURPOSES = ['Internship', 'Course', 'Project'];

const SOURCE_LABELS = {
  auto: { label: 'Auto', tone: 'blue' },
  manual: { label: 'Manual', tone: 'neutral' },
  bulk_upload: { label: 'Bulk XL', tone: 'navy' },
};

const PURPOSE_TONES = {
  Internship: 'navy',
  Course: 'blue',
  Project: 'warning',
};

function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

function normalizeHeaderKey(key) {
  return String(key || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function parseExcelDate(val) {
  if (val === null || val === undefined || val === '') return '';
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    return val.toISOString().slice(0, 10);
  }
  if (typeof val === 'number') {
    const parsed = XLSX.SSF.parse_date_code(val);
    if (parsed && parsed.y && parsed.m && parsed.d) {
      return `${String(parsed.y).padStart(4, '0')}-${String(parsed.m).padStart(2, '0')}-${String(parsed.d).padStart(2, '0')}`;
    }
  }
  const str = String(val).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str;
  const dmy = str.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (dmy) {
    const [, d, m, y] = dmy;
    return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  }
  const dt = new Date(str);
  if (!Number.isNaN(dt.getTime())) {
    return dt.toISOString().slice(0, 10);
  }
  return '';
}

function normalizePurpose(val) {
  const raw = String(val || '').trim().toLowerCase();
  if (raw.includes('intern')) return 'Internship';
  if (raw.includes('proj')) return 'Project';
  if (raw.includes('course') || raw.includes('train')) return 'Course';
  return '';
}

function downloadSampleExcel() {
  const rows = [
    {
      'Student Name': 'Arun Kumar',
      Email: 'arun.kumar@example.com',
      'Purpose of Joining': 'Internship',
      'Course Name': 'Full Stack Web Development',
      'From Date': '2026-06-01',
      'To Date': '2026-08-31',
      'Issue Date': todayIso(),
    },
    {
      'Student Name': 'Priya Dharshini',
      Email: 'priya.d@example.com',
      'Purpose of Joining': 'Course',
      'Course Name': 'Python & Data Analytics',
      'From Date': '2026-07-01',
      'To Date': '2026-09-15',
      'Issue Date': todayIso(),
    },
  ];
  const ws = XLSX.utils.json_to_sheet(rows);
  ws['!cols'] = [
    { wch: 22 },
    { wch: 28 },
    { wch: 20 },
    { wch: 30 },
    { wch: 14 },
    { wch: 14 },
    { wch: 14 },
  ];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Certificates');
  XLSX.writeFile(wb, 'PCS-Certificate-Bulk-Template.xlsx');
  toast.success('Sample Excel template downloaded.');
}

function triggerBlobDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

const INITIAL_FORM = {
  recipient_name: '',
  recipient_email: '',
  purpose_of_joining: 'Course',
  course_name: '',
  start_date: '',
  end_date: todayIso(),
  issued_at: todayIso(),
};

export function SuperAdminCertificatesPage() {
  const mountedRef = useRef(true);
  const fileInputRef = useRef(null);

  const [certificates, setCertificates] = useState([]);
  const [stats, setStats] = useState({
    total: 0,
    pending_send: 0,
    sent: 0,
    auto_generated: 0,
    manual_and_bulk: 0,
  });
  const [courseSuggestions, setCourseSuggestions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  // Filters
  const [search, setSearch] = useState('');
  const [purposeFilter, setPurposeFilter] = useState('');
  const [deliveryFilter, setDeliveryFilter] = useState('');
  const [sourceFilter, setSourceFilter] = useState('');
  const [selectedIds, setSelectedIds] = useState([]);

  // Modals & Studio
  const [studioOpen, setStudioOpen] = useState(false);
  const [studioTab, setStudioTab] = useState('single'); // 'single' | 'bulk'
  const [form, setForm] = useState(INITIAL_FORM);
  const [submittingSingle, setSubmittingSingle] = useState(false);

  // Bulk upload state
  const [parsedRows, setParsedRows] = useState([]);
  const [bulkPreviewIndex, setBulkPreviewIndex] = useState(0);
  const [uploadedFileName, setUploadedFileName] = useState('');
  const [submittingBulk, setSubmittingBulk] = useState(false);
  const [bulkResultCerts, setBulkResultCerts] = useState([]);
  const [bulkBatchId, setBulkBatchId] = useState(null);

  // View / Send / Delete modals
  const [viewCert, setViewCert] = useState(null);
  const [sendCert, setSendCert] = useState(null);
  const [sendEmail, setSendEmail] = useState('');
  const [sendingOne, setSendingOne] = useState(false);
  const [bulkSendConfirmOpen, setBulkSendConfirmOpen] = useState(false);
  const [bulkSendTargetIds, setBulkSendTargetIds] = useState([]);
  const [sendingBulk, setSendingBulk] = useState(false);
  const [downloadingZip, setDownloadingZip] = useState(false);
  const [deleteCert, setDeleteCert] = useState(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadCertificates = useCallback(async ({ silent = false } = {}) => {
    if (!silent) {
      setLoading(true);
      setError(null);
    }
    try {
      const { data } = await api.get('/super-admin/certificates', {
        params: {
          ...(search.trim() ? { search: search.trim() } : {}),
          ...(purposeFilter ? { purpose: purposeFilter } : {}),
          ...(deliveryFilter ? { delivery_status: deliveryFilter } : {}),
          ...(sourceFilter ? { source: sourceFilter } : {}),
        },
      });
      if (!mountedRef.current) return;
      setCertificates(data.certificates || []);
      if (data.stats) setStats(data.stats);
    } catch (err) {
      if (!mountedRef.current) return;
      if (!silent) {
        const msg = showApiErrorToast(err);
        setError(msg);
      }
    } finally {
      if (mountedRef.current && !silent) setLoading(false);
    }
  }, [search, purposeFilter, deliveryFilter, sourceFilter]);

  useEffect(() => {
    loadCertificates();
  }, [loadCertificates]);

  useEffect(() => {
    api
      .get('/categories')
      .then(({ data }) => {
        if (!mountedRef.current) return;
        const names = (data.categories || data || [])
          .map((c) => c.name)
          .filter(Boolean);
        setCourseSuggestions([...new Set(names)]);
      })
      .catch(() => {});
  }, []);

  const allVisibleSelected = useMemo(
    () => certificates.length > 0 && certificates.every((c) => selectedIds.includes(c.id)),
    [certificates, selectedIds]
  );

  const toggleSelectAll = () => {
    if (allVisibleSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(certificates.map((c) => c.id));
    }
  };

  const toggleSelectOne = (id) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const downloadPdf = async (cert) => {
    try {
      const res = await api.get(`/certificates/${cert.id}/pdf`, {
        responseType: 'blob',
        cache: false,
        params: { t: Date.now() },
      });
      triggerBlobDownload(res.data, `${cert.certificate_number}.pdf`);
      toast.success(`Downloaded ${cert.certificate_number}.pdf`);
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Unable to download PDF.'));
    }
  };

  const downloadZip = async ({ certificateIds = null, batchId = null } = {}) => {
    setDownloadingZip(true);
    try {
      const payload = certificateIds?.length
        ? { certificate_ids: certificateIds }
        : { bulk_batch_id: batchId };
      const res = await api.post('/super-admin/certificates/download-zip', payload, {
        responseType: 'blob',
      });
      triggerBlobDownload(res.data, `PCS-Certificates-${todayIso()}.zip`);
      toast.success('Certificates ZIP downloaded.');
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Unable to download ZIP archive.'));
    } finally {
      setDownloadingZip(false);
    }
  };

  const openSendModal = (cert) => {
    setSendCert(cert);
    setSendEmail(cert.recipient_email || '');
  };

  const confirmSendOne = async () => {
    if (!sendCert) return;
    setSendingOne(true);
    try {
      const { data } = await api.post(`/super-admin/certificates/${sendCert.id}/send`, {
        ...(sendEmail.trim() ? { recipient_email: sendEmail.trim() } : {}),
      });
      if (data.email_status === 'sent') {
        toast.success(data.message);
      } else if (data.email_status === 'failed') {
        toast.error(data.message);
      } else {
        toast.success(data.message);
      }
      if (data.certificate) {
        setBulkResultCerts((prev) =>
          prev.map((c) => (c.id === data.certificate.id ? data.certificate : c))
        );
        if (viewCert?.id === data.certificate.id) {
          setViewCert(data.certificate);
        }
      }
      setSendCert(null);
      await loadCertificates({ silent: true });
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to send certificate.'));
    } finally {
      setSendingOne(false);
    }
  };

  const openBulkSendConfirm = (ids) => {
    setBulkSendTargetIds(ids);
    setBulkSendConfirmOpen(true);
  };

  const confirmSendBulk = async () => {
    if (!bulkSendTargetIds.length) return;
    setSendingBulk(true);
    try {
      const { data } = await api.post('/super-admin/certificates/send-bulk', {
        certificate_ids: bulkSendTargetIds,
      });
      toast.success(data.message || 'Certificates sent successfully.');
      setBulkSendConfirmOpen(false);
      setSelectedIds([]);
      setBulkResultCerts((prev) =>
        prev.map((c) =>
          bulkSendTargetIds.includes(c.id) ? { ...c, released_to_student: true } : c
        )
      );
      await loadCertificates({ silent: true });
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Bulk send failed.'));
    } finally {
      setSendingBulk(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteCert) return;
    setDeleting(true);
    try {
      const { data } = await api.delete(`/super-admin/certificates/${deleteCert.id}`);
      toast.success(data.message || 'Certificate deleted.');
      setSelectedIds((prev) => prev.filter((id) => id !== deleteCert.id));
      setBulkResultCerts((prev) => prev.filter((c) => c.id !== deleteCert.id));
      setDeleteCert(null);
      await loadCertificates({ silent: true });
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to delete certificate.'));
    } finally {
      setDeleting(false);
    }
  };

  const handleGenerateSingle = async (e) => {
    e.preventDefault();
    setSubmittingSingle(true);
    try {
      const { data } = await api.post('/super-admin/certificates', form);
      toast.success(data.message);
      setForm(INITIAL_FORM);
      await loadCertificates({ silent: true });
      if (data.certificate) {
        setStudioOpen(false);
        setViewCert(data.certificate);
      }
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Unable to generate certificate.'));
    } finally {
      setSubmittingSingle(false);
    }
  };

  const handleExcelFile = async (file) => {
    if (!file) return;
    setBulkResultCerts([]);
    setBulkBatchId(null);
    setUploadedFileName(file.name);

    try {
      const buffer = await file.arrayBuffer();
      const workbook = XLSX.read(buffer, { type: 'array', cellDates: true });
      const firstSheet = workbook.SheetNames[0];
      if (!firstSheet) {
        toast.error('The uploaded file has no worksheets.');
        return;
      }
      const rawRows = XLSX.utils.sheet_to_json(workbook.Sheets[firstSheet], { defval: '' });
      if (rawRows.length === 0) {
        toast.error('No data rows found in the uploaded Excel file.');
        return;
      }

      const mapped = rawRows.map((row, idx) => {
        const lookup = {};
        Object.keys(row).forEach((k) => {
          lookup[normalizeHeaderKey(k)] = row[k];
        });

        const getField = (...keys) => {
          for (const k of keys) {
            if (lookup[k] !== undefined && lookup[k] !== '') return lookup[k];
          }
          return '';
        };

        const recipientName = String(
          getField('studentname', 'recipientname', 'personname', 'name', 'fullname', 'candidatename')
        ).trim();
        const recipientEmail = String(
          getField('email', 'studentemail', 'recipientemail', 'emailaddress', 'mail')
        ).trim();
        const rawPurpose = getField('purposeofjoining', 'purpose', 'type', 'programtype', 'category');
        const purpose = normalizePurpose(rawPurpose);
        const courseName = String(
          getField('coursename', 'course', 'internshipname', 'programname', 'program', 'topic', 'domain')
        ).trim();
        const startDate = parseExcelDate(getField('fromdate', 'startdate', 'from', 'joineddate', 'start'));
        const endDate = parseExcelDate(getField('todate', 'enddate', 'to', 'completiondate', 'completeddate', 'end'));
        const issuedAt = parseExcelDate(getField('issuedate', 'issuedat', 'dateofissue')) || todayIso();

        const errors = [];
        if (!recipientName) errors.push('Missing Student Name');
        if (!purpose) errors.push('Purpose must be Internship, Course, or Project');
        if (!courseName) errors.push('Missing Course Name');
        if (!startDate) errors.push('Invalid/Missing From Date');
        if (!endDate) errors.push('Invalid/Missing To Date');
        if (startDate && endDate && endDate < startDate) errors.push('To Date before From Date');
        if (recipientEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipientEmail)) {
          errors.push('Invalid Email');
        }

        return {
          rowNumber: idx + 2,
          recipient_name: recipientName,
          recipient_email: recipientEmail,
          purpose_of_joining: purpose || 'Course',
          course_name: courseName,
          start_date: startDate,
          end_date: endDate,
          issued_at: issuedAt,
          errors,
          valid: errors.length === 0,
        };
      });

      setParsedRows(mapped);
      setBulkPreviewIndex(0);
      const validCount = mapped.filter((r) => r.valid).length;
      toast.success(`Parsed ${mapped.length} row(s) — ${validCount} ready to generate.`);
    } catch {
      toast.error('Failed to read Excel file. Please use the sample .xlsx template.');
    }
  };

  const handleGenerateBulk = async () => {
    const validRows = parsedRows.filter((r) => r.valid);
    if (validRows.length === 0) {
      toast.error('No valid rows to generate. Please fix the Excel errors.');
      return;
    }

    setSubmittingBulk(true);
    try {
      const payload = validRows.map((r) => ({
        recipient_name: r.recipient_name,
        recipient_email: r.recipient_email || null,
        purpose_of_joining: r.purpose_of_joining,
        course_name: r.course_name,
        start_date: r.start_date,
        end_date: r.end_date,
        issued_at: r.issued_at || todayIso(),
      }));
      const { data } = await api.post('/super-admin/certificates/bulk', { certificates: payload });
      toast.success(data.message);
      setBulkResultCerts(data.certificates || []);
      setBulkBatchId(data.bulk_batch_id || null);
      setParsedRows([]);
      setUploadedFileName('');
      if (fileInputRef.current) fileInputRef.current.value = '';
      await loadCertificates({ silent: true });
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Bulk certificate generation failed.'));
    } finally {
      setSubmittingBulk(false);
    }
  };

  const livePreviewCert = useMemo(() => {
    if (studioTab === 'bulk') {
      if (bulkResultCerts.length > 0) {
        return bulkResultCerts[bulkPreviewIndex] || bulkResultCerts[0];
      }
      if (parsedRows.length > 0) {
        const row = parsedRows[bulkPreviewIndex] || parsedRows[0];
        return {
          certificate_number: `PCS${String(stats.total + bulkPreviewIndex + 1).padStart(3, '0')}`,
          recipient_name: row.recipient_name || 'Student Name',
          purpose_of_joining: row.purpose_of_joining || 'Course',
          course_name: row.course_name || 'Course Name',
          start_date: row.start_date,
          end_date: row.end_date,
          issued_at: row.issued_at || todayIso(),
          status: 'valid',
        };
      }
    }
    return {
      certificate_number: `PCS${String(stats.total + 1).padStart(3, '0')}`,
      recipient_name: form.recipient_name || 'Student Name',
      purpose_of_joining: form.purpose_of_joining || 'Course',
      course_name: form.course_name || 'Course / Program Name',
      start_date: form.start_date,
      end_date: form.end_date,
      issued_at: form.issued_at || todayIso(),
      status: 'valid',
    };
  }, [studioTab, bulkResultCerts, parsedRows, bulkPreviewIndex, form, stats.total]);

  const validBulkCount = parsedRows.filter((r) => r.valid).length;
  const invalidBulkCount = parsedRows.length - validBulkCount;

  if (loading && certificates.length === 0) return <PageLoader />;
  if (error && certificates.length === 0) return <ErrorState message={error} onRetry={loadCertificates} />;

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[
          { label: 'Dashboard', to: '/super-admin/dashboard' },
          { label: 'Certificates' },
        ]}
        title="Certificates Studio"
        subtitle="Review auto-generated student completion certificates, generate single or bulk Excel certificates, download PDFs, and share directly to student email & dashboard."
        actions={
          <div className="flex flex-wrap items-center gap-2.5">
            <Button variant="outline" size="sm" onClick={downloadSampleExcel}>
              <FileSpreadsheet className="h-4 w-4" />
              Sample XL
            </Button>
            <Button
              size="sm"
              onClick={() => {
                setStudioTab('single');
                setBulkResultCerts([]);
                setStudioOpen(true);
              }}
            >
              <Plus className="h-4 w-4" />
              Generate Certificate
            </Button>
          </div>
        }
      />

      {/* Summary KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
        <StatCard title="Total Certificates" value={stats.total} icon={Award} />
        <StatCard title="Pending Send" value={stats.pending_send} icon={Clock} />
        <StatCard title="Sent to Students" value={stats.sent} icon={CheckCircle2} />
        <StatCard title="Auto-Generated" value={stats.auto_generated} icon={Sparkles} />
        <StatCard title="Manual / Bulk XL" value={stats.manual_and_bulk} icon={FileSpreadsheet} />
      </div>

      {/* Filters */}
      <FilterBar
        search={search}
        onSearchChange={setSearch}
        searchPlaceholder="Search PCS code (e.g. PCS001), name, email, or course..."
        selects={[
          {
            key: 'purpose',
            value: purposeFilter,
            onChange: setPurposeFilter,
            allLabel: 'All Purposes',
            options: PURPOSES.map((p) => ({ value: p, label: p })),
          },
          {
            key: 'delivery',
            value: deliveryFilter,
            onChange: setDeliveryFilter,
            allLabel: 'All Delivery Status',
            options: [
              { value: 'pending', label: 'Pending Send' },
              { value: 'sent', label: 'Sent to Student' },
            ],
          },
          {
            key: 'source',
            value: sourceFilter,
            onChange: setSourceFilter,
            allLabel: 'All Sources',
            options: [
              { value: 'auto', label: 'Auto (Completion)' },
              { value: 'manual', label: 'Manual Entry' },
              { value: 'bulk_upload', label: 'Bulk Excel' },
            ],
          },
        ]}
        resultCount={certificates.length}
        totalCount={stats.total}
        onClear={() => {
          setSearch('');
          setPurposeFilter('');
          setDeliveryFilter('');
          setSourceFilter('');
        }}
      />

      {/* Multi-select Bulk Action Bar */}
      {selectedIds.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#C7D2FE] bg-[#EEF2FF] px-4 py-3">
          <p className="text-xs font-bold text-[#11156B]">
            {selectedIds.length} certificate{selectedIds.length > 1 ? 's' : ''} selected
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              loading={downloadingZip}
              onClick={() => downloadZip({ certificateIds: selectedIds })}
            >
              <FolderArchive className="h-3.5 w-3.5" />
              Download ZIP ({selectedIds.length})
            </Button>
            <Button size="sm" onClick={() => openBulkSendConfirm(selectedIds)}>
              <Send className="h-3.5 w-3.5" />
              Send Selected ({selectedIds.length})
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setSelectedIds([])}>
              Clear
            </Button>
          </div>
        </div>
      )}

      {/* Main Certificates Table */}
      <Card className="overflow-hidden">
        {certificates.length === 0 ? (
          <div className="p-8">
            <EmptyState
              icon={Award}
              title="No certificates found"
              description="Certificates auto-generate here when students complete their course/internship, or click Generate Certificate to create single or bulk Excel certificates."
              action={
                <Button
                  size="sm"
                  onClick={() => {
                    setStudioTab('single');
                    setStudioOpen(true);
                  }}
                >
                  <Plus className="h-4 w-4" />
                  Generate Certificate
                </Button>
              }
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-[#EDF1FE] text-left text-xs">
              <thead className="bg-[#F6F8FC] text-[11px] font-bold uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="w-10 px-4 py-3.5">
                    <input
                      type="checkbox"
                      checked={allVisibleSelected}
                      onChange={toggleSelectAll}
                      className="h-4 w-4 rounded border-[#C7D2FE] text-[#2638A8] cursor-pointer"
                      aria-label="Select all certificates"
                    />
                  </th>
                  <th className="px-4 py-3.5">Code</th>
                  <th className="px-4 py-3.5">Student</th>
                  <th className="px-4 py-3.5">Purpose</th>
                  <th className="px-4 py-3.5">Course / Program</th>
                  <th className="px-4 py-3.5">From – To</th>
                  <th className="px-4 py-3.5">Source</th>
                  <th className="px-4 py-3.5">Status</th>
                  <th className="px-4 py-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1F4FD] bg-white">
                {certificates.map((cert) => {
                  const sourceMeta = SOURCE_LABELS[cert.generation_source] || SOURCE_LABELS.auto;
                  const isSelected = selectedIds.includes(cert.id);
                  return (
                    <tr
                      key={cert.id}
                      className={`transition hover:bg-[#F8FAFF] ${isSelected ? 'bg-[#EEF2FF]/45' : ''}`}
                    >
                      <td className="px-4 py-3.5">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleSelectOne(cert.id)}
                          className="h-4 w-4 rounded border-[#C7D2FE] text-[#2638A8] cursor-pointer"
                          aria-label={`Select ${cert.certificate_number}`}
                        />
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <span className="inline-flex items-center rounded-lg border border-[#D8E1FB] bg-[#F5F7FF] px-2.5 py-1 font-mono text-[11px] font-extrabold text-[#11156B]">
                          {cert.certificate_number}
                        </span>
                      </td>
                      <td className="px-4 py-3.5">
                        <p className="font-bold text-[#171A35]">{cert.recipient_name}</p>
                        <p className="text-[11px] text-slate-500">
                          {cert.recipient_email || <span className="italic text-amber-600">No email added</span>}
                        </p>
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <Badge tone={PURPOSE_TONES[cert.purpose_of_joining] || 'blue'}>
                          {cert.purpose_of_joining}
                        </Badge>
                      </td>
                      <td className="px-4 py-3.5">
                        <p className="font-semibold text-[#11156B] max-w-[220px] truncate" title={cert.course_name}>
                          {cert.course_name}
                        </p>
                        {cert.batch_name && (
                          <p className="text-[10.5px] text-slate-400">Batch: {cert.batch_name}</p>
                        )}
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap text-slate-600">
                        <div>{formatDate(cert.start_date)}</div>
                        <div className="text-[10.5px] text-slate-400">to {formatDate(cert.end_date)}</div>
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <Badge tone={sourceMeta.tone}>{sourceMeta.label}</Badge>
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        {cert.status === 'revoked' ? (
                          <Badge tone="danger">Revoked</Badge>
                        ) : cert.released_to_student ? (
                          <div className="space-y-0.5">
                            <Badge tone="success">Sent</Badge>
                            {cert.sent_to_student_at && (
                              <p className="text-[10px] text-slate-400">
                                {formatDate(cert.sent_to_student_at)}
                              </p>
                            )}
                          </div>
                        ) : (
                          <Badge tone="warning">Pending Send</Badge>
                        )}
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setViewCert(cert)}
                            title="View certificate"
                          >
                            <Eye className="h-3.5 w-3.5" />
                            View
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => downloadPdf(cert)}
                            title="Download PDF"
                          >
                            <Download className="h-3.5 w-3.5" />
                          </Button>
                          {cert.status === 'valid' && (
                            <Button
                              size="sm"
                              variant={cert.released_to_student ? 'secondary' : 'primary'}
                              onClick={() => openSendModal(cert)}
                              title={cert.released_to_student ? 'Resend to student' : 'Send to student email & dashboard'}
                            >
                              <Send className="h-3.5 w-3.5" />
                              {cert.released_to_student ? 'Resend' : 'Send'}
                            </Button>
                          )}
                          <button
                            type="button"
                            onClick={() => setDeleteCert(cert)}
                            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 cursor-pointer"
                            title="Delete certificate"
                            aria-label={`Delete ${cert.certificate_number}`}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Generate Certificate Studio Modal (Single + Bulk Excel + Live Preview) */}
      <Modal
        open={studioOpen}
        onClose={() => setStudioOpen(false)}
        title="Generate PCS Certificate"
        subtitle="Create a single certificate manually or bulk upload an Excel sheet — every certificate gets a unique sequential PCS code."
        maxWidth="max-w-7xl"
      >
        <div className="space-y-5">
          {/* Mode Tabs */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EDF1FE] pb-3">
            <div className="inline-flex rounded-xl bg-[#F5F7FF] p-1 border border-[#E2E7FB]">
              <button
                type="button"
                onClick={() => {
                  setStudioTab('single');
                  setBulkResultCerts([]);
                }}
                className={`rounded-lg px-4 py-1.5 text-xs font-bold transition cursor-pointer ${
                  studioTab === 'single'
                    ? 'bg-[#2638A8] text-white shadow-sm'
                    : 'text-slate-600 hover:text-[#11156B]'
                }`}
              >
                Single Certificate
              </button>
              <button
                type="button"
                onClick={() => setStudioTab('bulk')}
                className={`rounded-lg px-4 py-1.5 text-xs font-bold transition cursor-pointer ${
                  studioTab === 'bulk'
                    ? 'bg-[#2638A8] text-white shadow-sm'
                    : 'text-slate-600 hover:text-[#11156B]'
                }`}
              >
                Bulk Excel Upload
              </button>
            </div>
            <Button size="sm" variant="outline" onClick={downloadSampleExcel}>
              <FileSpreadsheet className="h-3.5 w-3.5" />
              Download Sample Excel (.xlsx)
            </Button>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
            {/* Left Panel: Form or Bulk Upload */}
            <div className="xl:col-span-5 space-y-4">
              {studioTab === 'single' ? (
                <form onSubmit={handleGenerateSingle} className="space-y-3.5 rounded-2xl border border-[#E2E7FB] bg-[#F8FAFF] p-4">
                  <div>
                    <label className="mb-1 block text-xs font-bold text-[#11156B]">
                      Student / Recipient Name <span className="text-rose-500">*</span>
                    </label>
                    <Input
                      required
                      placeholder="e.g. Arun Kumar"
                      value={form.recipient_name}
                      onChange={(e) => setForm((p) => ({ ...p, recipient_name: e.target.value }))}
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-bold text-[#11156B]">
                      Email Address <span className="text-slate-400 font-normal">(for sending & dashboard link)</span>
                    </label>
                    <Input
                      type="email"
                      placeholder="e.g. arun.kumar@example.com"
                      value={form.recipient_email}
                      onChange={(e) => setForm((p) => ({ ...p, recipient_email: e.target.value }))}
                    />
                  </div>

                  <div>
                    <label className="mb-1.5 block text-xs font-bold text-[#11156B]">
                      Purpose of Joining <span className="text-rose-500">*</span>
                    </label>
                    <div className="grid grid-cols-3 gap-2">
                      {PURPOSES.map((p) => {
                        const active = form.purpose_of_joining === p;
                        return (
                          <button
                            key={p}
                            type="button"
                            onClick={() => setForm((prev) => ({ ...prev, purpose_of_joining: p }))}
                            className={`rounded-xl border py-2 text-xs font-bold transition cursor-pointer ${
                              active
                                ? 'border-[#0F1753] bg-[#0F1753] text-white shadow-sm'
                                : 'border-[#D8E1FB] bg-white text-slate-600 hover:border-[#4F6BED]'
                            }`}
                          >
                            {p}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-bold text-[#11156B]">
                      {form.purpose_of_joining} / Course Name <span className="text-rose-500">*</span>
                    </label>
                    <Input
                      required
                      list="pcs-course-suggestions"
                      placeholder="e.g. Full Stack Web Development"
                      value={form.course_name}
                      onChange={(e) => setForm((p) => ({ ...p, course_name: e.target.value }))}
                    />
                    <datalist id="pcs-course-suggestions">
                      {courseSuggestions.map((t) => (
                        <option key={t} value={t} />
                      ))}
                    </datalist>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="mb-1 block text-xs font-bold text-[#11156B]">
                        From Date <span className="text-rose-500">*</span>
                      </label>
                      <Input
                        type="date"
                        required
                        value={form.start_date}
                        onChange={(e) => setForm((p) => ({ ...p, start_date: e.target.value }))}
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-bold text-[#11156B]">
                        To Date <span className="text-rose-500">*</span>
                      </label>
                      <Input
                        type="date"
                        required
                        value={form.end_date}
                        onChange={(e) => setForm((p) => ({ ...p, end_date: e.target.value }))}
                      />
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-bold text-[#11156B]">Date Of Issue</label>
                    <Input
                      type="date"
                      value={form.issued_at}
                      onChange={(e) => setForm((p) => ({ ...p, issued_at: e.target.value }))}
                    />
                  </div>

                  <Button type="submit" loading={submittingSingle} className="w-full">
                    <Award className="h-4 w-4" />
                    Generate Certificate
                  </Button>
                </form>
              ) : bulkResultCerts.length > 0 ? (
                <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-4 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-bold text-emerald-900">
                        {bulkResultCerts.length} Certificates Generated!
                      </p>
                      <p className="text-[11px] text-emerald-700">
                        Batch ID: <span className="font-mono font-bold">{bulkBatchId}</span> · All saved in the Certificates table.
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      loading={downloadingZip}
                      onClick={() => downloadZip({ batchId: bulkBatchId })}
                    >
                      <FolderArchive className="h-3.5 w-3.5" />
                      Download All ({bulkResultCerts.length} ZIP)
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => openBulkSendConfirm(bulkResultCerts.map((c) => c.id))}
                    >
                      <Send className="h-3.5 w-3.5" />
                      Send All ({bulkResultCerts.length})
                    </Button>
                  </div>

                  <div className="max-h-72 overflow-y-auto space-y-2 pr-1">
                    {bulkResultCerts.map((cert, idx) => (
                      <div
                        key={cert.id}
                        onClick={() => setBulkPreviewIndex(idx)}
                        className={`flex items-center justify-between gap-2 rounded-xl border p-2.5 text-xs cursor-pointer transition ${
                          bulkPreviewIndex === idx
                            ? 'border-[#2638A8] bg-white shadow-sm'
                            : 'border-[#DCE4FA] bg-white/80 hover:bg-white'
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="font-bold text-[#11156B] truncate">
                            <span className="font-mono text-[#2638A8] mr-1.5">{cert.certificate_number}</span>
                            {cert.recipient_name}
                          </p>
                          <p className="truncate text-[10.5px] text-slate-500">
                            {cert.purpose_of_joining} · {cert.course_name}
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              downloadPdf(cert);
                            }}
                            className="rounded-lg border border-[#DCE4FA] bg-white p-1.5 text-[#2638A8] hover:bg-[#EEF2FF] cursor-pointer"
                            title="Download PDF"
                          >
                            <Download className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              openSendModal(cert);
                            }}
                            className="rounded-lg bg-[#2638A8] p-1.5 text-white hover:bg-[#11156B] cursor-pointer"
                            title="Send to student"
                          >
                            <Send className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="space-y-4 rounded-2xl border border-[#E2E7FB] bg-[#F8FAFF] p-4">
                  <div
                    onClick={() => fileInputRef.current?.click()}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault();
                      handleExcelFile(e.dataTransfer.files?.[0]);
                    }}
                    className="flex flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-[#C7D2FE] bg-white px-4 py-8 text-center transition hover:border-[#2638A8] cursor-pointer"
                  >
                    <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#EEF2FF] text-[#2638A8]">
                      <Upload className="h-6 w-6" />
                    </div>
                    <p className="text-xs font-bold text-[#11156B]">
                      {uploadedFileName || 'Click or drag & drop your Excel file (.xlsx, .xls, .csv)'}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Columns: Student Name, Email (optional), Purpose of Joining, Course Name, From Date, To Date
                    </p>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".xlsx,.xls,.csv"
                      className="hidden"
                      onChange={(e) => handleExcelFile(e.target.files?.[0])}
                    />
                  </div>

                  {parsedRows.length > 0 && (
                    <div className="space-y-3">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-bold text-[#11156B]">
                          Parsed {parsedRows.length} rows ({validBulkCount} valid
                          {invalidBulkCount > 0 ? `, ${invalidBulkCount} error` : ''})
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setParsedRows([]);
                            setUploadedFileName('');
                          }}
                          className="text-[11px] font-semibold text-rose-600 hover:underline cursor-pointer"
                        >
                          Clear
                        </button>
                      </div>

                      <div className="max-h-60 overflow-y-auto space-y-1.5 pr-1">
                        {parsedRows.map((row, idx) => (
                          <button
                            key={idx}
                            type="button"
                            onClick={() => setBulkPreviewIndex(idx)}
                            className={`w-full rounded-xl border p-2.5 text-left text-[11px] transition cursor-pointer ${
                              bulkPreviewIndex === idx
                                ? 'border-[#2638A8] bg-white shadow-sm'
                                : row.valid
                                ? 'border-[#E2E7FB] bg-white/80 hover:bg-white'
                                : 'border-rose-200 bg-rose-50'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-bold text-[#11156B] truncate">
                                Row {row.rowNumber}: {row.recipient_name || '(No Name)'}
                              </span>
                              {row.valid ? (
                                <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                              ) : (
                                <AlertCircle className="h-3.5 w-3.5 shrink-0 text-rose-600" />
                              )}
                            </div>
                            <p className="truncate text-slate-500">
                              {row.purpose_of_joining} · {row.course_name || '—'} · {row.start_date || '—'} to {row.end_date || '—'}
                            </p>
                            {!row.valid && (
                              <p className="mt-1 font-semibold text-rose-600">
                                {row.errors.join(' · ')}
                              </p>
                            )}
                          </button>
                        ))}
                      </div>

                      <Button
                        className="w-full"
                        loading={submittingBulk}
                        disabled={validBulkCount === 0}
                        onClick={handleGenerateBulk}
                      >
                        <Sparkles className="h-4 w-4" />
                        Generate {validBulkCount} Certificate{validBulkCount !== 1 ? 's' : ''}
                      </Button>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Right Panel: Live Certificate Design Preview */}
            <div className="xl:col-span-7 space-y-2.5">
              <div className="flex items-center justify-between">
                <p className="text-xs font-bold text-[#11156B]">
                  Live Certificate Preview
                  {studioTab === 'bulk' && parsedRows.length > 0 && (
                    <span className="ml-2 font-normal text-slate-500">
                      (Row {bulkPreviewIndex + 1} of {parsedRows.length} — click any row to preview)
                    </span>
                  )}
                </p>
                <Badge tone="navy" className="font-mono">
                  {livePreviewCert.certificate_number}
                </Badge>
              </div>
              <PcsCompletionCertificate certificate={livePreviewCert} />
              <p className="text-[11px] text-slate-500 text-center">
                Sequential PCS codes (PCS001, PCS002, …) are assigned permanently when generated.
              </p>
            </div>
          </div>
        </div>
      </Modal>

      {/* View Certificate Modal */}
      <Modal
        open={Boolean(viewCert)}
        onClose={() => setViewCert(null)}
        title={viewCert ? `Certificate ${viewCert.certificate_number}` : 'Certificate Preview'}
        subtitle={
          viewCert
            ? `${viewCert.recipient_name} · ${viewCert.purpose_of_joining} · ${viewCert.course_name}`
            : ''
        }
        maxWidth="max-w-5xl"
      >
        {viewCert && (
          <div className="space-y-4">
            <div className="mx-auto w-full max-w-[min(100%,calc((90vh-215px)*1.415))]">
              <PcsCompletionCertificate certificate={viewCert} />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E2E7FB] bg-[#F8FAFF] px-4 py-3 text-xs">
              <div className="space-y-0.5">
                <p className="font-bold text-[#11156B]">
                  {viewCert.display_certificate_no || viewCert.certificate_number}
                </p>
                <p className="text-slate-500">
                  Recipient Email: {viewCert.recipient_email || 'Not provided'} · Status:{' '}
                  <strong>{viewCert.released_to_student ? 'Sent to Student' : 'Pending Send'}</strong>
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button size="sm" onClick={() => downloadPdf(viewCert)}>
                  <Download className="h-3.5 w-3.5" />
                  Download PDF
                </Button>
                {viewCert.status === 'valid' && (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => openSendModal(viewCert)}
                  >
                    <Send className="h-3.5 w-3.5" />
                    {viewCert.released_to_student ? 'Resend' : 'Send to Student'}
                  </Button>
                )}
                <Link to={`/verify/${viewCert.certificate_number}`} target="_blank">
                  <Button size="sm" variant="outline">
                    <ExternalLink className="h-3.5 w-3.5" />
                    Verify
                  </Button>
                </Link>
                <Button size="sm" variant="ghost" onClick={() => window.print()}>
                  <Printer className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* Send / Share Confirmation Modal */}
      <Modal
        open={Boolean(sendCert)}
        onClose={() => setSendCert(null)}
        title="Confirm & Send Certificate"
        subtitle="Sending makes this certificate visible on the student's dashboard and emails the signed PDF attachment."
        maxWidth="max-w-lg"
      >
        {sendCert && (
          <div className="space-y-4 text-xs">
            <div className="rounded-xl border border-[#E2E7FB] bg-[#F8FAFF] p-4 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="font-mono text-sm font-extrabold text-[#11156B]">
                  {sendCert.certificate_number}
                </span>
                <Badge tone={PURPOSE_TONES[sendCert.purpose_of_joining] || 'blue'}>
                  {sendCert.purpose_of_joining}
                </Badge>
              </div>
              <p className="text-sm font-bold text-[#171A35]">{sendCert.recipient_name}</p>
              <p className="text-slate-600">{sendCert.course_name}</p>
              <p className="text-slate-500">
                {formatDate(sendCert.start_date)} to {formatDate(sendCert.end_date)}
              </p>
            </div>

            <div>
              <label className="mb-1 block text-xs font-bold text-[#11156B]">
                Recipient Email Address
              </label>
              <Input
                type="email"
                placeholder="student@example.com"
                value={sendEmail}
                onChange={(e) => setSendEmail(e.target.value)}
              />
              <p className="mt-1 text-[11px] text-slate-500">
                Leave empty only if you want to release to the matched student dashboard without emailing.
              </p>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" size="sm" onClick={() => setSendCert(null)}>
                Cancel
              </Button>
              <Button size="sm" loading={sendingOne} onClick={confirmSendOne}>
                <Send className="h-3.5 w-3.5" />
                Confirm & Send
              </Button>
            </div>
          </div>
        )}
      </Modal>

      {/* Bulk Send Confirmation */}
      <ConfirmDialog
        open={bulkSendConfirmOpen}
        onClose={() => setBulkSendConfirmOpen(false)}
        onConfirm={confirmSendBulk}
        loading={sendingBulk}
        variant="primary"
        title={`Send ${bulkSendTargetIds.length} Certificates?`}
        message="Each selected certificate will be released to the student's dashboard (if matched by email) and emailed with its signed PDF attached."
        confirmLabel="Confirm & Send All"
      />

      {/* Delete Confirmation */}
      <ConfirmDialog
        open={Boolean(deleteCert)}
        onClose={() => setDeleteCert(null)}
        onConfirm={confirmDelete}
        loading={deleting}
        variant="danger"
        title={`Delete ${deleteCert?.certificate_number || 'Certificate'}?`}
        message="This permanently removes the certificate record and its generated PDF file. This action cannot be undone."
        confirmLabel="Delete Certificate"
      />
    </div>
  );
}
