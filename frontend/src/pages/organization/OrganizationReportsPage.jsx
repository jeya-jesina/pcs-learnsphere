import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Award, BarChart3, CheckCircle2, Download, GraduationCap, Layers, Palette, Send } from 'lucide-react';
import toast from 'react-hot-toast';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { DownloadFormatButton } from '../../components/ui/DownloadFormatButton';
import { ErrorState } from '../../components/ui/ErrorState';
import { FilterBar } from '../../components/ui/FilterBar';
import { PageHeader } from '../../components/ui/PageHeader';
import { ProgressBar } from '../../components/ui/ProgressBar';
import { PageLoader } from '../../components/ui/Skeleton';
import { StatCard } from '../../components/ui/StatCard';
import api from '../../services/api';
import { downloadTableAsExcel, downloadTableAsPdf, parseCsvToTable } from '../../utils/exportData';
import { extractUniqueOptions, matchesSearch } from '../../utils/filters';
import { formatDate, getApiErrorMessage } from '../../utils/formatters';

export function OrganizationReportsPage() {
  const [reports, setReports] = useState(null);
  const [certificates, setCertificates] = useState([]);
  const [templateEnabled, setTemplateEnabled] = useState(false);
  const [templateMode, setTemplateMode] = useState('template');
  const [search, setSearch] = useState('');
  const [courseFilter, setCourseFilter] = useState('');
  const [deliveryFilter, setDeliveryFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [sharingId, setSharingId] = useState(null);

  const loadData = useCallback(() => {
    setLoading(true);
    setError(null);
    Promise.all([
      api.get('/organization/reports'),
      api.get('/certificates'),
      api.get('/organization/certificate-template'),
    ])
      .then(([rRes, cRes, tRes]) => {
        setReports(rRes.data);
        setCertificates(cRes.data.certificates || []);
        const tpl = tRes.data?.certificate_template;
        setTemplateEnabled(Boolean(tpl?.enabled));
        setTemplateMode(tpl?.mode || 'template');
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
      const { data } = await api.post(`/organization/certificates/${cert.id}/share`);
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

  const handleDownloadReport = async (format) => {
    try {
      const res = await api.get('/organization/reports/export', { responseType: 'text' });
      const { headers, rows } = parseCsvToTable(res.data);
      if (headers.length === 0) {
        toast.error('No report data available to download.');
        return;
      }

      const filename = 'organization-enrollments-report';
      if (format === 'pdf') {
        downloadTableAsPdf({
          title: 'Organization Enrollments Report',
          subtitle: 'Student enrollments, batches, progress, and status summary',
          headers,
          rows,
          filename,
        });
        toast.success('Downloaded organization report as PDF.');
        return;
      }

      downloadTableAsExcel({
        headers,
        rows,
        sheetName: 'Enrollments Report',
        filename,
      });
      toast.success('Downloaded organization report as Excel.');
    } catch (err) {
      toast.error(getApiErrorMessage(err, 'Failed to export report.'));
    }
  };

  const courseOptions = useMemo(
    () =>
      extractUniqueOptions(
        [
          ...certificates.map((c) => c.course).filter(Boolean),
          ...(reports?.courses_performance || []),
        ],
        (c) => c.id,
        (c) => c.title
      ),
    [certificates, reports]
  );

  const filteredCertificates = useMemo(() => {
    return certificates.filter((cert) => {
      if (courseFilter && String(cert.course?.id || cert.course_id || '') !== String(courseFilter)) {
        return false;
      }
      if (deliveryFilter === 'shared' && !cert.released_to_student) return false;
      if (deliveryFilter === 'ready' && cert.released_to_student) return false;
      return matchesSearch(
        [cert.certificate_number, cert.user?.name, cert.user?.user_code, cert.course?.title],
        search
      );
    });
  }, [certificates, courseFilter, deliveryFilter, search]);

  const filteredCoursesPerformance = useMemo(() => {
    return (reports?.courses_performance || []).filter((c) => {
      if (courseFilter && String(c.id) !== String(courseFilter)) return false;
      return matchesSearch([c.title, c.status], search);
    });
  }, [reports, courseFilter, search]);

  if (loading) return <PageLoader />;
  if (error || !reports) return <ErrorState message={error} onRetry={loadData} />;

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: 'Dashboard', to: '/organization/dashboard' }, { label: 'Reports & Certificates' }]}
        title="Organization Progress, Attendance & Certificates"
        subtitle="Track your students' attendance, course completion, and deliver generated certificates directly to your students."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link to="/organization/certificates/customize">
              <Button variant="secondary">
                <Palette className="h-4 w-4" />
                Customize Certificate (Optional)
              </Button>
            </Link>
            <DownloadFormatButton
              onSelectExcel={() => handleDownloadReport('excel')}
              onSelectPdf={() => handleDownloadReport('pdf')}
            />
          </div>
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

      {(certificates.length > 0 || (reports.courses_performance || []).length > 0) && (
        <FilterBar
          search={search}
          onSearchChange={setSearch}
          searchPlaceholder="Search student, student ID, certificate number, or course..."
          selects={[
            {
              key: 'course',
              value: courseFilter,
              onChange: setCourseFilter,
              allLabel: 'All Courses',
              options: courseOptions,
            },
            {
              key: 'delivery',
              value: deliveryFilter,
              onChange: setDeliveryFilter,
              allLabel: 'All Delivery Statuses',
              options: [
                { value: 'shared', label: 'Shared with Student' },
                { value: 'ready', label: 'Ready to Share' },
              ],
            },
          ]}
          resultCount={filteredCertificates.length}
          totalCount={certificates.length}
          onClear={() => {
            setSearch('');
            setCourseFilter('');
            setDeliveryFilter('');
          }}
        />
      )}

      <Card className="p-6">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h2 className="font-display text-base font-bold text-[#11156B]">Student Certificates & Delivery</h2>
            <Badge tone={templateEnabled ? 'blue' : 'neutral'}>
              {!templateEnabled
                ? 'Standard PCS Design'
                : templateMode === 'custom'
                ? 'Custom Organization Certificate'
                : 'Edited Template Active'}
            </Badge>
          </div>
          <Link to="/organization/certificates/customize">
            <Button size="sm" variant="outline">
              <Palette className="h-3.5 w-3.5" />
              {templateEnabled ? 'Edit Certificate Design' : 'Customize (Optional)'}
            </Button>
          </Link>
        </div>
        {filteredCertificates.length === 0 ? (
          <p className="text-xs text-slate-500">
            {certificates.length === 0
              ? 'No certificates generated for your students yet.'
              : 'No certificates match the current filters.'}
          </p>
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
                {filteredCertificates.map((cert) => (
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
                <th className="px-4 py-3">Organization Learners</th>
                <th className="px-4 py-3 w-48">Avg Progress</th>
                <th className="px-4 py-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EDF1FE]">
              {filteredCoursesPerformance.length === 0 ? (
                <tr><td colSpan="4" className="px-4 py-6 text-center text-xs text-slate-500">No matching course metrics found.</td></tr>
              ) : (
                filteredCoursesPerformance.map((c) => (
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
