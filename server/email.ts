const BREVO_API_URL = 'https://api.brevo.com/v3/smtp/email';

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function isEmailServiceConfigured(): boolean {
  const apiKey = (process.env.BREVO_API_KEY || '').trim();
  const senderEmail = (process.env.BREVO_SENDER_EMAIL || '').trim();
  return Boolean(apiKey && senderEmail);
}

async function sendBrevoEmail(
  recipientEmail: string,
  recipientName: string,
  subject: string,
  htmlBody: string,
  textBody?: string,
): Promise<void> {
  const recipient = (recipientEmail || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient) || recipient.length > 254) {
    throw new Error('Email delivery failed');
  }
  const apiKey = (process.env.BREVO_API_KEY || '').trim();
  const senderEmail = (process.env.BREVO_SENDER_EMAIL || '').trim();
  const senderName = (process.env.BREVO_SENDER_NAME || 'Kuberix').trim() || 'Kuberix';

  if (!(apiKey && senderEmail)) {
    throw new Error('Email service is not configured.');
  }
  if (process.env.NODE_ENV === 'test' && process.env.KUBERIX_TEST_REAL_EMAIL !== '1') {
    return;
  }

  const targetUrl =
    process.env.NODE_ENV === 'test' && process.env.KUBERIX_TEST_BREVO_URL
      ? process.env.KUBERIX_TEST_BREVO_URL
      : BREVO_API_URL;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10_000);
  try {
    const resp = await fetch(targetUrl, {
      method: 'POST',
      headers: {
        accept: 'application/json',
        'api-key': apiKey,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        sender: { name: senderName, email: senderEmail },
        to: [{ email: recipient, name: (recipientName || recipient).slice(0, 100) }],
        subject,
        htmlContent: htmlBody,
        ...(textBody ? { textContent: textBody } : {}),
      }),
      signal: controller.signal,
    });
    if (!resp.ok) {
      throw new Error('Email delivery failed');
    }
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error('Email provider timed out. Please retry shortly.');
    }
    throw err;
  } finally {
    clearTimeout(timeout);
  }
}

export async function sendPasswordResetEmail(
  recipientEmail: string,
  recipientName: string,
  otpCode: string,
): Promise<void> {
  const safeName = escapeHtml(recipientName || 'there');
  const safeOtp = escapeHtml(otpCode);
  const htmlBody = `
    <div style="font-family: 'Segoe UI', Arial, sans-serif; max-width: 480px; margin: 0 auto; background: #faf8f5; padding: 24px; border-radius: 16px; border: 1px solid #e5e0d8; color: #1c1917;">
      <div style="text-align: center; margin-bottom: 18px;">
        <h2 style="margin: 0; font-size: 20px; color: #1c1917;">Kuberix Password Reset</h2>
      </div>
      <p style="font-size: 14px; line-height: 1.5; margin: 0 0 14px;">Hi ${safeName},</p>
      <p style="font-size: 14px; line-height: 1.5; margin: 0 0 18px;">
        Use the 6-digit verification code below to set a new password for your Kuberix account:
      </p>
      <div style="background: #ffffff; border: 1px dashed #d4a017; border-radius: 12px; padding: 16px; text-align: center; margin-bottom: 18px;">
        <span style="font-size: 28px; font-weight: 800; letter-spacing: 6px; color: #b45309;">${safeOtp}</span>
      </div>
      <p style="font-size: 12.5px; color: #57534e; line-height: 1.5; margin: 0;">
        This code expires in <strong>10 minutes</strong>. If you did not request a password reset, you can safely ignore this email.
      </p>
    </div>
  `;
  await sendBrevoEmail(
    recipientEmail,
    recipientName,
    'Your Kuberix password reset code',
    htmlBody,
    `Hi ${recipientName || 'there'}, your Kuberix password reset code is ${otpCode}. It expires in 10 minutes. If you did not request this, ignore this email.`,
  );
}

export async function sendContactVerificationEmail(
  recipientEmail: string,
  recipientName: string,
  otpCode: string,
): Promise<void> {
  const safeName = escapeHtml(recipientName || 'there');
  const safeOtp = escapeHtml(otpCode);
  const htmlBody = `
    <div style="font-family: 'Segoe UI', Arial, sans-serif; max-width: 480px; margin: 0 auto; background: #faf8f5; padding: 24px; border-radius: 16px; border: 1px solid #e5e0d8; color: #1c1917;">
      <div style="text-align: center; margin-bottom: 18px;">
        <h2 style="margin: 0; font-size: 20px; color: #1c1917;">Verify Your Kuberix Email</h2>
      </div>
      <p style="font-size: 14px; line-height: 1.5; margin: 0 0 14px;">Hi ${safeName},</p>
      <p style="font-size: 14px; line-height: 1.5; margin: 0 0 18px;">
        Enter this 6-digit verification code in Kuberix to confirm ownership of this email address:
      </p>
      <div style="background: #ffffff; border: 1px dashed #d9481c; border-radius: 12px; padding: 16px; text-align: center; margin-bottom: 18px;">
        <span style="font-size: 28px; font-weight: 800; letter-spacing: 6px; color: #b53a14;">${safeOtp}</span>
      </div>
      <p style="font-size: 12.5px; color: #57534e; line-height: 1.5; margin: 0;">
        This code expires in <strong>15 minutes</strong>. If you did not request this verification, you can safely ignore this email.
      </p>
    </div>
  `;
  await sendBrevoEmail(
    recipientEmail,
    recipientName,
    'Verify your Kuberix email address',
    htmlBody,
    `Hi ${recipientName || 'there'}, your Kuberix email verification code is ${otpCode}. It expires in 15 minutes. If you did not request this, ignore this email.`,
  );
}
