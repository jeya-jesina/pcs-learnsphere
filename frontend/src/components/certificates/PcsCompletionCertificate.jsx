import { Check, Globe, Mail, MapPin, Share2 } from 'lucide-react';
import pcsIconImg from '../../assets/pcs-icon.png';

const PURPOSES = ['Internship', 'Course', 'Project'];

function formatDisplayDate(dateVal) {
  if (!dateVal) return '—';
  const raw = String(dateVal).trim();
  if (!raw) return '—';
  const parsed = new Date(raw.length === 10 ? `${raw}T00:00:00` : raw);
  if (Number.isNaN(parsed.getTime())) return raw;
  return parsed.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function buildDisplayCertNo(certificateNumber, issuedAt) {
  const code = (certificateNumber || 'PCS001').trim();
  if (code.includes('/')) return code;
  const dt = issuedAt ? new Date(issuedAt) : new Date();
  const validDt = Number.isNaN(dt.getTime()) ? new Date() : dt;
  const year = validDt.getFullYear();
  const month = validDt.getMonth() + 1;
  const startFy = month >= 4 ? year : year - 1;
  const fyLabel = `${String(startFy).slice(-2)}-${String(startFy + 1).slice(-2)}`;
  return `PCS-COC-${fyLabel}/${code}`;
}

function ExcellenceSeal({ className = 'h-20 w-20' }) {
  return (
    <svg viewBox="0 0 110 124" className={className} aria-label="Excellence in Programming Seal">
      {/* Ribbon tails */}
      <polygon points="35,76 26,118 41,109 50,118 52,76" fill="#2638A8" />
      <polygon points="58,76 60,118 69,109 84,118 75,76" fill="#1E2E96" />
      {/* Gold starburst outer rim */}
      <polygon
        points={Array.from({ length: 40 })
          .map((_, i) => {
            const angle = (Math.PI * 2 * i) / 40;
            const r = i % 2 === 0 ? 43 : 37;
            return `${(55 + Math.cos(angle) * r).toFixed(1)},${(49 + Math.sin(angle) * r).toFixed(1)}`;
          })
          .join(' ')}
        fill="#C89B3C"
      />
      {/* Deep navy inner medal */}
      <circle cx="55" cy="49" r="33" fill="#0F1753" />
      <circle cx="55" cy="49" r="28" fill="none" stroke="#E5C77A" strokeWidth="1.2" strokeDasharray="2 1.8" />
      <defs>
        <path id="sealTopArc" d="M 30,49 A 25,25 0 0,1 80,49" />
        <path id="sealBottomArc" d="M 27,50 A 28,28 0 0,0 83,50" />
      </defs>
      <text fill="#E5C77A" fontSize="6.7" fontWeight="800" letterSpacing="0.8">
        <textPath href="#sealTopArc" startOffset="50%" textAnchor="middle">
          EXCELLENCE IN
        </textPath>
      </text>
      <text fill="#E5C77A" fontSize="6.2" fontWeight="800" letterSpacing="0.7">
        <textPath href="#sealBottomArc" startOffset="50%" textAnchor="middle">
          PROGRAMMING
        </textPath>
      </text>
      {/* Center stars & PCS monogram */}
      <text x="55" y="54" textAnchor="middle" fill="#FFFFFF" fontSize="14" fontWeight="900" fontFamily="serif">
        PCS
      </text>
      <circle cx="34" cy="49" r="1.8" fill="#E5C77A" />
      <circle cx="76" cy="49" r="1.8" fill="#E5C77A" />
    </svg>
  );
}

/**
 * Executive landscape A4 PCS Certificate of Completion preview component.
 * Unique navy-and-gold design containing every element from the official PCS sample certificate.
 */
export function PcsCompletionCertificate({ certificate, compact = false, className = '' }) {
  const recipientName = certificate?.recipient_name || certificate?.user?.name || 'Student Name';
  const rawPurpose = String(certificate?.purpose_of_joining || certificate?.user?.purpose_of_joining || 'Course').trim();
  const activePurpose =
    PURPOSES.find((p) => p.toLowerCase() === rawPurpose.toLowerCase()) || 'Course';
  const courseName = certificate?.course_name || certificate?.course?.title || 'Course / Program Name';
  const certDisplayNo =
    certificate?.display_certificate_no ||
    buildDisplayCertNo(certificate?.certificate_number, certificate?.issued_at);
  const fromDate = certificate?.start_date ? formatDisplayDate(certificate.start_date) : 'DD MMM YYYY';
  const toDate = certificate?.end_date
    ? formatDisplayDate(certificate.end_date)
    : certificate?.completion_date
    ? formatDisplayDate(certificate.completion_date)
    : 'DD MMM YYYY';
  const issueDate = certificate?.issued_at ? formatDisplayDate(certificate.issued_at) : 'DD MMM YYYY';
  const isRevoked = String(certificate?.status || '').toLowerCase() === 'revoked';

  return (
    <div
      className={`relative w-full overflow-hidden rounded-xl border-2 border-[#0F1753] bg-[#FDFEFF] text-[#0F1753] shadow-lg select-none aspect-[842/595] ${className}`}
      style={{ containerType: 'inline-size' }}
    >
      {/* Outer solid navy frame trim */}
      <div className="pointer-events-none absolute inset-0 border-[6px] sm:border-[10px] border-[#0F1753]" />

      {/* Unique diagonal executive corner triangles */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute top-0 left-0 h-[16%] w-[12%] bg-[#0F1753]"
        style={{ clipPath: 'polygon(0 0, 100% 0, 0 100%)' }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute bottom-0 right-0 h-[16%] w-[12%] bg-[#0F1753]"
        style={{ clipPath: 'polygon(100% 0, 100% 100%, 0 100%)' }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute bottom-0 left-0 h-[11%] w-[8%] bg-[#2638A8]"
        style={{ clipPath: 'polygon(0 0, 0 100%, 100% 100%)' }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute top-0 right-0 h-[11%] w-[8%] bg-[#2638A8]"
        style={{ clipPath: 'polygon(0 0, 100% 0, 100% 100%)' }}
      />

      {/* Gold accent lines along corners */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute top-0 left-[2%] h-[19%] w-[14%] border-r-[2.5px] border-[#C89B3C]"
        style={{ transform: 'rotate(45deg)', transformOrigin: 'top right', display: 'none' }}
      />

      {/* Double inset gold + navy hairline borders */}
      <div className="pointer-events-none absolute inset-[3.4%] border-[1.8px] border-[#C89B3C]" />
      <div className="pointer-events-none absolute inset-[4.5%] border border-[#0F1753]/80" />

      {/* Subtle corner gold diamonds */}
      <span aria-hidden="true" className="pointer-events-none absolute top-[4.1%] left-[4.1%] h-2 w-2 -translate-x-1/2 -translate-y-1/2 rotate-45 bg-[#C89B3C]" />
      <span aria-hidden="true" className="pointer-events-none absolute top-[4.1%] right-[4.1%] h-2 w-2 translate-x-1/2 -translate-y-1/2 rotate-45 bg-[#C89B3C]" />
      <span aria-hidden="true" className="pointer-events-none absolute bottom-[4.1%] left-[4.1%] h-2 w-2 -translate-x-1/2 translate-y-1/2 rotate-45 bg-[#C89B3C]" />
      <span aria-hidden="true" className="pointer-events-none absolute bottom-[4.1%] right-[4.1%] h-2 w-2 translate-x-1/2 translate-y-1/2 rotate-45 bg-[#C89B3C]" />

      {/* Center watermark emblem */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 flex items-center justify-center opacity-[0.045]"
      >
        <div className="flex h-[46%] aspect-square items-center justify-center rounded-full border-[14px] border-[#0F1753]">
          <span className="font-display font-black tracking-tight text-[#0F1753]" style={{ fontSize: '10cqw' }}>
            PCS
          </span>
        </div>
      </div>

      {/* Main Content Layout */}
      <div className="relative z-10 flex h-full flex-col justify-between px-[7%] py-[5.2%]">
        {/* Header Band */}
        <div className="flex items-center justify-between border-b border-[#E2E7FB] bg-[#F6F8FE]/90 px-[3%] py-[1.6%] rounded-t-md">
          <div className="flex items-center gap-[1.8cqw] min-w-0">
            <img
              src={pcsIconImg}
              alt="PCS Logo"
              className="h-[6.2cqw] w-[6.2cqw] object-contain shrink-0"
            />
            <div className="min-w-0 leading-none">
              <p className="font-display font-black tracking-tight text-[#0F1753]" style={{ fontSize: '3.2cqw' }}>
                PCS
              </p>
              <p className="mt-[0.3cqw] font-semibold text-[#2638A8] tracking-wide" style={{ fontSize: '1.1cqw' }}>
                Progress. Connect. Succeed.
              </p>
            </div>
          </div>

          <ExcellenceSeal className="h-[8.8cqw] w-[7.8cqw] shrink-0" />
        </div>

        {/* Center Body */}
        <div className="flex flex-1 flex-col items-center justify-center text-center py-[1.4cqw]">
          {/* Title */}
          <h2
            className="font-serif font-bold tracking-[0.08em] text-[#0F1753] leading-none"
            style={{ fontSize: '4.7cqw' }}
          >
            CERTIFICATE
          </h2>
          <p
            className="mt-[0.55cqw] font-display font-bold tracking-[0.38em] text-[#C89B3C] leading-none"
            style={{ fontSize: '1.55cqw' }}
          >
            OF COMPLETION
          </p>

          {/* Gold divider with center diamond */}
          <div className="my-[1.05cqw] flex w-[34%] items-center gap-2">
            <div className="h-[1.5px] flex-1 bg-[#C89B3C]" />
            <span className="h-[0.9cqw] w-[0.9cqw] rotate-45 bg-[#C89B3C]" />
            <div className="h-[1.5px] flex-1 bg-[#C89B3C]" />
          </div>

          {/* Certificate No Pill */}
          <div
            className="inline-flex items-center rounded-full border border-[#2638A8]/60 bg-[#EEF2FF] px-[2.1cqw] py-[0.45cqw] font-mono font-bold text-[#0F1753]"
            style={{ fontSize: '1.12cqw' }}
          >
            Certificate No: {certDisplayNo}
          </div>

          {/* Gold Ribbon Banner */}
          <div className="relative mt-[1.35cqw] inline-flex items-center justify-center">
            <span
              aria-hidden="true"
              className="absolute -left-[2.2cqw] top-[0.3cqw] h-full w-[2.6cqw] bg-[#A87D23]"
              style={{ clipPath: 'polygon(0 0, 100% 0, 100% 100%, 0 100%, 42% 50%)' }}
            />
            <span
              aria-hidden="true"
              className="absolute -right-[2.2cqw] top-[0.3cqw] h-full w-[2.6cqw] bg-[#A87D23]"
              style={{ clipPath: 'polygon(0 0, 100% 0, 58% 50%, 100% 100%, 0 100%)' }}
            />
            <div
              className="relative z-10 rounded-[3px] bg-gradient-to-r from-[#B98B2B] via-[#D4A94A] to-[#B98B2B] px-[3.6cqw] py-[0.55cqw] font-display font-bold text-white shadow-sm"
              style={{ fontSize: '1.35cqw' }}
            >
              This Certificate is Proudly Presented to
            </div>
          </div>

          {/* Recipient Name */}
          <div className="mt-[1.45cqw] w-[62%] border-b-[1.5px] border-[#C89B3C] pb-[0.35cqw]">
            <p
              className="truncate font-serif font-bold italic text-[#0F1753] leading-tight"
              style={{ fontSize: recipientName.length > 30 ? '2.4cqw' : '3.35cqw' }}
            >
              {recipientName}
            </p>
          </div>

          {/* For successfully completing */}
          <p className="mt-[1.1cqw] font-medium text-slate-600" style={{ fontSize: '1.28cqw' }}>
            for successfully completing the
          </p>

          {/* Purpose Checkboxes: INTERNSHIP / COURSE / PROJECT */}
          <div className="mt-[0.95cqw] flex items-center justify-center gap-[2.2cqw]">
            {PURPOSES.map((purpose) => {
              const isSelected = activePurpose === purpose;
              return (
                <div
                  key={purpose}
                  className={`inline-flex items-center gap-[0.8cqw] rounded-md border px-[1.55cqw] py-[0.45cqw] font-display font-extrabold tracking-wider transition ${
                    isSelected
                      ? 'border-[#C89B3C] bg-[#0F1753] text-white shadow-sm'
                      : 'border-[#C7D2FE] bg-white text-slate-500'
                  }`}
                  style={{ fontSize: '1.18cqw' }}
                >
                  <span
                    className={`flex h-[1.5cqw] w-[1.5cqw] items-center justify-center rounded-[3px] border ${
                      isSelected
                        ? 'border-[#C89B3C] bg-[#C89B3C] text-[#0F1753]'
                        : 'border-slate-400 bg-white'
                    }`}
                  >
                    {isSelected && <Check className="h-[1.1cqw] w-[1.1cqw] stroke-[3.5]" />}
                  </span>
                  {purpose.toUpperCase()}
                </div>
              );
            })}
          </div>

          {/* Course / Internship Name */}
          <div className="mt-[1.25cqw] flex w-[76%] items-baseline gap-[1.1cqw]">
            <span className="shrink-0 font-medium text-slate-600" style={{ fontSize: '1.3cqw' }}>
              on
            </span>
            <p
              className="flex-1 truncate border-b border-[#C7D2FE] pb-[0.25cqw] text-center font-display font-extrabold text-[#2638A8]"
              style={{ fontSize: courseName.length > 44 ? '1.4cqw' : '1.8cqw' }}
            >
              {courseName}
            </p>
          </div>

          {/* From / To Dates */}
          <div className="mt-[0.95cqw] flex w-[62%] items-baseline justify-center gap-[1.2cqw]">
            <span className="font-medium text-slate-600" style={{ fontSize: '1.22cqw' }}>
              from
            </span>
            <span
              className="min-w-[14cqw] border-b border-[#C7D2FE] pb-[0.2cqw] text-center font-display font-bold text-[#0F1753]"
              style={{ fontSize: '1.3cqw' }}
            >
              {fromDate}
            </span>
            <span className="font-medium text-slate-600" style={{ fontSize: '1.22cqw' }}>
              to
            </span>
            <span
              className="min-w-[14cqw] border-b border-[#C7D2FE] pb-[0.2cqw] text-center font-display font-bold text-[#0F1753]"
              style={{ fontSize: '1.3cqw' }}
            >
              {toDate}
            </span>
          </div>

          {/* Sample Closing Paragraph */}
          <p
            className="mt-[1.25cqw] max-w-[78%] text-center font-medium leading-[1.45] text-slate-700"
            style={{ fontSize: '1.12cqw' }}
          >
            During the session the performance of the candidate was found to be good.
            <br />
            We congratulate them on this accomplishment and wish them continued success in their future endeavors.
          </p>
        </div>

        {/* Footer Band */}
        <div className="grid grid-cols-12 items-end gap-2 pt-[0.5cqw]">
          {/* Date Of Issue */}
          <div className="col-span-3 text-center">
            <p className="font-display font-bold text-[#0F1753]" style={{ fontSize: '1.22cqw' }}>
              {issueDate}
            </p>
            <div className="mx-auto my-[0.3cqw] h-[1.2px] w-[82%] bg-[#C89B3C]" />
            <p className="font-semibold text-slate-600" style={{ fontSize: '1.0cqw' }}>
              Date Of Issue
            </p>
          </div>

          {/* Sample Contact Details */}
          {!compact ? (
            <div className="col-span-6 flex flex-col items-center justify-center gap-[0.3cqw] text-center">
              <div className="flex flex-wrap items-center justify-center gap-x-[1.6cqw] gap-y-[0.2cqw] text-[#2638A8]" style={{ fontSize: '0.88cqw' }}>
                <span className="inline-flex items-center gap-[0.4cqw] font-bold">
                  <MapPin className="h-[1.0cqw] w-[1.0cqw] text-[#C89B3C]" /> Surandai
                </span>
                <span className="inline-flex items-center gap-[0.4cqw] font-bold">
                  <Mail className="h-[1.0cqw] w-[1.0cqw] text-[#C89B3C]" /> contact@pcstech.in
                </span>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-x-[1.6cqw] text-slate-500" style={{ fontSize: '0.84cqw' }}>
                <span className="inline-flex items-center gap-[0.4cqw]">
                  <Globe className="h-[0.95cqw] w-[0.95cqw] text-[#C89B3C]" /> www.pcstech.in
                </span>
                <span className="inline-flex items-center gap-[0.4cqw]">
                  <Share2 className="h-[0.95cqw] w-[0.95cqw] text-[#C89B3C]" /> /pcstechsurandai
                </span>
              </div>
            </div>
          ) : (
            <div className="col-span-6 text-center text-slate-500" style={{ fontSize: '0.85cqw' }}>
              Surandai · contact@pcstech.in · www.pcstech.in
            </div>
          )}

          {/* Authorized Signatory */}
          <div className="col-span-3 text-center">
            <p className="font-serif font-bold italic text-[#0F1753]" style={{ fontSize: '1.22cqw' }}>
              PCS Software Solutions
            </p>
            <div className="mx-auto my-[0.3cqw] h-[1.2px] w-[85%] bg-[#C89B3C]" />
            <p className="font-semibold text-slate-600" style={{ fontSize: '1.0cqw' }}>
              Authorized Signatory
            </p>
          </div>
        </div>
      </div>

      {/* Optional Revoked Stamp */}
      {isRevoked && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-white/30">
          <div
            className="rotate-[-12deg] rounded-lg border-[4px] border-rose-600 bg-white/90 px-[4cqw] py-[1cqw] font-display font-black tracking-[0.2em] text-rose-600 shadow-lg"
            style={{ fontSize: '4.2cqw' }}
          >
            REVOKED
          </div>
        </div>
      )}
    </div>
  );
}
