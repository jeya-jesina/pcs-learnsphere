import { Check, Globe, Mail, MapPin, Share2 } from 'lucide-react';
import pcsIconImg from '../../assets/pcs-icon.png';
import pcsCertLogoImg from '../../assets/pcs-cert-logo.png';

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
  return (certificateNumber || 'PCS001').trim();
}

/**
 * Refined geometric faceted outer backdrop strictly in soft PCS Navy tints & white.
 */
function OuterBackdrop() {
  return (
    <svg
      viewBox="0 0 842 595"
      preserveAspectRatio="none"
      className="pointer-events-none absolute inset-0 h-full w-full"
      aria-hidden="true"
    >
      {/* Clean cool navy-alabaster base */}
      <rect width="842" height="595" fill="#F4F6FB" />

      {/* Soft geometric facets */}
      <polygon points="0,0 260,0 140,120" fill="#E9ECF5" />
      <polygon points="260,0 520,0 410,120" fill="#E1E5F2" />
      <polygon points="520,0 710,0 620,105" fill="#EEF0F8" />
      <polygon points="710,0 842,0 842,175 680,115" fill="#E3E7F3" />
      <polygon points="680,115 842,175 765,305" fill="#ECEFF7" />
      <polygon points="0,120 140,120 0,340" fill="#ECEFF7" />
      <polygon points="0,340 155,470 0,595" fill="#E1E5F2" />
      <polygon points="0,595 155,470 295,595" fill="#EEF0F8" />
      <polygon points="295,595 455,490 570,595" fill="#E3E7F3" />
      <polygon points="570,595 725,465 842,595" fill="#E9ECF5" />
      <polygon points="725,465 842,300 842,595" fill="#DDE2F0" />

      {/* Secondary soft-navy diagonal accent ribbons tucked alongside outer blocks */}
      <polygon points="380,0 422,0 378,40 336,40" fill="#C4C9E0" />
      <polygon points="0,268 44,218 44,260 0,310" fill="#C4C9E0" />
      <polygon points="462,595 420,595 464,555 506,555" fill="#C4C9E0" />
      <polygon points="842,327 798,377 798,335 842,285" fill="#C4C9E0" />

      {/* Top-left bold angled deep navy corner L-block (flush with white card x=44..798, y=40..555) */}
      <polygon points="0,0 380,0 336,40 44,40 44,218 0,268" fill="#0B1152" />

      {/* Bottom-right bold angled deep navy corner L-block (exact 180° symmetry) */}
      <polygon points="842,595 462,595 506,555 798,555 798,377 842,327" fill="#0B1152" />
    </svg>
  );
}

/**
 * Rich symmetrical Navy side flank ornaments filling the left & right whitespace inside the white card,
 * strictly outside the center content rail so text stays crisp and uncluttered.
 */
