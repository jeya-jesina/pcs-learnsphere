import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  Award,
  BarChart3,
  Bell,
  BookOpen,
  Building2,
  CalendarClock,
  CheckCheck,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  CreditCard,
  FileSpreadsheet,
  FolderKanban,
  GraduationCap,
  Layers,
  LayoutDashboard,
  ListChecks,
  LogOut,
  Menu,
  MessageSquare,
  Settings,
  Share2,
  Shield,
  ShieldCheck,
  UserCircle2,
  Users,
  Video,
  X,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { PcsLogo } from '../components/ui/PcsLogo';
import pcsIconImg from '../assets/pcs-icon.png';
import { useAuth } from '../hooks/useAuth';
import api from '../services/api';
import { formatDate } from '../utils/formatters';

const NAV_BY_ROLE = {
  super_admin: [
    { label: 'Dashboard', to: '/super-admin/dashboard', icon: LayoutDashboard },
    { label: 'Vendor Companies', to: '/super-admin/companies', icon: Building2 },
    { label: 'Trainer Marketplace', to: '/super-admin/trainer-sharing', icon: Share2 },
    { label: 'Users & Faculty', to: '/super-admin/users', icon: Users },
    { label: 'Courses & Catalog', to: '/super-admin/courses', icon: BookOpen },
    { label: 'Batches & Cohorts', to: '/super-admin/batches', icon: Layers },
    { label: 'Enrollment Requests', to: '/super-admin/enrollments', icon: ListChecks },
    { label: 'Cohort Discussions', to: '/super-admin/discussions', icon: MessageSquare },
    { label: 'Subscription Plans', to: '/super-admin/plans', icon: Shield },
    { label: 'Payments & Reports', to: '/super-admin/payments', icon: CreditCard },
    { label: 'Audit Logs', to: '/super-admin/audit-logs', icon: ShieldCheck },
    { label: 'Categories & Settings', to: '/super-admin/settings', icon: Settings },
  ],
  vendor: [
    { label: 'Dashboard', to: '/vendor/dashboard', icon: LayoutDashboard },
    { label: 'Company Profile', to: '/vendor/company', icon: Building2 },
    { label: 'Trainers & Students', to: '/vendor/users', icon: Users },
    { label: 'Company Courses', to: '/vendor/courses', icon: BookOpen },
    { label: 'Course Offerings', to: '/vendor/offerings', icon: FolderKanban },
    { label: 'Batches & Cohorts', to: '/vendor/batches', icon: Layers },
    { label: 'Enrollment Requests', to: '/vendor/enrollments', icon: ListChecks },
    { label: 'Trainer Sharing', to: '/vendor/trainer-requests', icon: Share2 },
    { label: 'Cohort Discussions', to: '/vendor/discussions', icon: MessageSquare },
    { label: 'Subscription & Billing', to: '/vendor/subscription', icon: CreditCard },
    { label: 'Reports & Analytics', to: '/vendor/reports', icon: BarChart3 },
    { label: 'Audit Logs', to: '/vendor/audit-logs', icon: ShieldCheck },
  ],
  trainer: [
    { label: 'Dashboard', to: '/trainer/dashboard', icon: LayoutDashboard },
    { label: 'Assigned Courses', to: '/trainer/courses', icon: BookOpen },
    { label: 'Assigned Batches', to: '/trainer/batches', icon: Layers },
    { label: 'Assigned Companies', to: '/trainer/companies', icon: Building2 },
    { label: 'Live Classes & Attendance', to: '/trainer/live-classes', icon: Video },
    { label: 'Tasks & Assignments', to: '/trainer/assignments', icon: ClipboardCheck },
    { label: 'Quizzes & Assessments', to: '/trainer/quizzes', icon: FileSpreadsheet },
    { label: 'Cohort Discussions', to: '/trainer/discussions', icon: MessageSquare },
    { label: 'Availability & Schedule', to: '/trainer/availability', icon: CalendarClock },
  ],
  student: [
    { label: 'Dashboard', to: '/student/dashboard', icon: LayoutDashboard },
    { label: 'My Courses', to: '/student/courses', icon: GraduationCap },
    { label: 'Course Catalog', to: '/student/catalog', icon: FolderKanban },
    { label: 'Enrollment Requests', to: '/student/enrollments', icon: ListChecks },
    { label: 'Live Classes', to: '/student/live-classes', icon: Video },
    { label: 'Tasks, Assignments & Quizzes', to: '/student/assessments', icon: ClipboardCheck },
    { label: 'Cohort Discussions', to: '/student/discussions', icon: MessageSquare },
    { label: 'Certificates', to: '/student/certificates', icon: Award },
    { label: 'Payment History', to: '/student/payments', icon: CreditCard },
  ],
};

