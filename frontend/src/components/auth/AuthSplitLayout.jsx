import { motion, useReducedMotion } from 'framer-motion';
import { Award, BookOpen, GraduationCap } from 'lucide-react';
import { PcsLogo } from '../ui/PcsLogo';

const HIGHLIGHTS = [
  {
    icon: GraduationCap,
    title: 'Professional Learning Environment',
    description: 'Dedicated tenant-isolated workspaces for teams and learners.',
  },
  {
    icon: BookOpen,
    title: 'Expert Trainers & Structured Courses',
    description: 'Guided modules, live sessions, and practical tasks.',
  },
  {
    icon: Award,
    title: 'Skill Development & Certifications',
    description: 'Track measurable progress and earn verified completion credentials.',
  },
];

export function AuthSplitLayout({ children, headline, subheadline, maxWidthClass = 'max-w-[440px]' }) {
  const reduced = useReducedMotion();

  return (
    <div className="min-h-screen grid grid-cols-1 lg:grid-cols-2 bg-[#F5F7FC] overflow-x-hidden">
      {/* Left Branding Section (50% on Desktop) */}
      <aside className="relative hidden lg:flex flex-col justify-between bg-[#0B1F4D] bg-gradient-to-b from-[#0B1F4D] to-[#071633] p-10 xl:p-14 text-white">
        {/* Subtle architectural border accent */}
        <div className="pointer-events-none absolute inset-y-0 right-0 w-px bg-white/10" />

        {/* Top PCS Logo & Organization Label */}
        <div className="flex items-center justify-between gap-4">
          <div className="inline-flex items-center rounded-xl bg-white px-4 py-2.5 shadow-sm">
            <PcsLogo className="h-9 w-auto" />
          </div>
          <span className="text-xs font-medium tracking-wide text-slate-300">
            Pavitha Consultancy Services
          </span>
        </div>

        {/* Center Headline, Description & 3 Clean Feature Highlights */}
        <motion.div
          initial={reduced ? false : { opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35, ease: 'easeOut' }}
          className="my-auto max-w-lg space-y-8 py-8"
        >
          <div className="space-y-3">
            <p className="text-xs font-semibold uppercase tracking-widest text-blue-200/80">
              PCS LearnSphere
            </p>
            <h1 className="font-display text-4xl xl:text-[42px] font-bold tracking-tight leading-tight text-white">
              {headline || 'Learn. Grow. Achieve.'}
            </h1>
            <p className="text-sm xl:text-base text-slate-300 leading-relaxed">
              {subheadline ||
                'A unified corporate Learning Management System by Pavitha Consultancy Services for organizations, trainers, and learners.'}
            </p>
          </div>

          <div className="space-y-4 border-t border-white/10 pt-7">
            {HIGHLIGHTS.map((item) => {
              const Icon = item.icon;
              return (
                <div key={item.title} className="flex items-start gap-3.5">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/15 bg-white/5 text-blue-200">
                    <Icon className="h-5 w-5" strokeWidth={1.75} />
                  </div>
                  <div>
                    <h2 className="text-sm font-semibold text-white">{item.title}</h2>
                    <p className="mt-0.5 text-xs text-slate-300 leading-relaxed">{item.description}</p>
                  </div>
                </div>
              );
            })}
          </div>
        </motion.div>

        {/* Minimal Footer */}
        <div className="flex items-center justify-between border-t border-white/10 pt-5 text-xs text-slate-400">
          <span>© 2026 Pavitha Consultancy Services</span>
          <span>Enterprise Learning Platform</span>
        </div>
      </aside>

      {/* Right Login / Auth Form Section (50% on Desktop) */}
      <main className="flex min-h-screen items-center justify-center bg-white lg:bg-[#F5F7FC] px-4 py-8 sm:px-8 lg:px-12">
        <div className={`w-full ${maxWidthClass} space-y-6`}>
          {/* Compact Mobile Logo Header */}
          <div className="flex flex-col items-center text-center lg:hidden">
            <div className="inline-flex items-center rounded-xl border border-[#E2E8F0] bg-white px-4 py-2.5 shadow-xs">
              <PcsLogo className="h-8 w-auto" />
            </div>
            <p className="mt-2 text-xs font-medium text-slate-500">
              Pavitha Consultancy Services · PCS LearnSphere
            </p>
          </div>

          {children}
        </div>
      </main>
    </div>
  );
}
