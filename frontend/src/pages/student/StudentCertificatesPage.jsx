import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Award, Download, ExternalLink, Printer } from 'lucide-react';
import toast from 'react-hot-toast';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { EmptyState } from '../../components/ui/EmptyState';
import { ErrorState } from '../../components/ui/ErrorState';
import { FilterBar } from '../../components/ui/FilterBar';
import { PageHeader } from '../../components/ui/PageHeader';
import { PcsLogo } from '../../components/ui/PcsLogo';
import { PageLoader } from '../../components/ui/Skeleton';
import api from '../../services/api';
import { extractUniqueOptions, matchesSearch } from '../../utils/filters';
import { formatDate, getApiErrorMessage } from '../../utils/formatters';

function VerificationQrBadge({ certificateNumber }) {
  // Deterministic verification matrix SVG representing the unique Certificate verification code
  const size = 9;
  const cells = [];
  let seed = 0;
  for (let i = 0; i < certificateNumber.length; i++) {
    seed = (seed * 31 + certificateNumber.charCodeAt(i)) % 9973;
  }
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      const isCorner = (r < 3 && c < 3) || (r < 3 && c >= size - 3) || (r >= size - 3 && c < 3);
      const val = (seed + r * 17 + c * 29) % 3 === 0;
      if (isCorner || val) {
        cells.push(<rect key={`${r}-${c}`} x={c * 6 + 3} y={r * 6 + 3} width="5" height="5" fill="#11156B" rx="1" />);
      }
    }
  }
  return (
    <svg width="60" height="60" viewBox="0 0 60 60" className="rounded-lg border border-[#d8dff8] bg-white p-0.5" aria-label={`Verification QR for ${certificateNumber}`}>
      {cells}
    </svg>
  );
}

export function StudentCertificatesPage() {
  const [certificates, setCertificates] = useState([]);
  const [search, setSearch] = useState('');
  const [courseFilter, setCourseFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const loadCertificates = useCallback(() => {
    setLoading(true);
    setError(null);
    api
      .get('/certificates')
      .then((res) => setCertificates(res.data.certificates || []))
      .catch((err) => {
        const msg = getApiErrorMessage(err);
        setError(msg);
        toast.error(msg);
      })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    loadCertificates();
  }, [loadCertificates]);

  const downloadPdf = async (cert) => {
    try {
      const res = await api.get(`/certificates/${cert.id}/pdf`, { responseType: 'blob' });
      const url = URL.createObjectURL(res.data);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${cert.certificate_number}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Unable to download PDF.'));
    }
  };

  const courseOptions = useMemo(
    () => extractUniqueOptions(certificates, (c) => c.course?.id ?? c.course_id, (c) => c.course?.title),
    [certificates]
  );

  const filteredCertificates = useMemo(() => {
    return certificates.filter((cert) => {
      if (courseFilter && String(cert.course?.id ?? cert.course_id ?? '') !== String(courseFilter)) return false;
      const certStatus = cert.status === 'revoked' ? 'revoked' : 'valid';
      if (statusFilter && certStatus !== statusFilter) return false;
      return matchesSearch(
        [cert.certificate_number, cert.course?.title, cert.company?.company_name, cert.user?.name],
        search
      );
    });
  }, [certificates, courseFilter, statusFilter, search]);

  if (loading) return <PageLoader />;
  if (error) return <ErrorState message={error} onRetry={loadCertificates} />;

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: 'Student Dashboard', to: '/student/dashboard' }, { label: 'Certificates' }]}
        title="Verified Certificates"
        subtitle="Credentials automatically issued when course completion criteria are satisfied."
      />

      {certificates.length > 0 && (
        <FilterBar
          search={search}
          onSearchChange={setSearch}
          searchPlaceholder="Search certificate ID, course, or organization..."
          selects={[
            {
              key: 'course',
              value: courseFilter,
              onChange: setCourseFilter,
              allLabel: 'All Courses',
              options: courseOptions,
            },
            {
              key: 'status',
              value: statusFilter,
              onChange: setStatusFilter,
              allLabel: 'All Statuses',
              options: [
                { value: 'valid', label: 'Verified' },
                { value: 'revoked', label: 'Revoked' },
              ],
            },
          ]}
          resultCount={filteredCertificates.length}
          totalCount={certificates.length}
          onClear={() => {
            setSearch('');
            setCourseFilter('');
            setStatusFilter('');
          }}
        />
      )}

      {filteredCertificates.length === 0 ? (
        <EmptyState
          icon={Award}
          title={certificates.length === 0 ? 'No certificates earned yet' : 'No matching certificates'}
          description={
            certificates.length === 0
              ? 'Complete all required lessons and tasks in an enrolled course to earn your official PCS LearnSphere certificate.'
              : 'Try adjusting your search or filter criteria.'
          }
          action={
            certificates.length === 0 && (
              <Link to="/student/courses">
                <Button size="sm">Go to My Courses</Button>
              </Link>
            )
          }
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {filteredCertificates.map((cert) => (
            <Card key={cert.id} className="p-6 border-2 border-[#2638A8]/20 bg-gradient-to-br from-white via-[#F8FAFF] to-[#EEF2FF]">
              <div className="flex items-center justify-between">
                <PcsLogo className="h-8 w-auto" />
                <Badge tone={cert.status === 'revoked' ? 'danger' : 'success'}>
                  {cert.status === 'revoked' ? 'Revoked' : 'Verified'}
                </Badge>
              </div>
              <div className="my-5 flex items-start justify-between gap-4">
                <div className="space-y-1.5">
                  <p className="text-[11px] font-bold uppercase tracking-widest text-[#4F6BED]">Certificate of Completion</p>
                  <h2 className="font-display text-xl font-extrabold text-[#11156B]">{cert.user?.name}</h2>
                  <p className="text-xs text-slate-500">has successfully completed</p>
                  <p className="text-base font-bold text-[#2638A8]">{cert.course?.title}</p>
                  <p className="text-xs text-slate-600">
                    Duration: {cert.duration_label || cert.course?.duration || '—'} · Start: {formatDate(cert.start_date)} · End: {formatDate(cert.end_date || cert.completion_date)}
                  </p>
                  <p className="text-[11px] font-semibold text-[#11156B]">Authorized Signature: Director, Pavitha Consultancy Services (PCS)</p>
                </div>
                <VerificationQrBadge certificateNumber={cert.certificate_number} />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#d8dff8] pt-4 text-xs">
                <div>
                  <p className="font-mono font-bold text-[#11156B]">{cert.certificate_number}</p>
                  <p className="text-slate-500">Issued {formatDate(cert.completion_date || cert.issued_at)} · {cert.company?.company_name}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" onClick={() => downloadPdf(cert)}>
                    <Download className="h-3.5 w-3.5" />
                    PDF
                  </Button>
                  <Link to={`/verify/${cert.certificate_number}`}>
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
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