function SidebarContent({ user, navItems, collapsed, isMobile, onToggleCollapse, onCloseMobile, onLogout }) {
  return (
    <div className="flex h-full flex-col justify-between bg-white border-r border-[#E2E7FB]">
      <div className="flex-1 min-h-0 overflow-y-auto">
        <div className="sticky top-0 z-10 flex h-16 items-center justify-between border-b border-[#EDF1FE] bg-white px-4">
          {!collapsed || isMobile ? (
            <PcsLogo className="h-8 w-auto" />
          ) : (
            <img src={pcsIconImg} alt="PCS" className="mx-auto h-9 w-9 rounded-full object-contain" />
          )}
          {!isMobile ? (
            <button
              type="button"
              onClick={onToggleCollapse}
              className="hidden lg:inline-flex rounded-lg p-1.5 text-slate-500 transition hover:bg-[#EEF2FF] hover:text-[#11156B] cursor-pointer"
              aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            >
              {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
            </button>
          ) : (
            <button
              type="button"
              onClick={onCloseMobile}
              className="rounded-lg p-1.5 text-slate-500 hover:bg-[#EEF2FF]"
              aria-label="Close navigation drawer"
            >
              <X className="h-5 w-5" />
            </button>
          )}
        </div>

        {(!collapsed || isMobile) && user?.company && (
          <div className="mx-3 mt-4 rounded-xl border border-[#E2E7FB] bg-[#F6F8FC] p-3">
            <div className="flex items-center gap-2.5">
              {user.company.company_logo_url ? (
                <img
                  src={user.company.company_logo_url}
                  alt={user.company.company_name}
                  className="h-9 w-9 rounded-lg object-cover border border-[#d8dff8] bg-white"
                />
              ) : (
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[#2638A8] text-xs font-bold text-white">
                  {user.company.company_name?.slice(0, 2).toUpperCase()}
                </div>
              )}
              <div className="min-w-0">
                <p className="truncate text-xs font-bold text-[#11156B]">{user.company.company_name}</p>
                <p className="text-[11px] font-semibold text-[#4F6BED]">{user.role_display_name}</p>
              </div>
            </div>
          </div>
        )}

        <nav aria-label="Main navigation" className="mt-4 space-y-1 px-3">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                title={collapsed && !isMobile ? item.label : undefined}
                className={({ isActive }) =>
                  `group flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-all ${
                    isActive
                      ? 'bg-[#2638A8] text-white shadow-sm shadow-[#2638A8]/20'
                      : 'text-slate-600 hover:bg-[#EEF2FF]/80 hover:text-[#11156B]'
                  }`
                }
              >
                <Icon className="h-4.5 w-4.5 shrink-0" />
                {(!collapsed || isMobile) && <span className="truncate">{item.label}</span>}
              </NavLink>
            );
          })}
        </nav>
      </div>

      <div className="border-t border-[#EDF1FE] p-3 space-y-1">
        <NavLink
          to="/profile"
          title={collapsed && !isMobile ? 'My Profile' : undefined}
          className={({ isActive }) =>
            `flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-all ${
              isActive ? 'bg-[#EEF2FF] text-[#11156B]' : 'text-slate-600 hover:bg-[#F6F8FC] hover:text-[#11156B]'
            }`
          }
        >
          <UserCircle2 className="h-4.5 w-4.5 shrink-0" />
          {(!collapsed || isMobile) && <span>My Profile</span>}
        </NavLink>
        <button
          type="button"
          onClick={onLogout}
          title={collapsed && !isMobile ? 'Sign Out' : undefined}
          className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-rose-600 transition hover:bg-rose-50 cursor-pointer"
        >
          <LogOut className="h-4.5 w-4.5 shrink-0" />
          {(!collapsed || isMobile) && <span>Sign Out</span>}
        </button>
      </div>
    </div>
  );
}

