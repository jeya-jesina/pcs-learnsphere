<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>{{ $mailSubject }}</title>
</head>
<body style="margin:0;padding:0;background:#F5F7FF;font-family:'Inter',Arial,sans-serif;color:#171A35;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#F5F7FF;padding:32px 16px;">
    <tr>
      <td align="center">
        <table width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#FFFFFF;border:1px solid #E2E7FB;border-radius:18px;overflow:hidden;">
          <tr>
            <td style="background:linear-gradient(135deg,#11156B 0%,#2638A8 60%,#4F6BED 100%);padding:24px 32px;color:#FFFFFF;">
              <div style="font-size:12px;letter-spacing:1.4px;text-transform:uppercase;opacity:0.85;font-weight:700;">PCS LearnSphere</div>
              <h1 style="margin:6px 0 0;font-size:22px;line-height:1.3;font-weight:800;">{{ $heading }}</h1>
            </td>
          </tr>
          <tr>
            <td style="padding:28px 32px;">
              <p style="margin:0 0 16px;font-size:15px;font-weight:600;">Hello {{ $recipientName }},</p>
              @foreach($lines as $line)
                <p style="margin:0 0 12px;font-size:14px;line-height:1.6;color:#334155;">{{ $line }}</p>
              @endforeach

              @if($highlightBox)
                <div style="margin:20px 0;padding:16px 20px;background:#F5F7FF;border:1px solid #D8E1FB;border-radius:12px;font-family:monospace;font-size:13px;color:#11156B;white-space:pre-line;">{{ $highlightBox }}</div>
              @endif

              @if($actionUrl && $actionLabel)
                <div style="margin:24px 0 8px;">
                  <a href="{{ $actionUrl }}" style="display:inline-block;background:#2638A8;color:#FFFFFF;text-decoration:none;font-size:14px;font-weight:700;padding:12px 24px;border-radius:10px;">
                    {{ $actionLabel }}
                  </a>
                </div>
              @endif
            </td>
          </tr>
          <tr>
            <td style="padding:18px 32px;background:#F8FAFF;border-top:1px solid #EDF1FE;font-size:12px;color:#64748B;">
              Pavitha Consultancy Services (PCS) · Enterprise Multi-Tenant LMS
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