function InnerFlankOrnaments() {
  return (
    <svg
      viewBox="0 0 754 515"
      preserveAspectRatio="none"
      className="pointer-events-none absolute inset-0 h-full w-full"
      aria-hidden="true"
    >
      {/* Delicate corner geometric echo triangles at top-right & bottom-left inner corners */}
      <polygon points="754,0 648,0 754,106" fill="#0B1152" fillOpacity="0.035" />
      <polygon points="754,0 688,0 754,66" fill="#0B1152" fillOpacity="0.04" />
      <polygon points="0,515 106,515 0,409" fill="#0B1152" fillOpacity="0.035" />
      <polygon points="0,515 66,515 0,449" fill="#0B1152" fillOpacity="0.04" />

      {/* Soft diagonal lattice lines framing top-left / bottom-right corners */}
      <line x1="12" y1="92" x2="92" y2="12" stroke="#0B1152" strokeOpacity="0.06" strokeWidth="1" />
      <line x1="12" y1="114" x2="114" y2="12" stroke="#0B1152" strokeOpacity="0.045" strokeWidth="0.8" />
      <line x1="640" y1="503" x2="742" y2="401" stroke="#0B1152" strokeOpacity="0.045" strokeWidth="0.8" />
      <line x1="662" y1="503" x2="742" y2="423" stroke="#0B1152" strokeOpacity="0.06" strokeWidth="1" />

      {/* LEFT SIDE DECORATIVE PILLAR (x=38 center, completely left of content rail) */}
      {/* Upper vertical tapering stem & diamond */}
      <line x1="38" y1="108" x2="38" y2="196" stroke="#0B1152" strokeOpacity="0.22" strokeWidth="1.1" />
      <line x1="43" y1="128" x2="43" y2="188" stroke="#0B1152" strokeOpacity="0.11" strokeWidth="0.7" />
      <polygon points="38,94 44,102 38,110 32,102" fill="#0B1152" fillOpacity="0.28" />
      <polygon points="38,196 42.5,202 38,208 33.5,202" fill="#0B1152" fillOpacity="0.65" />
      {/* Subtle diamond outline framing the middle flank chevron */}
      <polygon points="38,214 66,257.5 38,301 10,257.5" fill="none" stroke="#0B1152" strokeOpacity="0.14" strokeWidth="1" />
      <polygon points="38,223 58,257.5 38,292 18,257.5" fill="#0B1152" fillOpacity="0.03" />
      {/* Lower vertical tapering stem & diamond */}
      <polygon points="38,307 42.5,313 38,319 33.5,313" fill="#0B1152" fillOpacity="0.65" />
      <line x1="38" y1="319" x2="38" y2="407" stroke="#0B1152" strokeOpacity="0.22" strokeWidth="1.1" />
      <line x1="43" y1="327" x2="43" y2="387" stroke="#0B1152" strokeOpacity="0.11" strokeWidth="0.7" />
      <polygon points="38,405 44,413 38,421 32,413" fill="#0B1152" fillOpacity="0.28" />
      {/* Delicate horizontal micro-wings on left flank */}
      <line x1="19" y1="152" x2="32" y2="152" stroke="#0B1152" strokeOpacity="0.18" strokeWidth="0.8" />
      <line x1="19" y1="363" x2="32" y2="363" stroke="#0B1152" strokeOpacity="0.18" strokeWidth="0.8" />
      <circle cx="38" cy="152" r="2.2" fill="#0B1152" fillOpacity="0.32" />
      <circle cx="38" cy="363" r="2.2" fill="#0B1152" fillOpacity="0.32" />

      {/* Subtle layered side arcs on left empty margin */}
      <path d="M 12 186 Q 74 257.5 12 329" fill="none" stroke="#0B1152" strokeOpacity="0.075" strokeWidth="1.1" />
      <path d="M 12 162 Q 92 257.5 12 353" fill="none" stroke="#0B1152" strokeOpacity="0.045" strokeWidth="0.9" />

      {/* RIGHT SIDE DECORATIVE PILLAR (exact mirror at x=716 center) */}
      <line x1="716" y1="108" x2="716" y2="196" stroke="#0B1152" strokeOpacity="0.22" strokeWidth="1.1" />
      <line x1="711" y1="128" x2="711" y2="188" stroke="#0B1152" strokeOpacity="0.11" strokeWidth="0.7" />
      <polygon points="716,94 722,102 716,110 710,102" fill="#0B1152" fillOpacity="0.28" />
      <polygon points="716,196 720.5,202 716,208 711.5,202" fill="#0B1152" fillOpacity="0.65" />
      <polygon points="716,214 744,257.5 716,301 688,257.5" fill="none" stroke="#0B1152" strokeOpacity="0.14" strokeWidth="1" />
      <polygon points="716,223 736,257.5 716,292 696,257.5" fill="#0B1152" fillOpacity="0.03" />
      <polygon points="716,307 720.5,313 716,319 711.5,313" fill="#0B1152" fillOpacity="0.65" />
      <line x1="716" y1="319" x2="716" y2="407" stroke="#0B1152" strokeOpacity="0.22" strokeWidth="1.1" />
      <line x1="711" y1="327" x2="711" y2="387" stroke="#0B1152" strokeOpacity="0.11" strokeWidth="0.7" />
      <polygon points="716,405 722,413 716,421 710,413" fill="#0B1152" fillOpacity="0.28" />
      <line x1="722" y1="152" x2="735" y2="152" stroke="#0B1152" strokeOpacity="0.18" strokeWidth="0.8" />
      <line x1="722" y1="363" x2="735" y2="363" stroke="#0B1152" strokeOpacity="0.18" strokeWidth="0.8" />
      <circle cx="716" cy="152" r="2.2" fill="#0B1152" fillOpacity="0.32" />
      <circle cx="716" cy="363" r="2.2" fill="#0B1152" fillOpacity="0.32" />

      {/* Subtle layered side arcs on right empty margin */}
      <path d="M 742 186 Q 680 257.5 742 329" fill="none" stroke="#0B1152" strokeOpacity="0.075" strokeWidth="1.1" />
      <path d="M 742 162 Q 662 257.5 742 353" fill="none" stroke="#0B1152" strokeOpacity="0.045" strokeWidth="0.9" />
    </svg>
  );
}

