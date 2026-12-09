import { useCallback, useEffect, useState } from 'react';
import { Award, BarChart3, CheckCircle2, Download, GraduationCap, Layers, Send } from 'lucide-react';
import toast from 'react-hot-toast';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { ErrorState } from '../../components/ui/ErrorState';
import { PageHeader } from '../../components/ui/PageHeader';
import { ProgressBar } from '../../components/ui/ProgressBar';
import { PageLoader } from '../../components/ui/Skeleton';
import { StatCard } from '../../components/ui/StatCard';
import api from '../../services/api';
import { formatDate, getApiErrorMessage } from '../../utils/formatters';

export function VendorReportsPage() {
  const [reports, setReports] = useState(null);
  const [certificates, setCertificates] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [sharingId, setSharingId] = useState(null);

  const loadData = useCallback(() => {
    setLoading(true);
    setError(null);
    Promise.all([api.get('/vendor/reports'), api.get('/certificates')])
      .then(([rRes, cRes]) => {
        setReports(rRes.data);
        setCertificates(cRes.data.certificates || []);
      })
      .catch((err) => {
        const msg = getApiErrorMessage(err);
        setError(msg);
        toast.error(msg);
      })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleShareCertificate = async (cert) => {
    setSharingId(cert.id);
    try {
      const { data } = await api.post(`/vendor/certificates/${cert.id}/share`);
      toast.success(data.message);
      loadData();
    } catch (err) {
      toast.error(getApiErrorMessage(err));
    } finally {
      setSharingId(null);
    }
  };

  const downloadCertPdf = async (cert) => {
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

  const exportCsv = async () => {
    try {
      const res = await api.get('/vendor/reports/export', { responseType: 'blob' });
      const url = URL.createObjectURL(res.data);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'company-enrollments-report.csv';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to export report.'));
    }
  };

  if (loading) return <PageLoader />;
  if (error || !reports) return <ErrorState message={error} onRetry={loadData} />;

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: 'Dashboard', to: '/vendor/dashboard' }, { label: 'Reports & Certificates' }]}
        title="Organization Progress, Attendance & Certificates"
        subtitle="Track your students' attendance, course completion, and deliver generated certificates directly to your students."
        actions={
          <Button variant="outline" onClick={exportCsv}>
            <Download className="h-4 w-4" />
            Export Enrollments CSV
          </Button>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <StatCard title="Active Batch Seats" value={reports.total_enrollments} icon={GraduationCap} />
        <StatCard title="Completed Learners" value={reports.completed_enrollments} icon={BarChart3} />
        <StatCard title="Certificates Generated" value={certificates.length} subtitle={`Avg quiz: ${reports.average_quiz_score || 0}%`} icon={Award} />
        <StatCard title="Active Batches" value={reports.active_batches || 0} icon={Layers} />
      </div>

      <Card className="p-6">
        <h2 className="font-display text-base font-bold text-[#11156B] mb-4">Attendance Summary (Your Students Only)</h2>
        <div className="flex flex-wrap gap-3 text-xs">
          <Badge tone="success">Present: {reports.attendance_summary?.present || 0}</Badge>
          <Badge tone="warning">Late: {reports.attendance_summary?.late || 0}</Badge>
          <Badge tone="danger">Absent: {reports.attendance_summary?.absent || 0}</Badge>
          <Badge tone="blue">
            Approved Leave: {(reports.attendance_summary?.approved_leave || 0) + (reports.attendance_summary?.on_leave || 0) + (reports.attendance_summary?.excused || 0)}
          </Badge>
        </div>
      </Card>

      <Card className="p-6">
        <h2 className="font-display text-base font-bold text-[#11156B] mb-4">Student Certificates & Delivery</h2>
        {certificates.length === 0 ? (
          <p className="text-xs text-slate-500">No certificates generated for your students yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F6F8FC] font-bold uppercase text-slate-500 border-b border-[#E2E7FB]">
                <tr>
                  <th className="px-4 py-3">Certificate ID</th>
                  <th className="px-4 py-3">Student</th>
                  <th className="px-4 py-3">Course & Duration</th>
                  <th className="px-4 py-3">Start – End Date</th>
                  <th className="px-4 py-3">Student Delivery</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EDF1FE]">
                {certificates.map((cert) => (
                  <tr key={cert.id} className="hover:bg-[#F8FAFF]">
                    <td className="px-4 py-3 font-mono font-bold text-[#11156B]">{cert.certificate_number}</td>
                    <td className="px-4 py-3">
                      <p className="font-bold text-[#11156B]">{cert.user?.name}</p>
                      <p className="font-mono text-[11px] text-[#2638A8]">{cert.user?.user_code}</p>
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-semibold text-[#171A35]">{cert.course?.title}</p>
                      <p className="text-[11px] text-slate-500">{cert.duration_label || cert.course?.duration}</p>
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      {formatDate(cert.start_date)} – {formatDate(cert.end_date || cert.completion_date)}
                    </td>
                    <td className="px-4 py-3">
                      {cert.released_to_student ? (
                        <Badge tone="green"><CheckCircle2 className="h-3 w-3 mr-1 inline" /> Shared with Student</Badge>
                      ) : (
                        <Badge tone="amber">Ready to Share</Badge>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <Button size="sm" variant="outline" onClick={() => downloadCertPdf(cert)}>
                          <Download className="h-3.5 w-3.5" /> PDF
                        </Button>
                        {!cert.released_to_student && cert.status === 'valid' && (
                          <Button size="sm" loading={sharingId === cert.id} onClick={() => handleShareCertificate(cert)}>
                            <Send className="h-3.5 w-3.5" /> Share with Student
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card className="p-6">
        <h2 className="font-display text-base font-bold text-[#11156B] mb-4">Course Participation & Average Progress</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-[#F6F8FC] text-xs font-bold uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Course</th>
                <th className="px-4 py-3">Company Learners</th>
                <th className="px-4 py-3 w-48">Avg Progress</th>
                <th className="px-4 py-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EDF1FE]">
              {reports.courses_performance.length === 0 ? (
                <tr><td colSpan="4" className="px-4 py-6 text-center text-xs text-slate-500">No course metrics yet.</td></tr>
              ) : (
                reports.courses_performance.map((c) => (
                  <tr key={c.id}>
                    <td className="px-4 py-3 font-bold text-[#11156B]">{c.title}</td>
                    <td className="px-4 py-3">{c.enrollments_count}</td>
                    <td className="px-4 py-3"><ProgressBar value={c.average_progress} showPercent size="sm" /></td>
                    <td className="px-4 py-3"><Badge status={c.status}>{c.status}</Badge></td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
