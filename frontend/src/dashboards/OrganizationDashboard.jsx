import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Award, BookOpen, Calendar, GraduationCap, Layers, Users } from 'lucide-react';
import toast from 'react-hot-toast';
import {
  CustomizeCardsButton,
  CustomizeCardsModal,
  DisabledCardsEmptyState,
} from '../components/dashboard/DashboardCardCustomizer';
import { DashboardChartCard } from '../components/dashboard/DashboardChartCard';
import { Badge } from '../components/ui/Badge';
import { Button } from '../components/ui/Button';
import { Card } from '../components/ui/Card';
import { ErrorState } from '../components/ui/ErrorState';
import { PageHeader } from '../components/ui/PageHeader';
import { PageLoader } from '../components/ui/Skeleton';
import { StatCard } from '../components/ui/StatCard';
import { useDashboardCards } from '../hooks/useDashboardCards';
import api from '../services/api';
import { formatDate, getApiErrorMessage } from '../utils/formatters';

const ORGANIZATION_DASHBOARD_CARDS = [
  {
    id: 'organization_students',
    label: 'Organization Students',
    description: 'Total students, active batch seats, and completed enrollments.',
    group: 'Required Summary Cards (Default Active)',
    defaultActive: true,
    requiredDefault: true,
  },
  {
    id: 'assigned_batches',
    label: 'Assigned Batches',
    description: 'Active batches and total cohorts managed by PCS.',
    group: 'Required Summary Cards (Default Active)',
    defaultActive: true,
    requiredDefault: true,
  },
  {
    id: 'catalog_progress',
    label: 'Catalog Courses & Progress',
    description: 'Average completion percentage and available platform courses.',
    group: 'Required Summary Cards (Default Active)',
    defaultActive: true,
    requiredDefault: true,
  },
  {
    id: 'attendance_certificates',
    label: 'Attendance & Certificates',
    description: 'Attendance rate, completed tasks, and issued certificates.',
    group: 'Required Summary Cards (Default Active)',
    defaultActive: true,
    requiredDefault: true,
  },
  {
    id: 'enrollment_chart',
    label: 'Organization Learners by Platform Course',
    description: 'Customizable chart of enrolled learners across platform courses, enrollments, and attendance.',
    group: 'Additional Organization Cards',
    defaultActive: false,
  },
  {
    id: 'governance',
    label: 'Organization Delivery & Governance',
    description: 'Authorized batch & trainer allocation overview and certificate quick actions.',
    group: 'Additional Organization Cards',
    defaultActive: false,
  },
  {
    id: 'available_courses',
    label: 'Available Super Admin Course Catalog',
    description: 'Published platform courses accessible to your organization.',
    group: 'Additional Organization Cards',
    defaultActive: false,
  },
  {
    id: 'upcoming_classes',
    label: 'Upcoming Batch Schedules',
    description: 'Scheduled live class sessions for your organization batches.',
    group: 'Additional Organization Cards',
    defaultActive: false,
  },
  {
    id: 'recent_students',
    label: 'Recent Organization Students',
    description: 'Recently onboarded learners in your organization.',
    group: 'Additional Organization Cards',
    defaultActive: false,
  },
];

