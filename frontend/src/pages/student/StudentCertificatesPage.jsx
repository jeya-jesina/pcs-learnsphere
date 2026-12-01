import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Award, Printer } from 'lucide-react';
import toast from 'react-hot-toast';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { EmptyState } from '../../components/ui/EmptyState';
import { ErrorState } from '../../components/ui/ErrorState';
import { PageHeader } from '../../components/ui/PageHeader';
import { PcsLogo } from '../../components/ui/PcsLogo';
import { PageLoader } from '../../components/ui/Skeleton';
import api from '../../services/api';
import { formatDate, getApiErrorMessage } from '../../utils/formatters';

export function StudentCertificatesPage() {
  const [certificates, setCertificates] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const loadCertificates = () => {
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
  };

  useEffect(() => {
    let active = true;
    api
      .get('/certificates')
      .then((res) => {
        if (active) setCertificates(res.data.certificates || []);
      })
      .catch((err) => {
        if (!active) return;
        const msg = getApiErrorMessage(err);
        setError(msg);
        toast.error(msg);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  if (loading) return <PageLoader />;
  if (error) return <ErrorState message={error} onRetry={loadCertificates} />;

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: 'Student Dashboard', to: '/student/dashboard' }, { label: 'Certificates' }]}
        title="Verified Certificates"
        subtitle="Credentials automatically issued upon 100% course completion."
      />

      {certificates.length === 0 ? (
        <EmptyState
          icon={Award}
          title="No certificates earned yet"
          description="Complete all lessons in an enrolled course to earn your official PCS LearnSphere certificate."
          action={
            <Link to="/student/courses">
              <Button size="sm">Go to My Courses</Button>
            </Link>
          }
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {certificates.map((cert) => (
            <Card key={cert.id} className="p-6 border-2 border-[#2638A8]/20 bg-gradient-to-br from-white via-[#F8FAFF] to-[#EEF2FF]">
              <div className="flex items-center justify-between">
                <PcsLogo className="h-8 w-auto" />
                <Award className="h-8 w-8 text-[#2638A8]" />
              </div>
              <div className="my-5 space-y-1.5">
                <p className="text-[11px] font-bold uppercase tracking-widest text-[#4F6BED]">Certificate of Completion</p>
                <h2 className="font-display text-xl font-extrabold text-[#11156B]">{cert.user?.name}</h2>
                <p className="text-xs text-slate-500">has successfully completed</p>
                <p className="text-base font-bold text-[#2638A8]">{cert.course?.title}</p>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#d8dff8] pt-4 text-xs">
                <div>
                  <p className="font-mono font-bold text-[#11156B]">{cert.certificate_number}</p>
                  <p className="text-slate-500">Issued {formatDate(cert.issued_at)} · {cert.company?.company_name}</p>
                </div>
                <Button size="sm" variant="outline" onClick={() => window.print()}>
                  <Printer className="h-3.5 w-3.5" />
                  Print
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
