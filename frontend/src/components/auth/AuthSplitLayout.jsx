import { motion, useReducedMotion } from 'framer-motion';
import { BookOpen, Building2, ShieldCheck, Users } from 'lucide-react';
import { PcsLogo } from '../ui/PcsLogo';

const PARTICLES = [
  { top: '12%', left: '14%', size: 10, delay: 0 },
  { top: '28%', left: '78%', size: 14, delay: 1.2 },
  { top: '54%', left: '20%', size: 8, delay: 2.1 },
  { top: '72%', left: '84%', size: 12, delay: 0.7 },
  { top: '86%', left: '42%', size: 9, delay: 1.8 },
  { top: '18%', left: '48%', size: 7, delay: 2.6 },
];

export function AuthSplitLayout({ children, headline, subheadline }) {
  const reduced = useReducedMotion();

  return (
    <div className="min-h-screen grid lg:grid-cols-12 bg-[#F5F7FF]">
      {/* Left Brand & Animated Illustration Panel */}
      <div className="relative hidden lg:flex lg:col-span-6 xl:col-span-6 flex-col justify-between overflow-hidden pcs-gradient-primary p-10 xl:p-14 text-white">
        {/* Subtle geometric shapes */}
        <div className="pointer-events-none absolute -top-24 -left-24 h-80 w-80 rounded-full bg-white/10 blur-2xl pcs-float-slow" />
        <div className="pointer-events-none absolute -bottom-32 -right-24 h-96 w-96 rounded-full bg-[#4F6BED]/35 blur-3xl pcs-float-reverse" />
        <div className="pointer-events-none absolute top-1/3 right-12 h-24 w-24 rotate-12 rounded-2xl border border-white/15 bg-white/5 pcs-float-slow" />
        <div className="pointer-events-none absolute bottom-24 left-12 h-16 w-16 -rotate-12 rounded-xl border border-white/15 bg-white/5 pcs-float-reverse" />

        {/* Floating blue particles */}
        {!reduced &&
          PARTICLES.map((p, idx) => (
            <motion.span
              key={idx}
              className="pointer-events-none absolute rounded-full bg-[#9bb0ff]/55"
              style={{ top: p.top, left: p.left, width: p.size, height: p.size }}
              animate={{ y: [0, -14, 0], opacity: [0.35, 0.85, 0.35] }}
              transition={{ duration: 4.5 + idx * 0.4, repeat: Infinity, delay: p.delay, ease: 'easeInOut' }}
            />
          ))}

        {/* Top Brand Logo */}
        <div className="relative z-10 flex items-center justify-between">
          <div className="inline-flex items-center gap-3 rounded-2xl bg-white/95 px-4 py-2.5 shadow-lg">
            <PcsLogo className="h-9 w-auto" />
          </div>
          <span className="rounded-full border border-white/25 bg-white/10 px-3.5 py-1 text-xs font-semibold tracking-wide text-[#E9EDFF]">
            Pavitha Consultancy Services
          </span>
        </div>

        {/* Center Learning Illustration & Copy */}
        <div className="relative z-10 my-8 space-y-6">
          <motion.div
            initial={reduced ? false : { opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45 }}
            className="space-y-3"
          >
            <h1 className="font-display text-3xl xl:text-4xl font-extrabold leading-tight text-white">
              {headline || 'Enterprise Multi-Company Learning Ecosystem'}
            </h1>
            <p className="max-w-lg text-sm xl:text-base text-[#E9EDFF]/90 leading-relaxed">
              {subheadline ||
                'Empower PCS, partner IT companies, certified trainers, and learners on one unified, tenant-isolated learning platform.'}
            </p>
          </motion.div>

          {/* Animated SVG / Interactive Card Illustration */}
          <motion.div
            initial={reduced ? false : { opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.5, delay: 0.1 }}
            className="rounded-2xl border border-white/20 bg-white/10 p-5 backdrop-blur-md shadow-2xl"
          >
            <div className="grid grid-cols-2 gap-3.5">
              <div className="rounded-xl bg-white/12 p-3.5 border border-white/15">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#E9EDFF]">
                  <Building2 className="h-4 w-4 text-[#9cb0ff]" />
                  Multi-Tenant Isolation
                </div>
                <p className="mt-1.5 text-lg font-bold">PCS + IT Vendors</p>
                <p className="text-[11px] text-white/75">Dedicated company workspaces</p>
              </div>
              <div className="rounded-xl bg-white/12 p-3.5 border border-white/15">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#E9EDFF]">
                  <Users className="h-4 w-4 text-[#9cb0ff]" />
                  PCS Trainer Sharing
                </div>
                <p className="mt-1.5 text-lg font-bold">On-Demand Faculty</p>
                <p className="text-[11px] text-white/75">Cross-company expert dispatch</p>
              </div>
              <div className="rounded-xl bg-white/12 p-3.5 border border-white/15">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#E9EDFF]">
                  <BookOpen className="h-4 w-4 text-[#9cb0ff]" />
                  Structured Cohorts
                </div>
                <p className="mt-1.5 text-lg font-bold">Videos, Quizzes & Labs</p>
                <p className="text-[11px] text-white/75">Verified certificates</p>
              </div>
              <div className="rounded-xl bg-white/12 p-3.5 border border-white/15">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#E9EDFF]">
                  <ShieldCheck className="h-4 w-4 text-[#9cb0ff]" />
                  Sanctum Security
                </div>
                <p className="mt-1.5 text-lg font-bold">4 Role Portals</p>
                <p className="text-[11px] text-white/75">Admin, Vendor, Trainer, Student</p>
              </div>
            </div>
          </motion.div>
        </div>

        {/* Footer */}
        <div className="relative z-10 flex items-center justify-between text-xs text-[#E9EDFF]/80">
          <span>© {new Date().getFullYear()} Pavitha Consultancy Services</span>
          <span>PCS LearnSphere Enterprise LMS</span>
        </div>
      </div>

      {/* Right Form Panel */}
      <div className="lg:col-span-6 xl:col-span-6 flex items-center justify-center p-5 sm:p-8 lg:p-12">
        <div className="w-full max-w-md space-y-6">
          <div className="flex justify-center lg:hidden">
            <PcsLogo className="h-10 w-auto" />
          </div>
          {children}
        </div>
      </div>
    </div>
  );
}
