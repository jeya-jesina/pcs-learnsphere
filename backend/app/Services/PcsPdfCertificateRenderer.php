<?php

namespace App\Services;

use App\Models\Certificate;

class PcsPdfCertificateRenderer
{
    private const PAGE_W = 842.0; // A4 Landscape width (pt)
    private const PAGE_H = 595.0; // A4 Landscape height (pt)

    /**
     * Render an executive geometric A4 landscape PCS Certificate of Completion PDF
     * strictly in PCS Logo Navy Blue (#0B1152) & Pure White (#FFFFFF),
     * with symmetrical side flank ornaments and enlarged typography matching PcsCompletionCertificate.jsx 1:1.
     */
    public static function render(Certificate $certificate): string
    {
        $certificate->loadMissing(['user', 'course.category:id,name', 'company', 'batch']);

        $recipientName = trim((string) ($certificate->recipient_name ?: $certificate->user?->name ?: 'Learner'));
        $rawPurpose = trim((string) ($certificate->purpose_of_joining ?: $certificate->user?->purpose_of_joining ?: 'Course'));
        $purpose = in_array(ucfirst(strtolower($rawPurpose)), Certificate::PURPOSES, true)
            ? ucfirst(strtolower($rawPurpose))
            : 'Course';

        $categoryName = $certificate->course?->category?->name;
        $storedCourseName = trim((string) ($certificate->course_name ?? ''));
        $courseName = trim((string) (
            ($categoryName && ($storedCourseName === '' || $storedCourseName === trim((string) $certificate->course?->title)))
                ? $categoryName
                : ($storedCourseName ?: $categoryName ?: $certificate->course?->title ?: 'Training Program')
        ));

        $certDisplayNo = $certificate->display_certificate_no;
        $fromDate = $certificate->start_date?->format('d M Y')
            ?? $certificate->batch?->start_date?->format('d M Y')
            ?? '—';
        $toDate = $certificate->end_date?->format('d M Y')
            ?? $certificate->completion_date?->format('d M Y')
            ?? ($certificate->issued_at ?? now())->format('d M Y');
        $issueDate = ($certificate->issued_at ?? now())->format('d M Y');
        $isRevoked = strtolower((string) $certificate->status) === 'revoked';

        $logoJpegData = self::loadHorizontalLogoJpeg(base_path('resources/assets/pcs-cert-logo.png'), 140);
        $watermarkJpegData = self::loadLogoJpeg(base_path('resources/assets/pcs-icon.png'), 360, 0.055);

        $cx = self::PAGE_W / 2.0; // 421.0
        $s = [];

        // 1. Clean cool navy-alabaster faceted backdrop (#F4F6FB)
        $s[] = '0.957 0.965 0.984 rg';
        $s[] = '0 0 842 595 re f';

        $facets = [
            [[0, 595], [260, 595], [140, 475], '0.914 0.925 0.961'],
            [[260, 595], [520, 595], [410, 475], '0.882 0.898 0.949'],
            [[520, 595], [710, 595], [620, 490], '0.933 0.941 0.973'],
            [[710, 595], [842, 595], [842, 420], '0.890 0.906 0.953'],
            [[680, 480], [842, 420], [765, 290], '0.925 0.937 0.969'],
            [[0, 475], [140, 475], [0, 255], '0.925 0.937 0.969'],
            [[0, 255], [155, 125], [0, 0], '0.882 0.898 0.949'],
            [[0, 0], [155, 125], [295, 0], '0.933 0.941 0.973'],
            [[295, 0], [455, 105], [570, 0], '0.890 0.906 0.953'],
            [[570, 0], [725, 130], [842, 0], '0.914 0.925 0.961'],
            [[725, 130], [842, 295], [842, 0], '0.867 0.886 0.941'],
        ];
        foreach ($facets as [$p1, $p2, $p3, $rgb]) {
            $s[] = $rgb . ' rg';
            $s[] = sprintf('%.1f %.1f m %.1f %.1f l %.1f %.1f l h f', $p1[0], $p1[1], $p2[0], $p2[1], $p3[0], $p3[1]);
        }

        // 2. Secondary soft-navy diagonal accent ribbons (#C4C9E0)
        $s[] = '0.769 0.788 0.878 rg';
        $s[] = '380 595 m 422 595 l 378 555 l 336 555 l h f';
        $s[] = '0 327 m 44 377 l 44 335 l 0 285 l h f';
        $s[] = '462 0 m 420 0 l 464 40 l 506 40 l h f';
        $s[] = '842 268 m 798 218 l 798 260 l 842 310 l h f';

        // 3. Symmetrical Bold Angled Deep Navy Corner L-Blocks (#0B1152) flush with white card
        $s[] = '0.043 0.067 0.322 rg';
        $s[] = '0 595 m 380 595 l 336 555 l 44 555 l 44 377 l 0 327 l h f';
        $s[] = '842 0 m 462 0 l 506 40 l 798 40 l 798 218 l 842 268 l h f';

        // 4. Single Flush Pure White Inner Card (exact x=44..798, y=40..555)
        $s[] = '1 1 1 rg';
        $s[] = '44 40 754 515 re f';

        // 5. Symmetrical Side Flank Ornaments (strictly Navy tints inside x=44..148 & x=694..798)
        // Corner geometric echoes at top-right & bottom-left inner card corners
        $s[] = '0.965 0.965 0.976 rg'; // ~3.5% navy
        $s[] = '798 555 m 692 555 l 798 449 l h f';
        $s[] = '44 40 m 150 40 l 44 146 l h f';
        $s[] = '0.925 0.929 0.953 rg'; // ~7.5% navy
        $s[] = '798 555 m 732 555 l 798 489 l h f';
        $s[] = '44 40 m 110 40 l 44 106 l h f';

        // Diagonal lattice lines echoing top-left & bottom-right corners
        $s[] = '0.941 0.945 0.961 RG';
        $s[] = '0.9 w';
        $s[] = '56 463 m 136 543 l S';
        $s[] = '684 52 m 786 154 l S';
        $s[] = '0.957 0.957 0.973 RG';
        $s[] = '0.75 w';
        $s[] = '56 441 m 158 543 l S';
        $s[] = '706 52 m 786 132 l S';

        // Layered subtle curves framing left & right flanks
        $s[] = '0.925 0.929 0.953 RG';
        $s[] = '1.0 w';
        $s[] = '56 369 m 118 297.5 118 297.5 56 226 c S';
        $s[] = '786 369 m 724 297.5 724 297.5 786 226 c S';
        $s[] = '0.957 0.957 0.973 RG';
        $s[] = '0.85 w';
        $s[] = '56 393 m 136 297.5 136 297.5 56 202 c S';
        $s[] = '786 393 m 706 297.5 706 297.5 786 202 c S';

        // Left & Right decorative vertical pillars (centers x=82 and x=760)
        foreach ([82.0, 760.0] as $px) {
            $isLeft = $px < $cx;
            $innerX = $isLeft ? $px + 5.0 : $px - 5.0;
            $wingStart = $isLeft ? $px - 19.0 : $px + 6.0;
            $wingEnd = $isLeft ? $px - 6.0 : $px + 19.0;

            // Diamond frame around middle flank chevron
            $s[] = '0.969 0.973 0.984 rg';
            $s[] = sprintf('%.1f 332 m %.1f 297.5 l %.1f 263 l %.1f 297.5 l h f', $px, $px + 20, $px, $px - 20);
            $s[] = '0.863 0.871 0.914 RG';
            $s[] = '0.9 w';
            $s[] = sprintf('%.1f 341 m %.1f 297.5 l %.1f 254 l %.1f 297.5 l h S', $px, $px + 28, $px, $px - 28);

            // Upper & lower vertical stems
            $s[] = '0.788 0.796 0.855 RG';
            $s[] = '1.05 w';
            $s[] = sprintf('%.1f 447 m %.1f 359 l S', $px, $px);
            $s[] = sprintf('%.1f 236 m %.1f 148 l S', $px, $px);
            $s[] = '0.894 0.898 0.933 RG';
            $s[] = '0.7 w';
            $s[] = sprintf('%.1f 427 m %.1f 367 l S', $innerX, $innerX);
            $s[] = sprintf('%.1f 228 m %.1f 168 l S', $innerX, $innerX);

            // Horizontal micro-wings & dots
            $s[] = '0.824 0.831 0.882 RG';
            $s[] = '0.8 w';
            $s[] = sprintf('%.1f 403 m %.1f 403 l S', $wingStart, $wingEnd);
            $s[] = sprintf('%.1f 192 m %.1f 192 l S', $wingStart, $wingEnd);
            $s[] = '0.694 0.706 0.788 rg';
            $s[] = self::circlePath($px, 403, 2.1) . ' f';
            $s[] = self::circlePath($px, 192, 2.1) . ' f';

            // Small vertical end diamonds
            $s[] = '0.733 0.741 0.812 rg';
            $s[] = sprintf('%.1f 461 m %.1f 453 l %.1f 445 l %.1f 453 l h f', $px, $px + 5.5, $px, $px - 5.5);
            $s[] = sprintf('%.1f 150 m %.1f 142 l %.1f 134 l %.1f 142 l h f', $px, $px + 5.5, $px, $px - 5.5);

            // Crisp dark navy inner anchor diamonds
            $s[] = '0.376 0.392 0.561 rg';
            $s[] = sprintf('%.1f 359 m %.1f 353 l %.1f 347 l %.1f 353 l h f', $px, $px + 4.3, $px, $px - 4.3);
            $s[] = sprintf('%.1f 248 m %.1f 242 l %.1f 236 l %.1f 242 l h f', $px, $px + 4.3, $px, $px - 4.3);
        }

        // 6. Crisp Double Hairline Architectural Border inside white card
        $s[] = '0.788 0.800 0.867 RG';
        $s[] = '0.85 w';
        $s[] = '56 52 730 491 re S';
        $s[] = '0.902 0.910 0.945 RG';
        $s[] = '0.55 w';
        $s[] = '61 57 720 481 re S';

        // Crisp Navy L-corner ticks
        $tick = 20.0;
        $s[] = '0.043 0.067 0.322 RG';
        $s[] = '1.9 w';
        $s[] = sprintf('56 %.1f m 56 543 l %.1f 543 l S', 543 - $tick, 56 + $tick);
        $s[] = sprintf('%.1f 543 m 786 543 l 786 %.1f l S', 786 - $tick, 543 - $tick);
        $s[] = sprintf('56 %.1f m 56 52 l %.1f 52 l S', 52 + $tick, 56 + $tick);
        $s[] = sprintf('%.1f 52 m 786 52 l 786 %.1f l S', 786 - $tick, 52 + $tick);

        // 7. Centered Subtle Circular PCS Emblem Watermark
        if ($watermarkJpegData !== null) {
            $s[] = sprintf('q 296 0 0 296 %.1f 149.5 cm /ImWatermark Do Q', $cx - 148);
        }

        // 8. Symmetrical Outer-Seam Navy Chevrons anchoring left/right pillars
        // Left chevron
        $s[] = '0.043 0.067 0.322 rg';
        $s[] = '40 321 m 71 297.5 l 40 274 l h f';
        $s[] = '0.478 0.494 0.635 rg';
        $s[] = '17 297.5 m 38 312.5 l 38 282.5 l h f';
        $s[] = '0.082 0.106 0.420 rg';
        $s[] = '49.5 322.5 m 67 333 l 62 309 l h f';
        $s[] = '0.733 0.741 0.812 rg';
        $s[] = '49.5 272.5 m 67 262 l 62 286 l h f';

        // Right chevron (exact mirror across x=421)
        $s[] = '0.043 0.067 0.322 rg';
        $s[] = '802 321 m 771 297.5 l 802 274 l h f';
        $s[] = '0.478 0.494 0.635 rg';
        $s[] = '825 297.5 m 804 312.5 l 804 282.5 l h f';
        $s[] = '0.082 0.106 0.420 rg';
        $s[] = '792.5 322.5 m 775 333 l 780 309 l h f';
        $s[] = '0.733 0.741 0.812 rg';
        $s[] = '792.5 272.5 m 775 262 l 780 286 l h f';

        // 9. Top Header Bar: Logo (left x=96) & Certificate No Pill (right flush x=746)
        $brandStartX = 96.0;
        if ($logoJpegData !== null) {
            $logoH = 31.0;
            $logoW = $logoH * ($logoJpegData['width'] / max(1, $logoJpegData['height']));
            $s[] = sprintf('q %.2f 0 0 %.2f %.1f 492 cm /ImLogo Do Q', $logoW, $logoH, $brandStartX);
        } else {
            $s[] = '0.043 0.067 0.322 rg';
            $s[] = 'BT /F2 11.5 Tf 96 503 Td (PCS Software Solutions) Tj ET';
        }

        $certLine = 'Certificate No: ' . $certDisplayNo;
        $pillW = max(142.0, self::estimateWidth($certLine, 8.6, true) + 28.0);
        $pillX = 746.0 - $pillW;
        $s[] = '0.957 0.965 0.984 rg';
        $s[] = self::roundRectPath($pillX, 497.5, $pillW, 20.5, 10.25) . ' f';
        $s[] = '0.741 0.753 0.827 RG';
        $s[] = '0.85 w';
        $s[] = self::roundRectPath($pillX, 497.5, $pillW, 20.5, 10.25) . ' S';
        $s[] = '0.043 0.067 0.322 rg';
        $s[] = 'BT /F2 8.6 Tf ' . self::centerAt($pillX + ($pillW / 2.0), $certLine, 8.6, true) . ' 504.5 Td (' . self::esc($certLine) . ') Tj ET';

        // 10. Enlarged Title Hierarchy + Three-Diamond Ornamental Divider
        $s[] = '0.043 0.067 0.322 rg';
        $s[] = 'BT /F3 40 Tf 3.4 Tc ' . self::centerAt($cx, 'CERTIFICATE', 40, true, true, 3.4) . ' 442 Td (CERTIFICATE) Tj 0 Tc ET';
        $s[] = '0.282 0.298 0.490 rg';
        $s[] = 'BT /F3 13.5 Tf 4.2 Tc ' . self::centerAt($cx, 'OF COMPLETION', 13.5, true, true, 4.2) . ' 420 Td (OF COMPLETION) Tj 0 Tc ET';

        // Three-diamond ornamental divider rule
        $s[] = '0.478 0.494 0.651 RG';
        $s[] = '0.85 w';
        $s[] = sprintf('%.1f 403 m %.1f 403 l S', $cx - 102, $cx - 19);
        $s[] = sprintf('%.1f 403 m %.1f 403 l S', $cx + 19, $cx + 102);
        // Side hollow diamonds
        $s[] = '0.043 0.067 0.322 RG';
        $s[] = '0.75 w';
        $s[] = sprintf('%.1f 405.5 m %.1f 403 l %.1f 400.5 l %.1f 403 l h S', $cx - 11, $cx - 8.5, $cx - 11, $cx - 13.5);
        $s[] = sprintf('%.1f 405.5 m %.1f 403 l %.1f 400.5 l %.1f 403 l h S', $cx + 11, $cx + 13.5, $cx + 11, $cx + 8.5);
        // Center solid diamond
        $s[] = '0.043 0.067 0.322 rg';
        $s[] = sprintf('%.1f 407 m %.1f 403 l %.1f 399 l %.1f 403 l h f', $cx, $cx + 4, $cx, $cx - 4);

        $presText = 'This Certificate is Proudly Presented to';
        $s[] = '0.043 0.067 0.322 rg';
        $s[] = 'BT /F4 15.2 Tf 0.3 Tc ' . self::centerAt($cx, $presText, 15.2, true, true, 0.3) . ' 379 Td (' . $presText . ') Tj 0 Tc ET';

        // Single-Rail Content Grid: left=162, right=680 (width=518pt)
        $railLeft = 162.0;
        $railRight = 680.0;

        // 11. Enlarged Graceful Cursive Recipient Name on exact rail
        $nameFontSize = 35;
        if (strlen($recipientName) > 18) {
            $nameFontSize = 30;
        }
        if (strlen($recipientName) > 26) {
            $nameFontSize = 25;
        }
        $s[] = '0.043 0.067 0.322 rg';
        $s[] = 'BT /F4 ' . $nameFontSize . ' Tf ' . self::centerAt($cx, $recipientName, $nameFontSize, true, true) . ' 312 Td (' . self::esc($recipientName) . ') Tj ET';
        $s[] = '0.043 0.067 0.322 RG';
        $s[] = '1.35 w';
        $s[] = sprintf('%.1f 301 m %.1f 301 l S', $railLeft, $railRight);

        // 12. "for successfully completing the"
        $s[] = '0.282 0.298 0.490 rg';
        $subText = 'for successfully completing the';
        $s[] = 'BT /F1 11.4 Tf ' . self::centerAt($cx, $subText, 11.4, false) . ' 276 Td (' . self::esc($subText) . ') Tj ET';

        // 13. Larger Equal-Width Purpose Checkbox Pills
        $purposes = ['Internship', 'Course', 'Project'];
        $boxW = 124.0;
        $boxH = 26.0;
        $gap = 16.0;
        $totalW = count($purposes) * $boxW + (count($purposes) - 1) * $gap;
        $startX = $cx - ($totalW / 2.0);
        $boxY = 241.0;

        foreach ($purposes as $idx => $label) {
            $bx = $startX + $idx * ($boxW + $gap);
            $isActive = strcasecmp($purpose, $label) === 0;

            if ($isActive) {
                $s[] = '0.043 0.067 0.322 rg';
                $s[] = self::roundRectPath($bx, $boxY, $boxW, $boxH, 5) . ' f';
                $s[] = '1 1 1 rg';
                $s[] = self::roundRectPath($bx + 11, $boxY + 6.5, 13, 13, 2.5) . ' f';
                $s[] = '0.043 0.067 0.322 RG';
                $s[] = '1.8 w';
                $s[] = sprintf('%.1f %.1f m %.1f %.1f l %.1f %.1f l S', $bx + 13.9, $boxY + 12.8, $bx + 16.5, $boxY + 9.9, $bx + 21.1, $boxY + 15.8);
                $s[] = '1 1 1 rg';
            } else {
                $s[] = '1 1 1 rg';
                $s[] = self::roundRectPath($bx, $boxY, $boxW, $boxH, 5) . ' f';
                $s[] = '0.761 0.773 0.843 RG';
                $s[] = '0.85 w';
                $s[] = self::roundRectPath($bx, $boxY, $boxW, $boxH, 5) . ' S';
                $s[] = '0.616 0.627 0.725 RG';
                $s[] = '1.0 w';
                $s[] = self::roundRectPath($bx + 11, $boxY + 6.5, 13, 13, 2.5) . ' S';
                $s[] = '0.392 0.416 0.569 rg';
            }
            $upper = strtoupper($label);
            $s[] = 'BT /F2 9.5 Tf 0.55 Tc ' . ($bx + 30) . ' ' . ($boxY + 9.3) . ' Td (' . $upper . ') Tj 0 Tc ET';
        }

        // 14. Course Name Row — enlarged bold course name centered symmetrically with "on" on left rail
        $courseFontSize = 16.0;
        if (strlen($courseName) > 42) {
            $courseFontSize = 13.0;
        }
        $s[] = '0.282 0.298 0.490 rg';
        $s[] = sprintf('BT /F1 11.8 Tf %.1f 212 Td (on) Tj ET', $railLeft);
        $s[] = '0.043 0.067 0.322 rg';
        $courseX = max($railLeft + 26.0, self::centerAt($cx, $courseName, $courseFontSize, true));
        $s[] = 'BT /F2 ' . $courseFontSize . ' Tf ' . $courseX . ' 212 Td (' . self::esc($courseName) . ') Tj ET';
        $s[] = '0.596 0.620 0.749 RG';
        $s[] = '0.95 w';
        $s[] = sprintf('%.1f 205 m %.1f 205 l S', $railLeft + 24, $railRight - 24);

        // From - To Dates
        $dateLine = 'from ' . $fromDate . ' to ' . $toDate;
        $s[] = '0.043 0.067 0.322 rg';
        $s[] = 'BT /F2 11.0 Tf ' . self::centerAt($cx, $dateLine, 11.0, true) . ' 185 Td (' . self::esc($dateLine) . ') Tj ET';

        // 15. Verbatim Closing Statement (larger & easier to read)
        $line1 = 'During the session the performance of the candidate was found to be good.';
        $line2 = 'We congratulate them on this accomplishment and wish them continued success in their future endeavors.';
        $s[] = '0.173 0.208 0.349 rg';
        $s[] = 'BT /F1 9.8 Tf ' . self::centerAt($cx, $line1, 9.8, false) . ' 162 Td (' . self::esc($line1) . ') Tj ET';
        $s[] = 'BT /F1 9.8 Tf ' . self::centerAt($cx, $line2, 9.8, false) . ' 147.5 Td (' . self::esc($line2) . ') Tj ET';

        // 16. Symmetrical Dual Signature Row flush to exact rails (162..354 & 488..680)
        $sigWidth = 192.0;
        $sigLeftCenter = $railLeft + ($sigWidth / 2.0); // 258
        $sigRightCenter = $railRight - ($sigWidth / 2.0); // 584

        // Left: Date Of Issue
        $s[] = '0.043 0.067 0.322 rg';
        $s[] = 'BT /F4 17.5 Tf ' . self::centerAt($sigLeftCenter, $issueDate, 17.5, true, true) . ' 111 Td (' . self::esc($issueDate) . ') Tj ET';
        $s[] = '0.043 0.067 0.322 RG';
        $s[] = '1.1 w';
        $s[] = sprintf('%.1f 102 m %.1f 102 l S', $railLeft, $railLeft + $sigWidth);
        $s[] = '0.043 0.067 0.322 rg';
        $s[] = 'BT /F2 10.1 Tf ' . self::centerAt($sigLeftCenter, 'Date Of Issue', 10.1, true) . ' 87 Td (Date Of Issue) Tj ET';

        // Right: Authorized Signatory (blank seal & signature space)
        $s[] = '0.043 0.067 0.322 RG';
        $s[] = '1.1 w';
        $s[] = sprintf('%.1f 102 m %.1f 102 l S', $railRight - $sigWidth, $railRight);
        $s[] = '0.043 0.067 0.322 rg';
        $s[] = 'BT /F2 10.1 Tf ' . self::centerAt($sigRightCenter, 'Authorized Signatory', 10.1, true) . ' 87 Td (Authorized Signatory) Tj ET';

        // 17. Footer Separator Hairline & Enlarged Contact Strip
        $s[] = '0.847 0.863 0.925 RG';
        $s[] = '0.65 w';
        $s[] = '96 74 m 746 74 l S';
        $contactLine = 'Surandai   |   contact@pcstech.in   |   www.pcstech.in   |   /pcstechsurandai';
        $s[] = '0.243 0.278 0.424 rg';
        $s[] = 'BT /F1 8.3 Tf 0.25 Tc ' . self::centerAt($cx, $contactLine, 8.3, false, false, 0.25) . ' 60 Td (' . self::esc($contactLine) . ') Tj 0 Tc ET';

        // Optional Revoked Stamp
        if ($isRevoked) {
            $s[] = '0.882 0.114 0.282 RG';
            $s[] = '3 w';
            $s[] = sprintf('%.1f 268 206 54 re S', $cx - 103);
            $s[] = '0.882 0.114 0.282 rg';
            $s[] = 'BT /F2 30 Tf ' . self::centerAt($cx, 'REVOKED', 30, true) . ' 284 Td (REVOKED) Tj ET';
        }

        $contentStream = implode("\n", $s);

        return self::assemblePdf($contentStream, $logoJpegData, $watermarkJpegData);
    }

