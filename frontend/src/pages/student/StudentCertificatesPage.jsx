import { useEffect, useState } from 'react';
import { Award, Printer } from 'lucide-react';
import toast from 'react-hot-toast';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { PcsLogo } from '../../components/ui/PcsLogo';
import { PageLoader } from '../../components/ui/Skeleton';
import api from '../../services/api';
import { formatDate, getApiErrorMessage } from '../../utils/formatters';

export function StudentCertificatesPage() {
  const [certificates, setCertificates] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api
      .get('/certificates')
      .then((res) => setCertificates(res.data.certificates || []))
      .catch((err) => toast.error(getApiErrorMessage(err)))
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <PageLoader />;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-extrabold text-[#11156B]">Verified Certificates</h1>
        <p className="text-sm text-[#5c638a]">Credentials automatically issued upon 100% course completion.</p>
      </div>

      {certificates.length === 0 ? (
        <Card className="p-8 text-center text-sm text-[#5c638a]">
          Complete all lessons in an enrolled course to earn your official PCS LearnSphere certificate.
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {certificates.map((cert) => (
            <Card key={cert.id} className="p-6 border-2 border-[#2638A8]/25 bg-gradient-to-br from-white via-[#F5F7FF] to-[#E9EDFF]">
              <div className="flex items-center justify-between">
                <PcsLogo className="h-8 w-auto" />
                <Award className="h-8 w-8 text-[#2638A8]" />
              </div>
              <div className="my-5 space-y-1.5">
                <p className="text-[11px] font-bold uppercase tracking-widest text-[#4F6BED]">Certificate of Completion</p>
                <h2 className="font-display text-xl font-extrabold text-[#11156B]">{cert.user?.name}</h2>
                <p className="text-xs text-[#5c638a]">has successfully completed</p>
                <p className="text-base font-bold text-[#2638A8]">{cert.course?.title}</p>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#d8dff8] pt-4 text-xs">
                <div>
                  <p className="font-mono font-bold text-[#11156B]">{cert.certificate_number}</p>
                  <p className="text-[#5c638a]">Issued {formatDate(cert.issued_at)} · {cert.company?.company_name}</p>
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
