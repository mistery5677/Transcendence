import { Injectable, Logger } from '@nestjs/common';
import { MailerService } from '@nestjs-modules/mailer';

// Where the frontend is reachable; the reset link must point there
const APP_URL = (process.env.APP_URL ?? 'https://localhost:8443').replace(
  /\/+$/,
  '',
);
// Defaults to the SMTP account itself: providers like Gmail reject or rewrite
// a sender address the account does not own
const MAIL_FROM =
  process.env.MAIL_FROM ??
  (process.env.SMTP_USER
    ? `"Transcendence" <${process.env.SMTP_USER}>`
    : undefined);

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);

  constructor(private readonly mailer: MailerService) {}

  async sendResetPasswordEmail(email: string, token: string): Promise<void> {
    const url = `${APP_URL}/reset-password?token=${encodeURIComponent(token)}`;

    this.logger.log(`Sending password reset email to ${email}`);

    try {
      await this.mailer.sendMail({
        from: MAIL_FROM,
        to: email,
        subject: 'Reset your password',
        html: `
          <h2>Reset your password</h2>

          <p>Click the button below to reset your password.</p>

          <a href="${url}">Reset Password</a>

          <p>This link expires in 15 minutes.</p>
        `,
      });

      this.logger.log(`Password reset email sent to ${email}`);
    } catch (error) {
      this.logger.error(`Failed to send email to ${email}`, error);
      throw error;
    }
  }
}
