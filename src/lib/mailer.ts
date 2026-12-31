import { SendEmailCommand, SESv2Client } from '@aws-sdk/client-sesv2';
import { getS3Region } from './storage';

let sesClient: SESv2Client | null = null;

function getSesClient(): SESv2Client {
  if (!sesClient) {
    sesClient = new SESv2Client({
      region: process.env.SES_REGION?.trim() || getS3Region(),
      maxAttempts: 3,
    });
  }
  return sesClient;
}

export async function sendVerificationEmail(options: {
  toEmail: string;
  name: string;
  code: string;
}): Promise<{ deliveredViaSes: boolean; note?: string }> {
  const fromEmail = process.env.SES_FROM_EMAIL?.trim() || '';
  if (!fromEmail) {
    return {
      deliveredViaSes: false,
      note: 'SES_FROM_EMAIL is not configured yet. Showing your verification code here for testing.',
    };
  }

  try {
    await getSesClient().send(
      new SendEmailCommand({
        FromEmailAddress: fromEmail,
        Destination: { ToAddresses: [options.toEmail] },
        Content: {
          Simple: {
            Subject: { Data: `Your Snow Studio verification code: ${options.code}` },
            Body: {
              Text: {
                Data: `Hi ${options.name},\n\nYour Snow Studio email verification code is: ${options.code}\n\nThis code expires in 30 minutes.\n\nIf you did not request this, you can safely ignore this email.`,
              },
              Html: {
                Data: `<div style="font-family:system-ui,sans-serif;padding:24px;background:#0b1118;color:#f2f6fb;border-radius:12px;">
                  <h2 style="margin:0 0 12px;color:#3ab7c0;">Snow Studio</h2>
                  <p>Hi ${options.name},</p>
                  <p>Enter this 6-digit code to verify your email address:</p>
                  <div style="font-size:28px;letter-spacing:6px;font-weight:700;padding:14px 20px;background:#14202e;border-radius:8px;display:inline-block;color:#e9ad52;">${options.code}</div>
                  <p style="font-size:12px;color:#94a8bd;margin-top:16px;">Expires in 30 minutes.</p>
                </div>`,
              },
            },
          },
        },
      })
    );
    return { deliveredViaSes: true };
  } catch (err) {
    return {
      deliveredViaSes: false,
      note:
        err instanceof Error
          ? `SES could not send (likely Sandbox mode until recipient/sender is verified): ${err.message}`
          : 'SES delivery unavailable.',
    };
  }
}