export function OrganizationDashboard() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [customizeOpen, setCustomizeOpen] = useState(false);

  const {
    activeMap,
    defaultMap,
    isActive,
    saveSelection,
    activeCount,
    totalCount,
  } = useDashboardCards('organization', ORGANIZATION_DASHBOARD_CARDS);

  const loadData = () => {
    setLoading(true);
    setError(null);
    api
      .get('/organization/dashboard')
      .then((res) => setData(res.data))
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
      .get('/organization/dashboard')
      .then((res) => {
        if (active) setData(res.data);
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
  if (error || !data) return <ErrorState message={error} onRetry={loadData} />;

  const {
    company,
    stats = {},
    available_courses = [],
    upcoming_classes = [],
    enrollment_chart = [],
    pie_charts = {},
    recent_students = [],
  } = data;
  const showKpiRow =
    isActive('organization_students') ||
    isActive('assigned_batches') ||
    isActive('catalog_progress') ||
    isActive('attendance_certificates');
  const showChartRow = isActive('enrollment_chart') || isActive('governance');
  const showCatalogScheduleRow = isActive('available_courses') || isActive('upcoming_classes');

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: 'Organization Dashboard' }]}
        title={`${company?.company_name || 'Organization'}${company?.organization_label ? ` (${company.organization_label})` : ''} — Learning Workspace`}
        subtitle="Manage your Organization Students, view Super Admin assigned Batches, track attendance and progress, and deliver certificates."
        actions={
          <div className="flex flex-wrap gap-2">
            <CustomizeCardsButton
              activeCount={activeCount}
              totalCount={totalCount}
              onClick={() => setCustomizeOpen(true)}
            />
            <Link to="/organization/batches">
              <Button size="sm" variant="outline">
                <Layers className="h-4 w-4" />
                View Batches
              </Button>
            </Link>
            <Link to="/organization/students">
              <Button size="sm">
                <Users className="h-4 w-4" />
                Manage Organization Students
              </Button>
            </Link>
          </div>
        }
      />

      {activeCount === 0 && (
        <DisabledCardsEmptyState onOpenCustomize={() => setCustomizeOpen(true)} />
      )}

      {showKpiRow && (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {isActive('organization_students') && (
            <StatCard
              title="Organization Students"
              value={stats.total_students ?? 0}
              subtitle={`${stats.total_enrollments ?? 0} active batch seats · ${stats.completed_enrollments ?? 0} completed`}
              icon={GraduationCap}
              to="/organization/students"
            />
          )}
          {isActive('assigned_batches') && (
            <StatCard
              title="Assigned Batches"
              value={stats.active_batches ?? 0}
              subtitle={`${stats.total_batches ?? 0} total cohorts managed by PCS`}
              icon={Layers}
              to="/organization/batches"
            />
          )}
          {isActive('catalog_progress') && (
            <StatCard
              title="Catalog Courses & Progress"
              value={stats.average_completion ?? 0}
              suffix="%"
              subtitle={`${stats.active_courses ?? 0} platform courses available`}
              icon={BookOpen}
              to="/organization/courses"
            />
          )}
          {isActive('attendance_certificates') && (
            <StatCard
              title="Attendance & Certificates"
              value={stats.attendance_rate ?? 0}
              suffix="%"
              subtitle={`${stats.tasks_completed ?? 0} tasks done · ${stats.certificates_issued ?? 0} certs`}
              icon={Award}
              to="/organization/reports"
            />
          )}
        </div>
      )}

      {showChartRow && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {isActive('enrollment_chart') && (
            <DashboardChartCard
              storageKey="learnsphere_chart_organization_enrollment"
              title="Organization Learners by Platform Course"
              linkTo="/organization/courses"
              linkLabel="Browse Catalog →"
              cardTo="/organization/courses"
              className={isActive('governance') ? 'lg:col-span-2' : 'lg:col-span-3'}
              heightClass="h-64"
              datasets={[
                {
                  key: 'courses',
                  label: 'By Course',
                  data: enrollment_chart,
                  emptyMessage: 'No course enrollments recorded yet.',
                  series: [{ dataKey: 'enrollments', name: 'Enrolled Students', color: '#4F6BED' }],
                },
                {
                  key: 'enrollment_status',
                  label: 'Enrollment Status',
                  data: pie_charts.enrollment_status || [],
                  emptyMessage: 'No enrollment breakdown recorded yet.',
                  series: [{ dataKey: 'value', name: 'Enrollments', color: '#2638A8' }],
                },
                {
                  key: 'attendance',
                  label: 'Attendance',
                  data: pie_charts.attendance || [],
                  emptyMessage: 'No attendance data recorded yet.',
                  series: [{ dataKey: 'value', name: 'Attendance', color: '#10B981' }],
                },
              ]}
            />
          )}

          {isActive('governance') && (
            <Card
              to="/organization/reports"
              className={`p-6 flex flex-col justify-between ${isActive('enrollment_chart') ? '' : 'lg:col-span-3'}`}
            >
              <div>
                <div className="mb-4 flex items-center justify-between">
                  <h2 className="font-display text-base font-bold text-[#11156B]">Organization Delivery & Governance</h2>
                  <Link to="/organization/reports" className="text-xs font-semibold text-[#2638A8] hover:underline">
                    Reports & Certs →
                  </Link>
                </div>
                <div className="space-y-2.5 text-xs">
                  <div className="rounded-xl border border-[#EDF1FE] bg-[#F8FAFF] p-3">
                    <p className="font-bold text-[#11156B]">Authorized Batch & Trainer Allocation</p>
                    <p className="mt-1 text-slate-600">Courses, Batches, and PCS Trainers are managed centrally by PCS Super Admin. Enrolled student batches and live schedules appear automatically.</p>
                  </div>
                  <Link
                    to="/organization/reports"
                    className="rounded-xl border border-[#EDF1FE] bg-[#F8FAFF] p-3 flex items-center justify-between transition hover:border-[#4F6BED]"
                  >
                    <span className="font-semibold text-[#11156B]">Certificates Ready / Issued</span>
                    <Badge tone="blue">{stats.certificates_issued || 0}</Badge>
                  </Link>
                </div>
              </div>
              <div className="mt-4 flex gap-2">
                <Link to="/organization/reports" className="flex-1"><Button size="sm" variant="secondary" className="w-full">View Certificates</Button></Link>
                <Link to="/organization/students" className="flex-1"><Button size="sm" variant="outline" className="w-full">Student IDs</Button></Link>
              </div>
            </Card>
          )}
        </div>
      )}

      {showCatalogScheduleRow && (
        <div
          className={`grid grid-cols-1 ${
            isActive('available_courses') && isActive('upcoming_classes') ? 'lg:grid-cols-2' : ''
          } gap-6`}
        >
          {isActive('available_courses') && (
            <Card to="/organization/courses" className="p-6">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="font-display text-base font-bold text-[#11156B]">Available Super Admin Course Catalog</h2>
                <Link to="/organization/courses" className="text-xs font-semibold text-[#2638A8] hover:underline">
                  View All →
                </Link>
              </div>
              {available_courses.length === 0 ? (
                <p className="text-xs text-slate-500">No courses published for your organization yet.</p>
              ) : (
                <div className="space-y-2.5">
                  {available_courses.slice(0, 5).map((course) => (
                    <Link
                      key={course.id}
                      to={`/organization/courses/${course.id}`}
                      className="flex items-center justify-between rounded-xl border border-[#EDF1FE] p-3 hover:bg-[#F8FAFF]"
                    >
                      <div>
                        <p className="text-sm font-bold text-[#11156B]">{course.title}</p>
                        <p className="text-xs text-slate-500">{course.category?.name} · {course.duration}</p>
                      </div>
                      <Badge tone="blue">{course.trainers?.length || 0} Trainers</Badge>
                    </Link>
                  ))}
                </div>
              )}
            </Card>
          )}

          {isActive('upcoming_classes') && (
            <Card to="/organization/batches" className="p-6">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="font-display text-base font-bold text-[#11156B]">Upcoming Batch Schedules</h2>
                <Link to="/organization/batches" className="text-xs font-semibold text-[#2638A8] hover:underline">
                  Batches →
                </Link>
              </div>
              {upcoming_classes.length === 0 ? (
                <p className="text-xs text-slate-500">No upcoming live class sessions for your batches.</p>
              ) : (
                <div className="space-y-2.5">
                  {upcoming_classes.map((lc) => (
                    <Link
                      key={lc.id}
                      to={lc.batch_id ? `/organization/batches/${lc.batch_id}` : '/organization/batches'}
                      className="flex items-center justify-between rounded-xl border border-[#EDF1FE] p-3 transition hover:border-[#4F6BED] hover:bg-[#F8FAFF]"
                    >
                      <div>
                        <p className="text-sm font-bold text-[#11156B]">{lc.title}</p>
                        <p className="text-xs text-slate-500">
                          <Calendar className="inline h-3 w-3 mr-1" />
                          {lc.batch?.name} · Trainer: {lc.trainer?.name || 'TBA'} · {formatDate(lc.scheduled_at, true)}
                        </p>
                      </div>
                      <Badge status={lc.status}>{lc.status}</Badge>
                    </Link>
                  ))}
                </div>
              )}
            </Card>
          )}
        </div>
      )}

      {isActive('recent_students') && (
        <Card to="/organization/students" className="p-6">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="font-display text-base font-bold text-[#11156B]">Recent Organization Students</h2>
            <Link to="/organization/students" className="text-xs font-semibold text-[#2638A8] hover:underline">
              Manage Students →
            </Link>
          </div>
          {recent_students.length === 0 ? (
            <p className="text-xs text-slate-500">No students added yet. Invite learners under Students.</p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {recent_students.map((st) => (
                <Link
                  key={st.id}
                  to={`/organization/students/${st.id}`}
                  className="flex items-center justify-between rounded-xl border border-[#EDF1FE] p-3.5 transition hover:border-[#4F6BED] hover:bg-[#F8FAFF]"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-bold text-[#11156B]">{st.name}</p>
                    <p className="truncate text-xs font-mono text-[#4F6BED]">{st.user_code}</p>
                    <p className="truncate text-xs text-slate-500">{st.email}</p>
                  </div>
                  <Badge status={st.status}>{st.status}</Badge>
                </Link>
              ))}
            </div>
          )}
        </Card>
      )}

      <CustomizeCardsModal
        open={customizeOpen}
        onClose={() => setCustomizeOpen(false)}
        cards={ORGANIZATION_DASHBOARD_CARDS}
        activeMap={activeMap}
        defaultMap={defaultMap}
        onSave={saveSelection}
        subtitle="By default, only the 4 required Organization summary cards are active. Toggle any card below to customize your view."
      />
    </div>
  );
}