/**
 * Symmetrical outer-seam Navy chevron crest anchoring the left & right decorative pillars.
 */
function SideChevron({ side = 'left' }) {
  const isLeft = side === 'left';
  return (
    <svg
      viewBox="0 0 88 104"
      className={`pointer-events-none absolute top-1/2 -translate-y-1/2 w-[8.0%] z-20 ${
        isLeft ? 'left-[1.5%]' : 'right-[1.5%] -scale-x-100'
      }`}
      aria-hidden="true"
    >
      {/* Primary deep navy chevron triangle */}
      <polygon points="36,22 76,52 36,82" fill="#0B1152" />
      {/* Trailing mid-navy triangle */}
      <polygon points="6,52 33,33 33,71" fill="#0B1152" fillOpacity="0.54" />
      {/* Upper dark navy accent */}
      <polygon points="48,20 71,7 64,37" fill="#151B6B" />
      {/* Lower soft navy accent */}
      <polygon points="48,84 71,97 64,67" fill="#0B1152" fillOpacity="0.28" />
    </svg>
  );
}

/**
 * Precision ornamental navy diamond divider centered between title and presentation text.
 */
function OrnamentalRule() {
  return (
    <div className="flex items-center justify-center gap-[1.1cqw]" aria-hidden="true">
      <span className="h-[1px] w-[10.5cqw] bg-gradient-to-r from-transparent to-[#0B1152]/60" />
      <span className="h-[0.42cqw] w-[0.42cqw] rotate-45 border border-[#0B1152]/55 bg-white" />
      <span className="h-[0.6cqw] w-[0.6cqw] rotate-45 bg-[#0B1152]" />
      <span className="h-[0.42cqw] w-[0.42cqw] rotate-45 border border-[#0B1152]/55 bg-white" />
      <span className="h-[1px] w-[10.5cqw] bg-gradient-to-l from-transparent to-[#0B1152]/60" />
    </div>
  );
}

/**
 * Executive PCS Certificate of Completion strictly in PCS Navy Blue & Pure White.
 * Rich symmetrical side flank ornaments, enlarged crisp typography, double hairline
 * architectural frame, single-rail alignment matching PcsPdfCertificateRenderer.php 1:1.
 */