export function DashboardLayout() {
  const { user, logout, unreadNotifications, setUnreadNotifications } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const reduced = useReducedMotion();

  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [notifications, setNotifications] = useState([]);

  const navItems = NAV_BY_ROLE[user?.role] || [];

  useEffect(() => {
    let active = true;
    if (notifOpen) {
      api
        .get('/notifications')
        .then(({ data }) => {
          if (!active) return;
          setNotifications(data.notifications || []);
          setUnreadNotifications(data.unread_count || 0);
        })
        .catch(() => {});
    }
    return () => {
      active = false;
    };
  }, [notifOpen, setUnreadNotifications]);

  const handleMarkAllRead = async () => {
    try {
      await api.post('/notifications/read-all');
      setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
      setUnreadNotifications(0);
    } catch {
      toast.error('Failed to mark notifications read.');
    }
  };

  const handleLogout = async () => {
    await logout();
    toast.success('Signed out securely.');
    navigate('/login', { replace: true });
  };

  return (
    <div className="h-screen overflow-hidden bg-[#F6F8FC] flex">
      {/* Desktop Sidebar */}
      <motion.aside
        animate={{ width: collapsed ? 80 : 272 }}
        transition={{ duration: reduced ? 0 : 0.2, ease: 'easeInOut' }}
        className="hidden lg:block shrink-0 h-screen"
      >
        <div className="h-full">
          <SidebarContent
            user={user}
            navItems={navItems}
            collapsed={collapsed}
            isMobile={false}
            onToggleCollapse={() => setCollapsed((p) => !p)}
            onCloseMobile={() => setMobileOpen(false)}
            onLogout={handleLogout}
          />
        </div>
      </motion.aside>

      {/* Mobile Drawer */}
      <AnimatePresence>
        {mobileOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setMobileOpen(false)}
              className="fixed inset-0 bg-[#11156B]/35 backdrop-blur-xs"
            />
            <motion.div
              initial={{ x: -288 }}
              animate={{ x: 0 }}
              exit={{ x: -288 }}
              transition={{ duration: reduced ? 0 : 0.22 }}
              className="relative z-10 w-72 h-full"
              onClick={(e) => {
                if (e.target.closest('a')) setMobileOpen(false);
              }}
            >
              <SidebarContent
                user={user}
                navItems={navItems}
                collapsed={false}
                isMobile
                onToggleCollapse={() => {}}
                onCloseMobile={() => setMobileOpen(false)}
                onLogout={handleLogout}
              />
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col h-screen overflow-hidden">
        <header className="shrink-0 z-30 flex h-16 items-center justify-between border-b border-[#E2E7FB] bg-white/95 px-4 sm:px-6 backdrop-blur-md">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden rounded-xl p-2 text-[#171A35] hover:bg-[#EEF2FF]"
              aria-label="Open navigation"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <p className="truncate text-[11px] font-bold uppercase tracking-wider text-[#4F6BED]">
                {user?.company?.company_name || 'PCS LearnSphere'}
              </p>
              <p className="truncate text-sm font-bold text-[#11156B]">
                {user?.role_display_name} Portal
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            {/* Notifications Bell */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setProfileOpen(false);
                  setNotifOpen((p) => !p);
                }}
                className="relative rounded-xl border border-[#E2E7FB] bg-white p-2.5 text-[#171A35] transition hover:bg-[#F6F8FC] cursor-pointer"
                aria-label="Toggle notifications"
              >
                <Bell className="h-4.5 w-4.5" />
                {unreadNotifications > 0 && (
                  <span className="absolute -top-1 -right-1 flex h-4.5 min-w-4.5 items-center justify-center rounded-full bg-[#2638A8] px-1 text-[10px] font-bold text-white">
                    {unreadNotifications}
                  </span>
                )}
              </button>

              <AnimatePresence>
                {notifOpen && (
                  <motion.div
                    initial={reduced ? false : { opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={reduced ? undefined : { opacity: 0, y: 6 }}
                    transition={{ duration: 0.15 }}
                    className="absolute right-0 mt-2 w-80 sm:w-96 rounded-2xl border border-[#E2E7FB] bg-white p-4 shadow-xl z-40"
                  >
                    <div className="flex items-center justify-between border-b border-[#EDF1FE] pb-2.5">
                      <h4 className="text-sm font-bold text-[#11156B]">Notifications</h4>
                      <button
                        type="button"
                        onClick={handleMarkAllRead}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-[#2638A8] hover:underline cursor-pointer"
                      >
                        <CheckCheck className="h-3.5 w-3.5" />
                        Mark all read
                      </button>
                    </div>
                    <div className="mt-2 max-h-72 overflow-y-auto divide-y divide-[#F1F4FD]">
                      {notifications.length === 0 ? (
                        <p className="py-6 text-center text-xs text-slate-500">All caught up! No notifications.</p>
                      ) : (
                        notifications.map((n) => (
                          <button
                            key={n.id}
                            type="button"
                            onClick={async () => {
                              if (!n.is_read) {
                                await api.patch(`/notifications/${n.id}/read`).catch(() => {});
                                setUnreadNotifications((c) => Math.max(0, c - 1));
                              }
                              setNotifOpen(false);
                              if (n.action_url) navigate(n.action_url);
                            }}
                            className={`w-full text-left py-2.5 px-2.5 rounded-lg cursor-pointer transition hover:bg-[#F6F8FC] ${
                              !n.is_read ? 'bg-[#F5F7FF]' : ''
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <p className="text-xs font-bold text-[#11156B]">{n.title}</p>
                              {!n.is_read && <span className="h-2 w-2 rounded-full bg-[#2638A8]" />}
                            </div>
                            <p className="mt-0.5 text-xs text-slate-600">{n.message}</p>
                            <p className="mt-1 text-[10px] text-slate-400">{formatDate(n.created_at, true)}</p>
                          </button>
                        ))
                      )}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* Profile Dropdown */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setNotifOpen(false);
                  setProfileOpen((p) => !p);
                }}
                className="flex items-center gap-2.5 rounded-xl border border-[#E2E7FB] bg-white px-2.5 py-1.5 transition hover:bg-[#F6F8FC] cursor-pointer"
                aria-label="Account menu"
              >
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#EEF2FF] text-xs font-bold text-[#11156B]">
                  {user?.name?.slice(0, 2).toUpperCase()}
                </div>
                <div className="hidden sm:block text-left">
                  <p className="text-xs font-bold text-[#171A35] leading-none">{user?.name}</p>
                  <p className="mt-0.5 text-[11px] text-slate-500 leading-none">{user?.email}</p>
                </div>
                <ChevronDown className="hidden sm:block h-3.5 w-3.5 text-slate-400" />
              </button>

              <AnimatePresence>
                {profileOpen && (
                  <motion.div
                    initial={reduced ? false : { opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={reduced ? undefined : { opacity: 0, y: 6 }}
                    transition={{ duration: 0.15 }}
                    className="absolute right-0 mt-2 w-56 rounded-2xl border border-[#E2E7FB] bg-white p-2 shadow-xl z-40"
                  >
                    <div className="border-b border-[#EDF1FE] px-3 py-2">
                      <p className="text-xs font-bold text-[#11156B] truncate">{user?.name}</p>
                      <p className="text-[11px] text-slate-500 truncate">{user?.role_display_name}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setProfileOpen(false);
                        navigate('/profile');
                      }}
                      className="mt-1 flex w-full items-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-[#F6F8FC] cursor-pointer"
                    >
                      <UserCircle2 className="h-4 w-4 text-[#2638A8]" />
                      Profile & Security
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setProfileOpen(false);
                        handleLogout();
                      }}
                      className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold text-rose-600 hover:bg-rose-50 cursor-pointer"
                    >
                      <LogOut className="h-4 w-4" />
                      Sign Out
                    </button>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>
        </header>

        <main className="flex-1 overflow-y-auto overflow-x-hidden">
          <div className="p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">
            <motion.div
              key={location.pathname}
              initial={reduced ? false : { opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.2 }}
            >
              <Outlet />
            </motion.div>
          </div>
        </main>
      </div>
    </div>
  );
}
