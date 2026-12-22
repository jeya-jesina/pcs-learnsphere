<?php

namespace App\Services;

use App\Models\Certificate;

class PcsPdfCertificateRenderer
{
    private const PAGE_W = 842.0; // A4 Landscape width in pt
    private const PAGE_H = 595.0; // A4 Landscape height in pt

    /**
     * Render a crisp, executive A4 landscape PCS Certificate of Completion PDF.
     */
    public static function render(Certificate $certificate): string
    {
        $certificate->loadMissing(['user', 'course', 'company', 'batch']);

        $recipientName = trim((string) ($certificate->recipient_name ?: $certificate->user?->name ?: 'Learner'));
        $rawPurpose = trim((string) ($certificate->purpose_of_joining ?: $certificate->user?->purpose_of_joining ?: 'Course'));
        $purpose = in_array(ucfirst(strtolower($rawPurpose)), Certificate::PURPOSES, true)
            ? ucfirst(strtolower($rawPurpose))
            : 'Course';
        $courseName = trim((string) ($certificate->course_name ?: $certificate->course?->title ?: 'Training Program'));
        $certDisplayNo = $certificate->display_certificate_no;
        $fromDate = $certificate->start_date?->format('d M Y')
            ?? $certificate->batch?->start_date?->format('d M Y')
            ?? '—';
        $toDate = $certificate->end_date?->format('d M Y')
            ?? $certificate->completion_date?->format('d M Y')
            ?? ($certificate->issued_at ?? now())->format('d M Y');
        $issueDate = ($certificate->issued_at ?? now())->format('d M Y');
        $isRevoked = strtolower((string) $certificate->status) === 'revoked';

        // Load PCS icon logo as embedded JPEG XObject if available
        $logoJpegData = self::loadLogoJpeg(base_path('resources/assets/pcs-icon.png'), 240);

        $s = [];

        // 1. Background canvas (crisp warm ivory-white)
        $s[] = '0.992 0.994 1.000 rg';
        $s[] = '0 0 842 595 re f';

        // 2. Top & Bottom deep navy geometric luxury bands
        $s[] = '0.059 0.090 0.325 rg'; // #0F1753 deep navy
        $s[] = '0 581 842 14 re f';
        $s[] = '0 0 842 14 re f';

        // Subtle left & right navy edge trim
        $s[] = '0 0 14 595 re f';
        $s[] = '828 0 14 595 re f';

        // Diagonal corner navy triangles (top-left & bottom-right) for unique executive look
        $s[] = '0.059 0.090 0.325 rg';
        $s[] = '14 581 m 108 581 l 14 487 l h f';
        $s[] = '828 14 m 734 14 l 828 108 l h f';

        // Accent royal indigo corner triangles (bottom-left & top-right)
        $s[] = '0.149 0.220 0.659 rg'; // #2638A8 royal indigo
        $s[] = '14 14 m 78 14 l 14 78 l h f';
        $s[] = '828 581 m 764 581 l 828 517 l h f';

        // Gold diagonal accent stripes beside corners
        $s[] = '0.784 0.608 0.235 RG'; // #C89B3C gold
        $s[] = '2.4 w';
        $s[] = '14 475 m 120 581 l S';
        $s[] = '828 120 m 722 14 l S';
        $s[] = '1.2 w';
        $s[] = '14 88 m 88 14 l S';
        $s[] = '828 507 m 754 581 l S';

        // 3. Double gold & navy inset frames
        $s[] = '0.784 0.608 0.235 RG';
        $s[] = '1.8 w';
        $s[] = '30 30 782 535 re S';

        $s[] = '0.059 0.090 0.325 RG';
        $s[] = '0.7 w';
        $s[] = '37 37 768 521 re S';

        // Tiny gold corner diamond ornaments inside frame
        $s[] = '0.784 0.608 0.235 rg';
        foreach ([[37, 558], [805, 558], [37, 37], [805, 37]] as [$dx, $dy]) {
            $s[] = self::diamondPath($dx, $dy, 4.5) . ' f';
        }

        // 4. Subtle soft cream band behind middle header for depth
        $s[] = '0.965 0.973 0.996 rg'; // #F6F8FE
        $s[] = '38 452 766 105 re f';
        $s[] = '0.886 0.906 0.984 RG';
        $s[] = '0.6 w';
        $s[] = '38 452 m 804 452 l S';

        // 5. Very soft circular watermark ring in center
        $s[] = '0.935 0.947 0.988 RG';
        $s[] = '10 w';
        $s[] = self::circlePath(421, 278, 112) . ' S';
        $s[] = '1.5 w';
        $s[] = self::circlePath(421, 278, 92) . ' S';
        $s[] = '0.935 0.947 0.988 rg';
        $s[] = 'BT /F2 72 Tf ' . self::centerTextX('PCS', 72, true) . ' 255 Td (PCS) Tj ET';

        // 6. Header: PCS Logo (top-left)
        if ($logoJpegData !== null) {
            // Draw subtle white pill backing then logo
            $s[] = 'q 52 0 0 52 64 479 cm /ImLogo Do Q';
        } else {
            $s[] = '0.059 0.090 0.325 rg';
            $s[] = self::circlePath(90, 505, 24) . ' f';
            $s[] = '1 1 1 rg BT /F2 13 Tf 76 500 Td (PCS) Tj ET';
        }
        $s[] = '0.059 0.090 0.325 rg';
        $s[] = 'BT /F2 26 Tf 125 501 Td (PCS) Tj ET';
        $s[] = '0.149 0.220 0.659 rg';
        $s[] = 'BT /F2 9.5 Tf 126 485 Td (Progress. Connect. Succeed.) Tj ET';

        // 7. Header: Excellence Seal Badge (top-right)
        $sealX = 724.0;
        $sealY = 504.0;
        // Ribbon tails
        $s[] = '0.149 0.220 0.659 rg';
        $s[] = sprintf('%.1f %.1f m %.1f %.1f l %.1f %.1f l %.1f %.1f l %.1f %.1f l h f',
            $sealX - 18, $sealY - 22, $sealX - 24, $sealY - 47, $sealX - 12, $sealY - 41, $sealX - 2, $sealY - 47, $sealX - 4, $sealY - 22);
        $s[] = sprintf('%.1f %.1f m %.1f %.1f l %.1f %.1f l %.1f %.1f l %.1f %.1f l h f',
            $sealX + 4, $sealY - 22, $sealX + 2, $sealY - 47, $sealX + 12, $sealY - 41, $sealX + 24, $sealY - 47, $sealX + 18, $sealY - 22);
        // Starburst outer seal
        $s[] = '0.784 0.608 0.235 rg';
        $s[] = self::starburstPath($sealX, $sealY, 33, 28, 20) . ' f';
        // Navy inner circle
        $s[] = '0.059 0.090 0.325 rg';
        $s[] = self::circlePath($sealX, $sealY, 25) . ' f';
        // Thin gold ring
        $s[] = '0.898 0.780 0.478 RG';
        $s[] = '0.9 w';
        $s[] = self::circlePath($sealX, $sealY, 21.5) . ' S';
        // Seal text
        $s[] = '0.898 0.780 0.478 rg';
        $s[] = 'BT /F2 5.4 Tf ' . self::centerAt($sealX, 'EXCELLENCE IN', 5.4, true) . ' ' . ($sealY + 8) . ' Td (EXCELLENCE IN) Tj ET';
        $s[] = '1 1 1 rg';
        $s[] = 'BT /F2 9 Tf ' . self::centerAt($sealX, 'PCS', 9, true) . ' ' . ($sealY - 3) . ' Td (PCS) Tj ET';
        $s[] = '0.898 0.780 0.478 rg';
        $s[] = 'BT /F2 5.0 Tf ' . self::centerAt($sealX, 'PROGRAMMING', 5.0, true) . ' ' . ($sealY - 12.5) . ' Td (PROGRAMMING) Tj ET';

        // 8. Title Block (centered)
        $s[] = '0.059 0.090 0.325 rg';
        $s[] = 'BT /F3 38 Tf ' . self::centerTextX('CERTIFICATE', 38, true, true) . ' 405 Td (CERTIFICATE) Tj ET';
        $s[] = '0.784 0.608 0.235 rg';
        $s[] = 'BT /F2 14 Tf ' . self::centerTextX('O F   C O M P L E T I O N', 14, true) . ' 383 Td (O F   C O M P L E T I O N) Tj ET';

        // Gold divider line with diamond center
        $s[] = '0.784 0.608 0.235 RG';
        $s[] = '1.2 w';
        $s[] = '296 372 m 411 372 l S';
        $s[] = '431 372 m 546 372 l S';
        $s[] = '0.784 0.608 0.235 rg';
        $s[] = self::diamondPath(421, 372, 4.2) . ' f';

        // 9. Certificate Number Pill
        $certLine = 'Certificate No: ' . $certDisplayNo;
        $pillW = max(210.0, self::estimateWidth($certLine, 9.5, true) + 34.0);
        $pillX = (self::PAGE_W - $pillW) / 2.0;
        $s[] = '0.933 0.949 1.000 rg';
        $s[] = self::roundRectPath($pillX, 343, $pillW, 20, 10) . ' f';
        $s[] = '0.149 0.220 0.659 RG';
        $s[] = '0.7 w';
        $s[] = self::roundRectPath($pillX, 343, $pillW, 20, 10) . ' S';
        $s[] = '0.059 0.090 0.325 rg';
        $s[] = 'BT /F2 9.5 Tf ' . self::centerTextX($certLine, 9.5, true) . ' 349.5 Td (' . self::esc($certLine) . ') Tj ET';

        // 10. Gold Ribbon Banner: "This Certificate is Proudly Presented to"
        $ribX = 251.0;
        $ribW = 340.0;
        $ribY = 307.0;
        $ribH = 26.0;
        // Ribbon tails
        $s[] = '0.678 0.506 0.165 rg';
        $s[] = sprintf('%.1f %.1f m %.1f %.1f l %.1f %.1f l %.1f %.1f l %.1f %.1f l h f',
            $ribX, $ribY + 3, $ribX - 24, $ribY + 3, $ribX - 14, $ribY + 13, $ribX - 24, $ribY + 23, $ribX, $ribY + 23);
        $s[] = sprintf('%.1f %.1f m %.1f %.1f l %.1f %.1f l %.1f %.1f l %.1f %.1f l h f',
            $ribX + $ribW, $ribY + 3, $ribX + $ribW + 24, $ribY + 3, $ribX + $ribW + 14, $ribY + 13, $ribX + $ribW + 24, $ribY + 23, $ribX + $ribW, $ribY + 23);
        // Main ribbon
        $s[] = '0.784 0.608 0.235 rg';
        $s[] = self::roundRectPath($ribX, $ribY, $ribW, $ribH, 4) . ' f';
        $s[] = '1 1 1 rg';
        $ribText = 'This Certificate is Proudly Presented to';
        $s[] = 'BT /F2 11.5 Tf ' . self::centerTextX($ribText, 11.5, true) . ' 316 Td (' . self::esc($ribText) . ') Tj ET';

        // 11. Recipient Name (auto-sized to fit cleanly)
        $nameFontSize = 30;
        if (strlen($recipientName) > 26) {
            $nameFontSize = 24;
        }
        if (strlen($recipientName) > 36) {
            $nameFontSize = 19;
        }
        $s[] = '0.059 0.090 0.325 rg';
        $s[] = 'BT /F4 ' . $nameFontSize . ' Tf ' . self::centerTextX($recipientName, $nameFontSize, true, true) . ' 268 Td (' . self::esc($recipientName) . ') Tj ET';
        // Gold underline beneath name
        $s[] = '0.784 0.608 0.235 RG';
        $s[] = '1.1 w';
        $s[] = '186 259 m 656 259 l S';

        // 12. "for successfully completing the"
        $s[] = '0.278 0.333 0.412 rg';
        $subText = 'for successfully completing the';
        $s[] = 'BT /F1 11.5 Tf ' . self::centerTextX($subText, 11.5, false) . ' 238 Td (' . self::esc($subText) . ') Tj ET';

        // 13. Purpose Checkbox Pills (INTERNSHIP / COURSE / PROJECT)
        $purposes = ['Internship', 'Course', 'Project'];
        $boxW = 118.0;
        $boxH = 26.0;
        $gap = 20.0;
        $totalW = count($purposes) * $boxW + (count($purposes) - 1) * $gap;
        $startX = (self::PAGE_W - $totalW) / 2.0;
        $boxY = 203.0;

        foreach ($purposes as $idx => $label) {
            $bx = $startX + $idx * ($boxW + $gap);
            $isActive = strcasecmp($purpose, $label) === 0;

            if ($isActive) {
                $s[] = '0.059 0.090 0.325 rg';
                $s[] = self::roundRectPath($bx, $boxY, $boxW, $boxH, 5) . ' f';
                $s[] = '0.784 0.608 0.235 RG';
                $s[] = '1.1 w';
                $s[] = self::roundRectPath($bx, $boxY, $boxW, $boxH, 5) . ' S';
                // Filled gold check square
                $s[] = '0.784 0.608 0.235 rg';
                $s[] = self::roundRectPath($bx + 10, $boxY + 6.5, 13, 13, 2.5) . ' f';
                // Navy vector checkmark
                $s[] = '0.059 0.090 0.325 RG';
                $s[] = '1.8 w';
                $s[] = sprintf('%.1f %.1f m %.1f %.1f l %.1f %.1f l S', $bx + 13, $boxY + 13, $bx + 15.6, $boxY + 10.2, $bx + 20.4, $boxY + 16);
                // White label
                $s[] = '1 1 1 rg';
            } else {
                $s[] = '1 1 1 rg';
                $s[] = self::roundRectPath($bx, $boxY, $boxW, $boxH, 5) . ' f';
                $s[] = '0.780 0.824 0.961 RG';
                $s[] = '0.9 w';
                $s[] = self::roundRectPath($bx, $boxY, $boxW, $boxH, 5) . ' S';
                // Empty checkbox square
                $s[] = '0.580 0.639 0.722 RG';
                $s[] = '1.0 w';
                $s[] = self::roundRectPath($bx + 10, $boxY + 6.5, 13, 13, 2.5) . ' S';
                // Muted navy label
                $s[] = '0.278 0.333 0.412 rg';
            }

            $upper = strtoupper($label);
            $s[] = 'BT /F2 10.5 Tf ' . ($bx + 30) . ' ' . ($boxY + 9.2) . ' Td (' . $upper . ') Tj ET';
        }

        // 14. Course / Internship Name ("on  <Course Name>")
        $courseFontSize = 15.5;
        if (strlen($courseName) > 42) {
            $courseFontSize = 13.0;
        }
        if (strlen($courseName) > 60) {
            $courseFontSize = 11.0;
        }
        $s[] = '0.278 0.333 0.412 rg';
        $s[] = 'BT /F1 11.5 Tf 138 175 Td (on) Tj ET';
        $s[] = '0.149 0.220 0.659 rg';
        $courseCenterX = max(168.0, self::centerTextX($courseName, $courseFontSize, true));
        $s[] = 'BT /F2 ' . $courseFontSize . ' Tf ' . $courseCenterX . ' 175 Td (' . self::esc($courseName) . ') Tj ET';
        $s[] = '0.820 0.855 0.965 RG';
        $s[] = '0.9 w';
        $s[] = '162 168 m 696 168 l S';

        // 15. Dates: "from [start] to [end]"
        $s[] = '0.278 0.333 0.412 rg';
        $s[] = 'BT /F1 11 Tf 214 143 Td (from) Tj ET';
        $s[] = '0.059 0.090 0.325 rg';
        $s[] = 'BT /F2 11.5 Tf ' . self::centerAt(320, $fromDate, 11.5, true) . ' 143 Td (' . self::esc($fromDate) . ') Tj ET';
        $s[] = '0.820 0.855 0.965 RG';
        $s[] = '0.9 w';
        $s[] = '252 137 m 388 137 l S';

        $s[] = '0.278 0.333 0.412 rg';
        $s[] = 'BT /F1 11 Tf 414 143 Td (to) Tj ET';
        $s[] = '0.059 0.090 0.325 rg';
        $s[] = 'BT /F2 11.5 Tf ' . self::centerAt(512, $toDate, 11.5, true) . ' 143 Td (' . self::esc($toDate) . ') Tj ET';
        $s[] = '0.820 0.855 0.965 RG';
        $s[] = '0.9 w';
        $s[] = '444 137 m 580 137 l S';

        // 16. Closing text verbatim from sample image
        $line1 = 'During the session the performance of the candidate was found to be good.';
        $line2 = 'We congratulate them on this accomplishment and wish them continued success in their future endeavors.';
        $s[] = '0.200 0.255 0.333 rg';
        $s[] = 'BT /F1 10.2 Tf ' . self::centerTextX($line1, 10.2, false) . ' 111 Td (' . self::esc($line1) . ') Tj ET';
        $s[] = 'BT /F1 10.2 Tf ' . self::centerTextX($line2, 10.2, false) . ' 96 Td (' . self::esc($line2) . ') Tj ET';

        // 17. Footer Row (Date Of Issue | Contact Strip | Authorized Signatory)
        // Left: Date Of Issue
        $s[] = '0.059 0.090 0.325 rg';
        $s[] = 'BT /F2 10.5 Tf ' . self::centerAt(142, $issueDate, 10.5, true) . ' 63 Td (' . self::esc($issueDate) . ') Tj ET';
        $s[] = '0.784 0.608 0.235 RG';
        $s[] = '0.9 w';
        $s[] = '74 57 m 210 57 l S';
        $s[] = '0.278 0.333 0.412 rg';
        $s[] = 'BT /F2 9 Tf ' . self::centerAt(142, 'Date Of Issue', 9, true) . ' 44 Td (Date Of Issue) Tj ET';

        // Center: Sample Contact Info
        $contact1 = 'PLACE: Surandai   |   CONNECT: contact@pcstech.in';
        $contact2 = 'SEARCH: www.pcstech.in   |   /pcstechsurandai';
        $s[] = '0.149 0.220 0.659 rg';
        $s[] = 'BT /F2 7.8 Tf ' . self::centerAt(421, $contact1, 7.8, true) . ' 57 Td (' . self::esc($contact1) . ') Tj ET';
        $s[] = '0.392 0.455 0.545 rg';
        $s[] = 'BT /F1 7.6 Tf ' . self::centerAt(421, $contact2, 7.6, false) . ' 45 Td (' . self::esc($contact2) . ') Tj ET';

        // Right: Authorized Signatory
        $s[] = '0.059 0.090 0.325 rg';
        $s[] = 'BT /F4 12 Tf ' . self::centerAt(700, 'PCS Software Solutions', 12, true, true) . ' 63 Td (PCS Software Solutions) Tj ET';
        $s[] = '0.784 0.608 0.235 RG';
        $s[] = '0.9 w';
        $s[] = '624 57 m 776 57 l S';
        $s[] = '0.278 0.333 0.412 rg';
        $s[] = 'BT /F2 9 Tf ' . self::centerAt(700, 'Authorized Signatory', 9, true) . ' 44 Td (Authorized Signatory) Tj ET';

        // Optional Revoked Stamp
        if ($isRevoked) {
            $s[] = '0.882 0.114 0.282 RG';
            $s[] = '3 w';
            $s[] = '318 248 206 54 re S';
            $s[] = '0.882 0.114 0.282 rg';
            $s[] = 'BT /F2 30 Tf ' . self::centerTextX('REVOKED', 30, true) . ' 264 Td (REVOKED) Tj ET';
        }

        $contentStream = implode("\n", $s);

        return self::assemblePdf($contentStream, $logoJpegData);
    }