    /**
     * @param  array{data: string, width: int, height: int}|null  $logoJpeg
     * @param  array{data: string, width: int, height: int}|null  $watermarkJpeg
     */
    private static function assemblePdf(string $contentStream, ?array $logoJpeg, ?array $watermarkJpeg = null): string
    {
        $objects = [];
        $objects[1] = "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n";
        $objects[2] = "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n";

        $xObjEntries = [];
        if ($logoJpeg) {
            $xObjEntries[] = '/ImLogo 8 0 R';
        }
        if ($watermarkJpeg) {
            $xObjEntries[] = '/ImWatermark 10 0 R';
        }
        $xObjects = ! empty($xObjEntries) ? ' /XObject << ' . implode(' ', $xObjEntries) . ' >>' : '';
        $objects[3] = "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 842 595] /Resources << /Font << /F1 4 0 R /F2 5 0 R /F3 6 0 R /F4 7 0 R >>{$xObjects} >> /Contents 9 0 R >>\nendobj\n";
        $objects[4] = "4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n";
        $objects[5] = "5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n";
        $objects[6] = "6 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Times-Bold >>\nendobj\n";
        $objects[7] = "7 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Times-BoldItalic >>\nendobj\n";

        if ($logoJpeg) {
            $objects[8] = "8 0 obj\n<< /Type /XObject /Subtype /Image /Width {$logoJpeg['width']} /Height {$logoJpeg['height']} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length " . strlen($logoJpeg['data']) . " >>\nstream\n" . $logoJpeg['data'] . "\nendstream\nendobj\n";
        } else {
            $objects[8] = "8 0 obj\n<< >>\nendobj\n";
        }

        $objects[9] = "9 0 obj\n<< /Length " . strlen($contentStream) . " >>\nstream\n" . $contentStream . "\nendstream\nendobj\n";

        if ($watermarkJpeg) {
            $objects[10] = "10 0 obj\n<< /Type /XObject /Subtype /Image /Width {$watermarkJpeg['width']} /Height {$watermarkJpeg['height']} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length " . strlen($watermarkJpeg['data']) . " >>\nstream\n" . $watermarkJpeg['data'] . "\nendstream\nendobj\n";
        }

        $pdf = "%PDF-1.4\n";
        $offsets = [0];
        foreach ($objects as $num => $obj) {
            $offsets[$num] = strlen($pdf);
            $pdf .= $obj;
        }
        $xrefPos = strlen($pdf);
        $pdf .= 'xref' . "\n" . '0 ' . (count($objects) + 1) . "\n";
        $pdf .= "0000000000 65535 f \n";
        for ($i = 1; $i <= count($objects); $i++) {
            $pdf .= sprintf("%010d 00000 n \n", $offsets[$i]);
        }
        $pdf .= "trailer\n<< /Size " . (count($objects) + 1) . " /Root 1 0 R >>\nstartxref\n{$xrefPos}\n%%EOF";

        return $pdf;
    }

