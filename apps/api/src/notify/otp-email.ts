/** Coloured HTML for the login / reset code email (inline CSS and tables, so mail clients render it). */
const esc = (s: string) => s.replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]!);

export function otpEmail(opts: { code: string; minutes: number; purpose: 'login' | 'reset' }): { subject: string; text: string; html: string } {
  const { code, minutes, purpose } = opts;
  const reset = purpose === 'reset';
  const title = reset ? 'Şifrənin bərpası' : 'Giriş təsdiqi';
  const lead = reset
    ? 'Şifrənizi bərpa etmək üçün aşağıdakı kodu daxil edin. Sonra yeni şifrə yaradacaqsınız.'
    : 'Hesabınıza daxil olmaq üçün aşağıdakı təsdiq kodunu daxil edin.';
  const subject = reset ? `Market AI şifrə bərpası kodu: ${code}` : `Market AI giriş kodu: ${code}`;
  const text =
    `${title}\n\nKodunuz: ${code}\nKod ${minutes} dəqiqə etibarlıdır.\n\n` +
    `Your Market AI ${reset ? 'password reset' : 'login'} code: ${code} (valid ${minutes} minutes).\n\n` +
    `Bu sorğunu siz etməmisinizsə, bu emaili nəzərə almayın və şifrənizi dəyişin.`;
  const html = `<!doctype html><html><body style="margin:0;padding:0;background:#eef3fb">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:#eef3fb">Kodunuz: ${esc(code)} · ${minutes} dəqiqə etibarlıdır</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef3fb;padding:28px 12px"><tr><td align="center">
<table role="presentation" width="520" cellpadding="0" cellspacing="0" style="max-width:520px;width:100%;background:#ffffff;border-radius:20px;overflow:hidden;box-shadow:0 10px 30px rgba(15,42,92,.12);font-family:'Segoe UI',Arial,sans-serif">
<tr><td style="background:linear-gradient(135deg,#0f2a5c 0%,#1d5fd6 55%,#19b9a6 100%);background-color:#1d5fd6;padding:30px 32px">
<table role="presentation" cellpadding="0" cellspacing="0"><tr>
<td style="width:44px;height:44px;background:#ffffff;border-radius:12px;text-align:center;font:800 20px/44px 'Segoe UI',Arial,sans-serif;color:#1d5fd6">M</td>
<td style="padding-left:12px;color:#ffffff;font:700 20px 'Segoe UI',Arial,sans-serif">Market AI</td></tr></table>
<div style="margin-top:22px;color:#ffffff;font:700 26px/1.25 'Segoe UI',Arial,sans-serif">${title}</div>
<div style="margin-top:6px;color:#d6e6ff;font:15px/1.5 'Segoe UI',Arial,sans-serif">${lead}</div>
</td></tr>
<tr><td style="padding:32px 32px 8px" align="center">
<div style="color:#5b6b8c;font:600 13px 'Segoe UI',Arial,sans-serif;letter-spacing:.08em;text-transform:uppercase">Təsdiq kodunuz</div>
<div style="margin:16px auto 0;display:inline-block;background:#f1f6ff;border:2px dashed #7aa7f5;border-radius:16px;padding:14px 26px"><span style="display:inline-block;font:800 38px/1.2 'Courier New',Consolas,monospace;letter-spacing:10px;padding-left:10px;color:#0f2a5c;-webkit-user-select:all;user-select:all">${esc(code)}</span></div>
<div style="margin-top:10px;color:#5b6b8c;font:13px 'Segoe UI',Arial,sans-serif">Kodu kopyalamaq üçün üzərinə iki dəfə toxunun / iki dəfə klikləyin</div>
<div style="margin:20px auto 0;display:inline-block;background:#e8f8f5;color:#0b7a6c;border-radius:999px;padding:7px 16px;font:600 13px 'Segoe UI',Arial,sans-serif">⏱ ${minutes} dəqiqə etibarlıdır</div>
</td></tr>
<tr><td style="padding:22px 32px 8px"><div style="background:#fff7e6;border-left:4px solid #f5a524;border-radius:8px;padding:12px 14px;color:#6b4a00;font:14px/1.5 'Segoe UI',Arial,sans-serif">Bu kodu heç kimlə bölüşməyin. Market AI əməkdaşları sizdən kod istəməz.</div></td></tr>
<tr><td style="padding:18px 32px 30px;color:#7a869f;font:13px/1.6 'Segoe UI',Arial,sans-serif">Bu sorğunu siz etməmisinizsə, bu emaili nəzərə almayın və şifrənizi dəyişin.<br>Your code is valid for ${minutes} minutes. If this wasn't you, ignore this email.</td></tr>
<tr><td style="background:#f6f9ff;padding:14px 32px;color:#94a0b8;font:12px 'Segoe UI',Arial,sans-serif;text-align:center">© Market AI · Ağıllı market idarəetməsi</td></tr>
</table></td></tr></table></body></html>`;
  return { subject, text, html };
}