    /**
     * @param  array{data: string, width: int, height: int}|null  $logoJpeg
     */
    private static function assemblePdf(string $contentStream, ?array $logoJpeg): string
    {
        $objects = [];
        $objects[1] = "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n";
        $objects[2] = "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n";

        $xObjects = $logoJpeg ? ' /XObject << /ImLogo 8 0 R >>' : '';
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
     * Load PNG logo and flatten cleanly onto the header background tint as JPEG for PDF embedding.
     *
     * @return array{data: string, width: int, height: int}|null
     */
    private static function loadLogoJpeg(string $path, int $targetSize = 240): ?array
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
            // Match header tint #F6F8FE
            $bg = imagecolorallocate($canvas, 246, 248, 254);
            imagefill($canvas, 0, 0, $bg);
            imagealphablending($canvas, true);

            // Preserve aspect ratio centered inside square canvas
            $scale = min($targetSize / max(1, $srcW), $targetSize / max(1, $srcH));
            $dstW = (int) round($srcW * $scale);
            $dstH = (int) round($srcH * $scale);
            $dstX = (int) round(($targetSize - $dstW) / 2);
            $dstY = (int) round(($targetSize - $dstH) / 2);

            imagecopyresampled($canvas, $src, $dstX, $dstY, 0, 0, $dstW, $dstH, $srcW, $srcH);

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

    private static function estimateWidth(string $text, float $fontSize, bool $bold = false, bool $serif = false): float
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

        return $sum * $fontSize;
    }

