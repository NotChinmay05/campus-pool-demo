import nodemailer, { type Transporter } from 'nodemailer';
import type { EmailOtpMessage, Mailer } from './types.js';

/**
 * Nodemailer with an Ethereal test account (APP.md 6.1). The account is created
 * lazily so the API starts even when the machine is offline; the OTP is always
 * logged to the server console as well.
 */
export function createEtherealMailer(): Mailer {
  let transportPromise: Promise<Transporter> | undefined;

  const getTransport = (): Promise<Transporter> => {
    transportPromise ??= (async () => {
      const account = await nodemailer.createTestAccount();
      return nodemailer.createTransport({
        host: account.smtp.host,
        port: account.smtp.port,
        secure: account.smtp.secure,
        auth: { user: account.user, pass: account.pass },
      });
    })();
    return transportPromise;
  };

  return {
    async sendEmailOtp({ to, code, expiresInMinutes }: EmailOtpMessage) {
      const transport = await getTransport();
      const info = await transport.sendMail({
        from: 'Campus Pool <no-reply@campus-pool.local>',
        to,
        subject: `Your Campus Pool code: ${code}`,
        text: [
          `Your Campus Pool verification code is ${code}.`,
          `It expires in ${expiresInMinutes} minutes.`,
          'If you did not request this code, you can ignore this email.',
        ].join('\n'),
      });
      const preview = nodemailer.getTestMessageUrl(info);
      return preview ? { previewUrl: preview } : {};
    },
  };
}
