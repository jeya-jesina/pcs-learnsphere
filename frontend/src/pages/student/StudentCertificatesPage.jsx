import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Award, Download, ExternalLink, Eye, Printer } from 'lucide-react';
import toast from 'react-hot-toast';
import { PcsCompletionCertificate } from '../../components/certificates/PcsCompletionCertificate';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { EmptyState } from '../../components/ui/EmptyState';
import { ErrorState } from '../../components/ui/ErrorState';
import { FilterBar } from '../../components/ui/FilterBar';
import { Modal } from '../../components/ui/Modal';
import { PageHeader } from '../../components/ui/PageHeader';
import { PageLoader } from '../../components/ui/Skeleton';
import api from '../../services/api';
import { matchesSearch } from '../../utils/filters';
import { formatDate, getApiErrorMessage, showApiErrorToast } from '../../utils/formatters';

export function StudentCertificatesPage() {
  const mountedRef = useRef(true);
  const [certificates, setCertificates] = useState([]);
  const [search, setSearch] = useState('');
  const [purposeFilter, setPurposeFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [viewCert, setViewCert] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadCertificates = useCallback(() => {
    setLoading(true);
    setError(null);
    api
      .get('/certificates')
      .then((res) => {
        if (mountedRef.current) setCertificates(res.data.certificates || []);
      })
      .catch((err) => {
        if (!mountedRef.current) return;
        const msg = showApiErrorToast(err);
        setError(msg);
      })
      .finally(() => {
        if (mountedRef.current) setLoading(false);
      });
  }, []);

  useEffect(() => {
    loadCertificates();
  }, [loadCertificates]);

  const downloadPdf = async (cert) => {
    try {
      const res = await api.get(`/certificates/${cert.id}/pdf`, {
        responseType: 'blob',
        cache: false,
        params: { t: Date.now() },
      });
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

  const filteredCertificates = useMemo(() => {
    return certificates.filter((cert) => {
      const purpose = cert.purpose_of_joining || 'Course';
      if (purposeFilter && purpose !== purposeFilter) return false;
      const certStatus = cert.status === 'revoked' ? 'revoked' : 'valid';
      if (statusFilter && certStatus !== statusFilter) return false;
      return matchesSearch(
        [
          cert.certificate_number,
          cert.display_certificate_no,
          cert.course_name || cert.course?.title,
          cert.recipient_name || cert.user?.name,
          purpose,
        ],
        search
      );
    });
  }, [certificates, purposeFilter, statusFilter, search]);

  if (loading) return <PageLoader />;
  if (error) return <ErrorState message={error} onRetry={loadCertificates} />;

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: 'Dashboard', to: '/student/dashboard' }, { label: 'Certificates' }]}
        title="My Certificates"
        subtitle="Official PCS Certificates of Completion released to your account after verification."
      />

      {certificates.length > 0 && (
        <FilterBar
          search={search}
          onSearchChange={setSearch}
          searchPlaceholder="Search certificate code (e.g. PCS001), course, or purpose..."
          selects={[
            {
              key: 'purpose',
              value: purposeFilter,
              onChange: setPurposeFilter,
              allLabel: 'All Purposes',
              options: [
                { value: 'Internship', label: 'Internship' },
                { value: 'Course', label: 'Course' },
                { value: 'Project', label: 'Project' },
              ],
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
            setPurposeFilter('');
            setStatusFilter('');
          }}
        />
      )}

      {filteredCertificates.length === 0 ? (
        <EmptyState
          icon={Award}
          title={certificates.length === 0 ? 'No certificates received yet' : 'No matching certificates'}
          description={
            certificates.length === 0
              ? 'Once you complete your course or internship and the administrator releases your certificate, it will appear here for download.'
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
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {filteredCertificates.map((cert) => (
            <Card key={cert.id} className="overflow-hidden border border-[#DCE4FA] p-4 space-y-4">
              <button
                type="button"
                onClick={() => setViewCert(cert)}
                className="block w-full text-left transition hover:scale-[1.01] cursor-pointer"
                title="Click to preview full certificate"
              >
                <PcsCompletionCertificate certificate={cert} compact />
              </button>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#EDF1FE] pt-3 text-xs">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-extrabold text-[#11156B]">
                      {cert.certificate_number}
                    </span>
                    <Badge tone={cert.purpose_of_joining === 'Internship' ? 'navy' : 'blue'}>
                      {cert.purpose_of_joining || 'Course'}
                    </Badge>
                    <Badge tone={cert.status === 'revoked' ? 'danger' : 'success'}>
                      {cert.status === 'revoked' ? 'Revoked' : 'Verified'}
                    </Badge>
                  </div>
                  <p className="mt-1 truncate text-slate-600 font-medium">
                    {cert.course_name || cert.course?.title}
                  </p>
                  <p className="text-[11px] text-slate-400">
                    {formatDate(cert.start_date)} – {formatDate(cert.end_date || cert.completion_date)} · Issued {formatDate(cert.issued_at)}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Button size="sm" variant="outline" onClick={() => setViewCert(cert)}>
                    <Eye className="h-3.5 w-3.5" />
                    View
                  </Button>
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
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      <Modal
        open={Boolean(viewCert)}
        onClose={() => setViewCert(null)}
        title={viewCert ? `Certificate ${viewCert.certificate_number}` : 'Certificate'}
        subtitle={
          viewCert
            ? `${viewCert.course_name || viewCert.course?.title || ''} · ${viewCert.purpose_of_joining || 'Course'}`
            : ''
        }
        maxWidth="max-w-5xl"
      >
        {viewCert && (
          <div className="space-y-4">
            <div className="mx-auto w-full max-w-[min(100%,calc((90vh-200px)*1.415))]">
              <PcsCompletionCertificate certificate={viewCert} />
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2">
              <Button size="sm" onClick={() => downloadPdf(viewCert)}>
                <Download className="h-3.5 w-3.5" />
                Download PDF
              </Button>
              <Link to={`/verify/${viewCert.certificate_number}`} target="_blank">
                <Button size="sm" variant="outline">
                  <ExternalLink className="h-3.5 w-3.5" />
                  Verify Online
                </Button>
              </Link>
              <Button size="sm" variant="ghost" onClick={() => window.print()}>
                <Printer className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