    /**
     * Load transparent horizontal logo PNG and flatten onto pure white canvas preserving aspect ratio.
     *
     * @return array{data: string, width: int, height: int}|null
     */
    private static function loadHorizontalLogoJpeg(string $path, int $targetHeight = 140): ?array
    {
        if (! is_file($path) || ! function_exists('imagecreatefrompng') || ! function_exists('imagejpeg')) {
            return null;
        }

        try {
            $src = @imagecreatefrompng($path);
            if (! $src) {
                return null;
            }
            $srcW = max(1, imagesx($src));
            $srcH = max(1, imagesy($src));
            $dstH = max(1, $targetHeight);
            $dstW = max(1, (int) round($dstH * ($srcW / $srcH)));

            $canvas = imagecreatetruecolor($dstW, $dstH);
            $white = imagecolorallocate($canvas, 255, 255, 255);
            imagefill($canvas, 0, 0, $white);
            imagealphablending($canvas, true);
            imagecopyresampled($canvas, $src, 0, 0, 0, 0, $dstW, $dstH, $srcW, $srcH);

            ob_start();
            imagejpeg($canvas, null, 93);
            $jpegBytes = ob_get_clean();

            imagedestroy($src);
            imagedestroy($canvas);

            if (! $jpegBytes) {
                return null;
            }

            return [
                'data' => $jpegBytes,
                'width' => $dstW,
                'height' => $dstH,
            ];
        } catch (\Throwable) {
            return null;
        }
    }