export function PcsCompletionCertificate({ certificate, compact = false, className = '' }) {
  const recipientName = certificate?.recipient_name || certificate?.user?.name || 'Student Name';
  const rawPurpose = String(
    certificate?.purpose_of_joining || certificate?.user?.purpose_of_joining || 'Course'
  ).trim();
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
    buildDisplayCertNo(certificate?.certificate_number);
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
      className={`relative w-full overflow-hidden rounded-lg border border-[#CFD5E8] bg-[#F4F6FB] text-[#0B1152] shadow-[0_14px_38px_rgba(11,17,82,0.12)] select-none aspect-[842/595] ${className}`}
      style={{ containerType: 'inline-size' }}
    >
      {/* Outer Geometric Navy & White Backdrop + Flush Corner Frames */}
      <OuterBackdrop />

      {/* Single Flush Pure White Inner Card (exact x=44..798, y=40..555) */}
      <div
        className="absolute bg-white overflow-hidden"
        style={{ top: '6.72%', bottom: '6.72%', left: '5.23%', right: '5.23%' }}
      >
        {/* Symmetrical side flank pillars, arcs, diamonds & corner echoes */}
        <InnerFlankOrnaments />

        {/* Crisp Double Hairline Inner Frame */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute border border-[#0B1152]/22"
          style={{ top: '2.33%', bottom: '2.33%', left: '1.59%', right: '1.59%' }}
        >
          <div
            className="absolute border border-[#0B1152]/10"
            style={{ inset: '0.6cqw' }}
          />
          {/* Crisp Navy L-corner ticks */}
          <span className="absolute -top-[1px] -left-[1px] h-[2.4cqw] w-[2.4cqw] border-t-[2.2px] border-l-[2.2px] border-[#0B1152]" />
          <span className="absolute -top-[1px] -right-[1px] h-[2.4cqw] w-[2.4cqw] border-t-[2.2px] border-r-[2.2px] border-[#0B1152]" />
          <span className="absolute -bottom-[1px] -left-[1px] h-[2.4cqw] w-[2.4cqw] border-b-[2.2px] border-l-[2.2px] border-[#0B1152]" />
          <span className="absolute -bottom-[1px] -right-[1px] h-[2.4cqw] w-[2.4cqw] border-b-[2.2px] border-r-[2.2px] border-[#0B1152]" />
        </div>

        {/* Centered Subtle Circular PCS Emblem Watermark */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 flex items-center justify-center opacity-[0.055]"
        >
          <img src={pcsIconImg} alt="" className="h-[60%] aspect-square object-contain" />
        </div>
      </div>

      {/* Symmetrical Outer-Seam Navy Chevrons */}
      <SideChevron side="left" />
      <SideChevron side="right" />

      {/* Main Content Grid — strict safe column (left/right 11.4%) */}
      <div
        className="relative z-10 flex h-full flex-col justify-between"
        style={{ padding: '10.1% 11.4% 9.6%' }}
      >
        {/* TOP HEADER BAR: Horizontal Logo (left) & Certificate No Pill (right) */}
        <div className="flex w-full items-center justify-between gap-3">
          <img
            src={pcsCertLogoImg}
            alt="PCS Software Solutions"
            className="h-[4.05cqw] w-auto object-contain shrink-0"
          />

          <div
            className="inline-flex items-center rounded-full border border-[#0B1152]/28 bg-[#F4F6FB] px-[1.55cqw] py-[0.38cqw] font-medium text-[#0B1152]/80 shrink-0"
            style={{ fontSize: '0.96cqw', fontFamily: "'Inter', sans-serif" }}
          >
            Certificate No:&nbsp;
            <span className="font-bold tracking-[0.04em] text-[#0B1152]">{certDisplayNo}</span>
          </div>
        </div>

        {/* CENTER CERTIFICATE BODY */}
        <div className="flex flex-1 flex-col items-center justify-center text-center">
          {/* Enlarged Title Hierarchy */}
          <h2
            className="font-bold tracking-[0.17em] text-[#0B1152] leading-none"
            style={{ fontSize: '4.65cqw', fontFamily: "'Cinzel', Georgia, serif" }}
          >
            CERTIFICATE
          </h2>
          <p
            className="mt-[0.5cqw] font-bold tracking-[0.36em] text-[#0B1152]/75 leading-none"
            style={{ fontSize: '1.56cqw', fontFamily: "'Cormorant Garamond', Georgia, serif" }}
          >
            OF COMPLETION
          </p>

          <div className="mt-[0.78cqw]">
            <OrnamentalRule />
          </div>

          <p
            className="mt-[0.78cqw] font-semibold italic tracking-[0.05em] text-[#0B1152]/85 leading-none"
            style={{ fontSize: '1.72cqw', fontFamily: "'Cormorant Garamond', Georgia, serif" }}
          >
            This Certificate is Proudly Presented to
          </p>

          {/* Single-Rail Inner Alignment Block (80% width of safe column = exact PDF x=162..680) */}
          <div className="mt-[0.9cqw] flex w-[80%] flex-col items-center">
            {/* Recipient Cursive Name */}
            <div className="w-full border-b-[1.5px] border-[#0B1152] pb-[0.2cqw]">
              <p
                className="truncate text-[#0B1152] leading-[1.16]"
                style={{
                  fontSize:
                    recipientName.length > 26
                      ? '3.65cqw'
                      : recipientName.length > 18
                      ? '4.3cqw'
                      : '4.9cqw',
                  fontFamily: "'Great Vibes', 'Cormorant Garamond', Georgia, cursive",
                }}
              >
                {recipientName}
              </p>
            </div>

            {/* for successfully completing the */}
            <p
              className="mt-[0.88cqw] font-medium text-[#0B1152]/75"
              style={{ fontSize: '1.22cqw', fontFamily: "'Inter', sans-serif" }}
            >
              for successfully completing the
            </p>

            {/* Purpose Pills — equal widths, larger legible typography */}
            <div className="mt-[0.62cqw] grid w-full max-w-[84%] grid-cols-3 gap-[1.4cqw]">
              {PURPOSES.map((purpose) => {
                const isSelected = activePurpose === purpose;
                return (
                  <div
                    key={purpose}
                    className={`inline-flex items-center justify-center gap-[0.6cqw] rounded-[5px] border py-[0.42cqw] font-bold tracking-[0.07em] ${
                      isSelected
                        ? 'border-[#0B1152] bg-[#0B1152] text-white shadow-xs'
                        : 'border-[#0B1152]/25 bg-white text-[#0B1152]/62'
                    }`}
                    style={{
                      fontSize: '1.05cqw',
                      fontFamily: "'Plus Jakarta Sans', Inter, sans-serif",
                    }}
                  >
                    <span
                      className={`flex h-[1.28cqw] w-[1.28cqw] shrink-0 items-center justify-center rounded-[2.5px] border ${
                        isSelected
                          ? 'border-white bg-white text-[#0B1152]'
                          : 'border-[#0B1152]/38 bg-white'
                      }`}
                    >
                      {isSelected && <Check className="h-[0.95cqw] w-[0.95cqw] stroke-[3.5]" />}
                    </span>
                    <span className="truncate">{purpose.toUpperCase()}</span>
                  </div>
                );
              })}
            </div>

            {/* Course Name Row: lowercase "on" left + centered underlined Course Name on exact rail */}
            <div className="mt-[1.0cqw] flex w-full items-baseline gap-[0.8cqw]">
              <span
                className="w-[2.6cqw] shrink-0 text-left font-medium text-[#0B1152]/75"
                style={{ fontSize: '1.26cqw', fontFamily: "'Inter', sans-serif" }}
              >
                on
              </span>
              <p
                className="flex-1 truncate border-b border-[#0B1152]/38 pb-[0.26cqw] text-center font-extrabold tracking-[0.015em] text-[#0B1152]"
                style={{
                  fontSize: courseName.length > 42 ? '1.4cqw' : '1.76cqw',
                  fontFamily: "'Plus Jakarta Sans', Inter, sans-serif",
                }}
              >
                {courseName}
              </p>
              {/* Symmetric invisible spacer keeps course name optically dead-center */}
              <span className="w-[2.6cqw] shrink-0" aria-hidden="true" />
            </div>

            {/* From - To Dates */}
            <p
              className="mt-[0.52cqw] font-medium text-[#0B1152]/78"
              style={{ fontSize: '1.22cqw', fontFamily: "'Inter', sans-serif" }}
            >
              from <span className="font-bold text-[#0B1152]">{fromDate}</span> to{' '}
              <span className="font-bold text-[#0B1152]">{toDate}</span>
            </p>
          </div>

          {/* Verbatim Closing Paragraph */}
          <p
            className="mt-[0.78cqw] max-w-[90%] text-center font-normal leading-[1.45] text-[#2C3559]"
            style={{ fontSize: '1.05cqw', fontFamily: "'Inter', sans-serif" }}
          >
            During the session the performance of the candidate was found to be good.
            <br />
            We congratulate them on this accomplishment and wish them continued success in their future endeavors.
          </p>
        </div>

        {/* BOTTOM SIGNATURE & FOOTER BLOCK */}
        <div className="w-full space-y-[0.78cqw]">
          {/* Dual Equal Signature Columns flush to same 80% rail */}
          <div className="mx-auto grid w-[80%] grid-cols-2 items-end gap-[26%]">
            {/* Left: Date Of Issue */}
            <div className="text-center">
              <p
                className="text-[#0B1152] leading-[1.12] pb-[0.18cqw]"
                style={{
                  fontSize: '2.65cqw',
                  fontFamily: "'Great Vibes', 'Cormorant Garamond', Georgia, cursive",
                }}
              >
                {issueDate}
              </p>
              <div className="h-[1.25px] w-full bg-[#0B1152]" />
              <p
                className="mt-[0.38cqw] font-bold tracking-[0.02em] text-[#0B1152]"
                style={{ fontSize: '1.08cqw', fontFamily: "'Plus Jakarta Sans', Inter, sans-serif" }}
              >
                Date Of Issue
              </p>
            </div>

            {/* Right: Authorized Signatory (clean blank space above line for seal & signature) */}
            <div className="text-center">
              <div className="h-[3.2cqw]" aria-hidden="true" />
              <div className="h-[1.25px] w-full bg-[#0B1152]" />
              <p
                className="mt-[0.38cqw] font-bold tracking-[0.02em] text-[#0B1152]"
                style={{ fontSize: '1.08cqw', fontFamily: "'Plus Jakarta Sans', Inter, sans-serif" }}
              >
                Authorized Signatory
              </p>
            </div>
          </div>

          {/* Subtle Contact Strip with clean top separator rule */}
          <div
            className="flex flex-wrap items-center justify-center gap-x-[1.65cqw] border-t border-[#0B1152]/14 pt-[0.58cqw] text-[#3E476C]"
            style={{ fontSize: compact ? '0.8cqw' : '0.86cqw', fontFamily: "'Inter', sans-serif" }}
          >
            <span className="inline-flex items-center gap-[0.34cqw]">
              <MapPin className="h-[0.94cqw] w-[0.94cqw] text-[#0B1152]" /> Surandai
            </span>
            <span className="inline-flex items-center gap-[0.34cqw]">
              <Mail className="h-[0.94cqw] w-[0.94cqw] text-[#0B1152]" /> contact@pcstech.in
            </span>
            <span className="inline-flex items-center gap-[0.34cqw]">
              <Globe className="h-[0.94cqw] w-[0.94cqw] text-[#0B1152]" /> www.pcstech.in
            </span>
            {!compact && (
              <span className="inline-flex items-center gap-[0.34cqw]">
                <Share2 className="h-[0.94cqw] w-[0.94cqw] text-[#0B1152]" /> /pcstechsurandai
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
