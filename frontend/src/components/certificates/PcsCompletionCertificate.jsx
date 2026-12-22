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

function buildDisplayCertNo(certificateNumber) {
  const code = (certificateNumber || 'PCS001').trim();
  return code;
}

/**
 * Low-poly ice-blue geometric faceted background matching reference image.
 */
function LowPolyBackdrop() {
  return (
    <svg
      viewBox="0 0 842 595"
      preserveAspectRatio="none"
      className="pointer-events-none absolute inset-0 h-full w-full"
      aria-hidden="true"
    >
      <rect width="842" height="595" fill="#F3F7FD" />
      <polygon points="0,0 240,0 130,120" fill="#E3EDF9" />
      <polygon points="240,0 480,0 370,130" fill="#DCE8F7" />
      <polygon points="480,0 680,0 590,110" fill="#EBF2FC" />
      <polygon points="680,0 842,0 842,160 660,120" fill="#DCE9F8" />
      <polygon points="660,120 842,160 760,290" fill="#E8F1FC" />
      <polygon points="0,120 130,120 0,340" fill="#E5EFFB" />
      <polygon points="0,340 160,460 0,595" fill="#DCE8F8" />
      <polygon points="0,595 160,460 280,595" fill="#E8F1FC" />
      <polygon points="280,595 450,490 560,595" fill="#DCE8F7" />
      <polygon points="560,595 720,460 842,595" fill="#E3EDF9" />
      <polygon points="720,460 842,300 842,595" fill="#DBE7F7" />
    </svg>
  );
}

/**
 * Floating 3-triangle geometric cluster matching reference image side accents.
 */
function SideTriangleCluster({ side = 'left' }) {
  const isLeft = side === 'left';
  return (
    <svg
      viewBox="0 0 110 120"
      className={`pointer-events-none absolute top-1/2 -translate-y-1/2 w-[10.8%] ${
        isLeft ? 'left-[3.6%]' : 'right-[3.6%] -scale-x-100'
      }`}
      aria-hidden="true"
    >
      {/* Large central deep navy triangle */}
      <polygon points="46,24 98,60 46,96" fill="#060E4E" />
      {/* Left sky-blue triangle */}
      <polygon points="4,64 44,44 44,86" fill="#3B8AC4" />
      {/* Top royal-blue mini triangle */}
      <polygon points="66,26 106,10 98,48" fill="#0E2C75" />
      {/* Bottom ice-blue triangle */}
      <polygon points="60,94 98,74 96,112" fill="#4B93C6" />
    </svg>
  );
}

/**
 * PCS Certificate of Completion matching the uploaded geometric blue & white reference design,
 * with graceful cursive script font, PCS circular emblem watermark, and 100% preserved content.
 */