    /**
     * @return array{data: string, width: int, height: int}|null
     */
    private static function loadLogoJpeg(string $path, int $targetSize = 240, float $opacity = 1.0): ?array
    {
        if (! is_file($path) || ! function_exists('imagecreatefrompng') || ! function_exists('imagejpeg')) {
            return null;
        }

        try {
            $src = @imagecreatefrompng($path);
            if (! $src) {
                return null;
            }
            $srcW = imagesx($src);
            $srcH = imagesy($src);

            $canvas = imagecreatetruecolor($targetSize, $targetSize);
            $white = imagecolorallocate($canvas, 255, 255, 255);
            imagefill($canvas, 0, 0, $white);
            imagealphablending($canvas, true);

            $scale = min($targetSize / max(1, $srcW), $targetSize / max(1, $srcH));
            $dstW = (int) round($srcW * $scale);
            $dstH = (int) round($srcH * $scale);
            $dstX = (int) round(($targetSize - $dstW) / 2);
            $dstY = (int) round(($targetSize - $dstH) / 2);

            imagecopyresampled($canvas, $src, $dstX, $dstY, 0, 0, $dstW, $dstH, $srcW, $srcH);

            if ($opacity < 0.999) {
                $clamped = max(0.01, min(1.0, $opacity));
                $whiteOverlay = imagecreatetruecolor($targetSize, $targetSize);
                $ow = imagecolorallocate($whiteOverlay, 255, 255, 255);
                imagefill($whiteOverlay, 0, 0, $ow);
                $pct = (int) round((1.0 - $clamped) * 100);
                imagecopymerge($canvas, $whiteOverlay, 0, 0, 0, 0, $targetSize, $targetSize, $pct);
                imagedestroy($whiteOverlay);
            }

            ob_start();
            imagejpeg($canvas, null, 92);
            $jpegBytes = ob_get_clean();

            imagedestroy($src);
            imagedestroy($canvas);

            if (! $jpegBytes) {
                return null;
            }

            return [
                'data' => $jpegBytes,
                'width' => $targetSize,
                'height' => $targetSize,
            ];
        } catch (\Throwable) {
            return null;
        }
    }

