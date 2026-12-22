import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Award, CheckCircle2, QrCode, Search, ShieldAlert } from 'lucide-react';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { Input } from '../../components/ui/Input';
import { PcsLogo } from '../../components/ui/PcsLogo';
import { PageLoader } from '../../components/ui/Skeleton';
import api from '../../services/api';
import { formatDate } from '../../utils/formatters';

export function CertificateVerifyPage() {
  const { certificateNumber } = useParams();
  const [lookupCode, setLookupCode] = useState(certificateNumber || '');
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(Boolean(certificateNumber));
  const [notFound, setNotFound] = useState(false);

  const verifyCode = async (code) => {
    const trimmed = (code || '').trim();
    if (!trimmed) return;
    setLoading(true);
    setNotFound(false);
    try {
      const { data } = await api.get(`/public/certificates/verify/${encodeURIComponent(trimmed)}`);
      setResult(data);
    } catch {
      setResult(null);
      setNotFound(true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (certificateNumber) {
      verifyCode(certificateNumber);
    }
  }, [certificateNumber]);

  return (
    <div className="min-h-screen bg-[#F5F7FF] py-10 px-4">
      <div className="mx-auto max-w-2xl space-y-6">
        <div className="flex items-center justify-between">
          <PcsLogo className="h-9 w-auto" />
          <Link to="/login" className="text-xs font-semibold text-[#2638A8] hover:underline">
            Sign in to PCS LearnSphere →
          </Link>
        </div>

        <Card className="p-6 sm:p-8 space-y-6">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#EEF2FF] text-[#2638A8]">
              <QrCode className="h-6 w-6" />
            </div>
            <div>
              <h1 className="font-display text-xl font-extrabold text-[#11156B]">Certificate Verification</h1>
              <p className="text-xs text-slate-500">Verify authenticity of PCS LearnSphere credentials.</p>
            </div>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              verifyCode(lookupCode);
            }}
            className="flex flex-col sm:flex-row gap-3"
          >
            <div className="flex-1">
              <Input
                placeholder="Enter Certificate Code (e.g. PCS001)"
                value={lookupCode}
                onChange={(e) => setLookupCode(e.target.value)}
                required
              />
            </div>
            <Button type="submit" loading={loading}>
              <Search className="h-4 w-4" />
              Verify
            </Button>
          </form>

          {loading && <PageLoader />}

          {!loading && notFound && (
            <div className="rounded-2xl border border-rose-200 bg-rose-50 p-5 text-center space-y-2">
              <ShieldAlert className="mx-auto h-8 w-8 text-rose-600" />
              <p className="font-bold text-rose-800">Certificate Not Found</p>
              <p className="text-xs text-rose-600">
                No credential matches that Certificate ID. Please double-check the code and try again.
              </p>
            </div>
          )}

          {!loading && result?.certificate && (
            <div
              className={`rounded-2xl border-2 p-6 space-y-4 ${
                result.valid
                  ? 'border-emerald-200 bg-gradient-to-br from-white via-[#F8FAFF] to-emerald-50/40'
                  : 'border-rose-200 bg-rose-50/60'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex items-center gap-2">
                  {result.valid ? (
                    <CheckCircle2 className="h-6 w-6 text-emerald-600" />
                  ) : (
                    <ShieldAlert className="h-6 w-6 text-rose-600" />
                  )}
                  <span className="font-display text-lg font-extrabold text-[#11156B]">
                    {result.valid ? 'Verified Authentic Credential' : 'Certificate Revoked'}
                  </span>
                </div>
                <Badge tone={result.valid ? 'success' : 'danger'}>
                  {result.certificate.status?.toUpperCase()}
                </Badge>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 rounded-xl border border-[#E2E7FB] bg-white p-4 text-xs">
                <div>
                  <p className="text-slate-500">Recipient</p>
                  <p className="font-bold text-[#11156B] text-sm">{result.certificate.student_name}</p>
                  <p className="font-mono text-[11px] text-slate-400">{result.certificate.student_code}</p>
                </div>
                <div>
                  <p className="text-slate-500">Certificate ID</p>
                  <p className="font-mono font-bold text-[#2638A8]">{result.certificate.certificate_number}</p>
                </div>
                <div>
                  <p className="text-slate-500">Purpose & Program</p>
                  <p className="font-bold text-[#11156B]">{result.certificate.course_title}</p>
                  {result.certificate.purpose_of_joining && (
                    <p className="text-[11px] font-semibold text-[#4F6BED]">{result.certificate.purpose_of_joining}</p>
                  )}
                </div>
                <div>
                  <p className="text-slate-500">Course Provider</p>
                  <p className="font-semibold text-slate-700">{result.certificate.course_provider}</p>
                </div>
                <div>
                  <p className="text-slate-500">Organization</p>
                  <p className="font-semibold text-slate-700">{result.certificate.organization}</p>
                </div>
                <div>
                  <p className="text-slate-500">Lead Trainer</p>
                  <p className="font-semibold text-slate-700">{result.certificate.trainer_name}</p>
                </div>
                <div>
                  <p className="text-slate-500">Issued Date</p>
                  <p className="font-semibold text-slate-700">{formatDate(result.certificate.issued_at)}</p>
                </div>
                <div>
                  <p className="text-slate-500">Completion Date</p>
                  <p className="font-semibold text-slate-700">{formatDate(result.certificate.completion_date)}</p>
                </div>
              </div>

              {!result.valid && result.certificate.revocation_reason && (
                <p className="text-xs text-rose-700">
                  <strong>Revocation Reason:</strong> {result.certificate.revocation_reason}
                </p>
              )}

              <div className="flex items-center justify-between text-[11px] text-slate-500 pt-1">
                <span className="inline-flex items-center gap-1">
                  <Award className="h-3.5 w-3.5 text-[#2638A8]" />
                  PCS LearnSphere Registry
                </span>
                <Button size="sm" variant="outline" onClick={() => window.print()}>
                  Print Verification
                </Button>
              </div>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