export function PcsCompletionCertificate({ certificate, compact = false, className = '' }) {
  const recipientName = certificate?.recipient_name || certificate?.user?.name || 'Student Name';
  const rawPurpose = String(certificate?.purpose_of_joining || certificate?.user?.purpose_of_joining || 'Course').trim();
  const activePurpose =
    PURPOSES.find((p) => p.toLowerCase() === rawPurpose.toLowerCase()) || 'Course';

  const categoryName = certificate?.course?.category?.name;
  const storedCourseName = String(certificate?.course_name || '').trim();
  const moduleTitle = String(certificate?.course?.title || '').trim();
  const courseName =
    categoryName && (!storedCourseName || storedCourseName === moduleTitle)
      ? categoryName
      : storedCourseName || categoryName || moduleTitle || 'Course / Program Name';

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
      className={`relative w-full overflow-hidden rounded-xl border border-[#CBD5E1]/70 bg-[#F3F7FD] text-[#060E4E] shadow-lg select-none aspect-[842/595] ${className}`}
      style={{ containerType: 'inline-size' }}
    >
      {/* Low-Poly Ice-Blue Background */}
      <LowPolyBackdrop />

      {/* Top-Left Bold Angled Deep Navy Corner Block */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute top-0 left-0 h-[44%] w-[49%] bg-[#060E4E]"
        style={{ clipPath: 'polygon(0 0, 100% 0, 88% 18%, 12% 18%, 12% 76%, 0 98%)' }}
      />

      {/* Bottom-Right Bold Angled Deep Navy Corner Block */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute bottom-0 right-0 h-[44%] w-[49%] bg-[#060E4E]"
        style={{ clipPath: 'polygon(100% 100%, 0 100%, 12% 82%, 88% 82%, 88% 24%, 100% 2%)' }}
      />

      {/* Floating Pure White Inner Card Canvas */}
      <div className="absolute inset-[7.5%_6.2%] rounded-[4px] bg-white/95 shadow-[0_6px_28px_rgba(6,14,78,0.06)] overflow-hidden">
        {/* Subtle floating blue rounded-square outlines (matching reference texture) */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-[21%] left-[41%] h-[13%] aspect-square rounded-[14px] border-[2.5px] border-[#93C5FD]/35"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-[24%] right-[19%] h-[17%] aspect-square rounded-[18px] border-[2.5px] border-[#93C5FD]/30"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute bottom-[26%] left-[21%] h-[12%] aspect-square rounded-[12px] border-[2.5px] border-[#93C5FD]/30"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute bottom-[12%] left-[31%] h-[13%] aspect-square rounded-[14px] border-[2.5px] border-[#93C5FD]/35"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute bottom-[22%] right-[33%] h-[16%] aspect-square rounded-[16px] border-[2.5px] border-[#93C5FD]/25"
        />

        {/* Centered Circular PCS Logo Watermark */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 flex items-center justify-center opacity-[0.06]"
        >
          <img src={pcsIconImg} alt="" className="h-[58%] aspect-square object-contain" />
        </div>
      </div>

      {/* Left & Right Geometric Triangle Clusters */}
      <SideTriangleCluster side="left" />
      <SideTriangleCluster side="right" />

      {/* Main Content */}
      <div className="relative z-10 flex h-full flex-col justify-between px-[10%] pt-[9.5%] pb-[9.2%]">
        {/* Top Row: PCS Logo (left) & Certificate No (right) */}
        <div className="flex flex-col items-center text-center">
          <div className="flex w-full items-center justify-between gap-2">
            {/* Top-Left: PCS Logo */}
            <div className="inline-flex items-center gap-[0.9cqw] shrink-0">
              <img
                src={pcsIconImg}
                alt="PCS Logo"
                className="h-[3.8cqw] w-[3.8cqw] object-contain shrink-0"
              />
              <div className="text-left leading-none">
                <p
                  className="font-extrabold tracking-[0.07em] text-[#060E4E]"
                  style={{ fontSize: '1.35cqw', fontFamily: "'Plus Jakarta Sans', Inter, sans-serif" }}
                >
                  PCS SOFTWARE SOLUTIONS
                </p>
                <p
                  className="mt-[0.16cqw] font-semibold tracking-[0.05em] text-[#1E56A0]"
                  style={{ fontSize: '0.72cqw', fontFamily: "'Inter', sans-serif" }}
                >
                  Progress. Connect. Succeed.
                </p>
              </div>
            </div>

            {/* Top-Right: Certificate No */}
            <div
              className="inline-flex items-center rounded-full border border-[#BFDBFE] bg-[#EFF6FF] px-[1.5cqw] py-[0.32cqw] font-semibold text-[#060E4E] shrink-0"
              style={{ fontSize: '0.88cqw', fontFamily: "'Inter', monospace" }}
            >
              Certificate No:&nbsp;<span className="font-bold text-[#1E56A0]">{certDisplayNo}</span>
            </div>
          </div>

          <h2
            className="mt-[1.6cqw] font-extrabold tracking-[0.1em] text-[#060E4E] leading-none"
            style={{ fontSize: '4.7cqw', fontFamily: "'Plus Jakarta Sans', Inter, sans-serif" }}
          >
            CERTIFICATE
          </h2>
          <p
            className="mt-[0.45cqw] font-bold tracking-[0.26em] text-[#1E56A0] leading-none"
            style={{ fontSize: '1.32cqw', fontFamily: "'Plus Jakarta Sans', Inter, sans-serif" }}
          >
            OF COMPLETION
          </p>

          <p
            className="mt-[1.05cqw] font-bold uppercase tracking-[0.14em] text-[#0F172A]"
            style={{ fontSize: '1.32cqw', fontFamily: "'Plus Jakarta Sans', Inter, sans-serif" }}
          >
            This Certificate is Proudly Presented to
          </p>
        </div>

        {/* Center Body: Cursive Recipient Name + Purpose + Course + Dates + Statement */}
        <div className="flex flex-1 flex-col items-center justify-center text-center py-[0.4cqw]">
          {/* Large Graceful Cursive Recipient Name */}
          <div className="w-[74%] border-b-[2px] border-[#060E4E] pb-[0.12cqw]">
            <p
              className="truncate text-[#060E4E] leading-[1.16]"
              style={{
                fontSize: recipientName.length > 24 ? '4.5cqw' : '5.9cqw',
                fontFamily: "'Great Vibes', 'Cormorant Garamond', Georgia, cursive",
              }}
            >
              {recipientName}
            </p>
          </div>

          {/* for successfully completing the */}
          <p
            className="mt-[0.95cqw] font-medium text-[#334155]"
            style={{ fontSize: '1.14cqw', fontFamily: "'Inter', sans-serif" }}
          >
            for successfully completing the
          </p>

          {/* Purpose Checkboxes: INTERNSHIP / COURSE / PROJECT */}
          <div className="mt-[0.65cqw] flex items-center justify-center gap-[1.8cqw]">
            {PURPOSES.map((purpose) => {
              const isSelected = activePurpose === purpose;
              return (
                <div
                  key={purpose}
                  className={`inline-flex items-center gap-[0.65cqw] rounded-md border px-[1.35cqw] py-[0.34cqw] font-bold tracking-[0.08em] ${
                    isSelected
                      ? 'border-[#060E4E] bg-[#060E4E] text-white shadow-sm'
                      : 'border-[#CBD5E1] bg-white text-[#475569]'
                  }`}
                  style={{ fontSize: '1.0cqw', fontFamily: "'Plus Jakarta Sans', Inter, sans-serif" }}
                >
                  <span
                    className={`flex h-[1.28cqw] w-[1.28cqw] items-center justify-center rounded-[3px] border ${
                      isSelected
                        ? 'border-white bg-white text-[#060E4E]'
                        : 'border-[#94A3B8] bg-white'
                    }`}
                  >
                    {isSelected && <Check className="h-[0.95cqw] w-[0.95cqw] stroke-[3.5]" />}
                  </span>
                  {purpose.toUpperCase()}
                </div>
              );
            })}
          </div>

          {/* Course Name */}
          <p
            className="mt-[0.88cqw] font-extrabold uppercase tracking-[0.05em] text-[#060E4E]"
            style={{
              fontSize: courseName.length > 42 ? '1.3cqw' : '1.68cqw',
              fontFamily: "'Plus Jakarta Sans', Inter, sans-serif",
            }}
          >
            on {courseName}
          </p>

          {/* From - To Dates */}
          <p
            className="mt-[0.35cqw] font-medium text-[#334155]"
            style={{ fontSize: '1.14cqw', fontFamily: "'Inter', sans-serif" }}
          >
            from <span className="font-bold text-[#060E4E]">{fromDate}</span> to{' '}
            <span className="font-bold text-[#060E4E]">{toDate}</span>
          </p>

          {/* Verbatim Closing Paragraph */}
          <p
            className="mt-[0.75cqw] max-w-[82%] text-center font-normal leading-[1.45] text-[#475569]"
            style={{ fontSize: '0.98cqw', fontFamily: "'Inter', sans-serif" }}
          >
            During the session the performance of the candidate was found to be good.
            <br />
            We congratulate them on this accomplishment and wish them continued success in their future endeavors.
          </p>
        </div>

        {/* Bottom Dual Signature Row (matching reference symmetry!) */}
        <div className="space-y-[0.9cqw]">
          <div className="grid grid-cols-2 items-end gap-[12%] px-[4%]">
            {/* Left: Date Of Issue */}
            <div className="text-center">
              <p
                className="text-[#060E4E] leading-tight"
                style={{
                  fontSize: '2.5cqw',
                  fontFamily: "'Great Vibes', 'Cormorant Garamond', Georgia, cursive",
                }}
              >
                {issueDate}
              </p>
              <div className="mx-auto my-[0.28cqw] h-[1.2px] w-[82%] bg-[#060E4E]" />
              <p
                className="font-bold text-[#060E4E]"
                style={{ fontSize: '1.05cqw', fontFamily: "'Plus Jakarta Sans', Inter, sans-serif" }}
              >
                Date Of Issue
              </p>
            </div>

            {/* Right: Authorized Signatory (blank space above line for seal & signature) */}
            <div className="text-center">
              <div className="h-[3.2cqw]" aria-hidden="true" />
              <div className="mx-auto my-[0.28cqw] h-[1.2px] w-[82%] bg-[#060E4E]" />
              <p
                className="font-bold text-[#060E4E]"
                style={{ fontSize: '1.05cqw', fontFamily: "'Plus Jakarta Sans', Inter, sans-serif" }}
              >
                Authorized Signatory
              </p>
            </div>
          </div>

          {/* Subtle Contact Strip */}
          <div
            className="flex flex-wrap items-center justify-center gap-x-[1.6cqw] text-[#475569]"
            style={{ fontSize: compact ? '0.76cqw' : '0.82cqw', fontFamily: "'Inter', sans-serif" }}
          >
            <span className="inline-flex items-center gap-[0.3cqw]">
              <MapPin className="h-[0.9cqw] w-[0.9cqw] text-[#1E56A0]" /> Surandai
            </span>
            <span className="inline-flex items-center gap-[0.3cqw]">
              <Mail className="h-[0.9cqw] w-[0.9cqw] text-[#1E56A0]" /> contact@pcstech.in
            </span>
            <span className="inline-flex items-center gap-[0.3cqw]">
              <Globe className="h-[0.9cqw] w-[0.9cqw] text-[#1E56A0]" /> www.pcstech.in
            </span>
            {!compact && (
              <span className="inline-flex items-center gap-[0.3cqw]">
                <Share2 className="h-[0.9cqw] w-[0.9cqw] text-[#1E56A0]" /> /pcstechsurandai
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Revoked Stamp */}
      {isRevoked && (
        <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center bg-white/30">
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