    private static function esc(string $text): string
    {
        $ascii = preg_replace('/[^\x20-\x7E]/', ' ', $text) ?? '';

        return str_replace(['\\', '(', ')'], ['\\\\', '\\(', '\\)'], $ascii);
    }

    private static function estimateWidth(string $text, float $fontSize, bool $bold = false, bool $serif = false, float $charSpace = 0.0): float
    {
        $sum = 0.0;
        $len = strlen($text);
        for ($i = 0; $i < $len; $i++) {
            $ch = $text[$i];
            if ($ch === ' ') {
                $sum += 0.28;
            } elseif (str_contains('iljI.,:;\'|!', $ch)) {
                $sum += 0.27;
            } elseif (str_contains('ftrJ()', $ch)) {
                $sum += 0.36;
            } elseif (str_contains('MWm@%', $ch)) {
                $sum += $bold ? 0.88 : 0.82;
            } elseif (ctype_upper($ch)) {
                $sum += $serif ? ($bold ? 0.69 : 0.64) : ($bold ? 0.67 : 0.62);
            } else {
                $sum += $serif ? ($bold ? 0.51 : 0.48) : ($bold ? 0.55 : 0.50);
            }
        }

        return ($sum * $fontSize) + ($charSpace * max(0, $len - 1));
    }