    private static function centerTextX(string $text, float $fontSize, bool $bold = false, bool $serif = false): string
    {
        $w = self::estimateWidth($text, $fontSize, $bold, $serif);

        return number_format((self::PAGE_W - $w) / 2.0, 2, '.', '');
    }

    private static function centerAt(float $centerX, string $text, float $fontSize, bool $bold = false, bool $serif = false): string
    {
        $w = self::estimateWidth($text, $fontSize, $bold, $serif);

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

    private static function diamondPath(float $cx, float $cy, float $r): string
    {
        return sprintf(
            '%.2f %.2f m %.2f %.2f l %.2f %.2f l %.2f %.2f l h',
            $cx, $cy + $r,
            $cx + $r, $cy,
            $cx, $cy - $r,
            $cx - $r, $cy
        );
    }

    private static function starburstPath(float $cx, float $cy, float $outerR, float $innerR, int $points): string
    {
        $cmds = [];
        $total = $points * 2;
        for ($i = 0; $i < $total; $i++) {
            $angle = (M_PI * 2 * $i) / $total;
            $rad = ($i % 2 === 0) ? $outerR : $innerR;
            $px = $cx + cos($angle) * $rad;
            $py = $cy + sin($angle) * $rad;
            $cmds[] = sprintf('%.2f %.2f %s', $px, $py, $i === 0 ? 'm' : 'l');
        }
        $cmds[] = 'h';

        return implode(' ', $cmds);
    }
}