    private static function centerAt(float $centerX, string $text, float $fontSize, bool $bold = false, bool $serif = false, float $charSpace = 0.0): string
    {
        $w = self::estimateWidth($text, $fontSize, $bold, $serif, $charSpace);

        return number_format($centerX - ($w / 2.0), 2, '.', '');
    }

    private static function roundRectPath(float $x, float $y, float $w, float $h, float $r): string
    {
        $k = 0.5522847498;
        $kr = $r * $k;

        return sprintf(
            '%.2f %.2f m %.2f %.2f l %.2f %.2f %.2f %.2f %.2f %.2f c %.2f %.2f l %.2f %.2f %.2f %.2f %.2f %.2f c %.2f %.2f l %.2f %.2f %.2f %.2f %.2f %.2f c %.2f %.2f l %.2f %.2f %.2f %.2f %.2f %.2f c h',
            $x + $r, $y,
            $x + $w - $r, $y,
            $x + $w - $r + $kr, $y, $x + $w, $y + $r - $kr, $x + $w, $y + $r,
            $x + $w, $y + $h - $r,
            $x + $w, $y + $h - $r + $kr, $x + $w - $r + $kr, $y + $h, $x + $w - $r, $y + $h,
            $x + $r, $y + $h,
            $x + $r - $kr, $y + $h, $x, $y + $h - $r + $kr, $x, $y + $h - $r,
            $x, $y + $r,
            $x, $y + $r - $kr, $x + $r - $kr, $y, $x + $r, $y
        );
    }

    private static function circlePath(float $cx, float $cy, float $r): string
    {
        $k = 0.5522847498 * $r;

        return sprintf(
            '%.2f %.2f m %.2f %.2f %.2f %.2f %.2f %.2f c %.2f %.2f %.2f %.2f %.2f %.2f c %.2f %.2f %.2f %.2f %.2f %.2f c %.2f %.2f %.2f %.2f %.2f %.2f c h',
            $cx + $r, $cy,
            $cx + $r, $cy + $k, $cx + $k, $cy + $r, $cx, $cy + $r,
            $cx - $k, $cy + $r, $cx - $r, $cy + $k, $cx - $r, $cy,
            $cx - $r, $cy - $k, $cx - $k, $cy - $r, $cx, $cy - $r,
            $cx + $k, $cy - $r, $cx + $r, $cy - $k, $cx + $r, $cy
        );
    }
}
