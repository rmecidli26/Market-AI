import { Injectable, Logger } from '@nestjs/common';
import nodemailer, { type Transporter } from 'nodemailer';
import { loadEnv } from '../config/env';
import type { Tx } from '../common/db.service';

/**
 * Sends email through SMTP when SMTP_HOST is configured. Without it, messages are written to the
 * API log (development only) and recorded in email_outbox as 'logged_only', never as 'sent'.
 */
@Injectable()
export class MailService {
  private readonly log = new Logger('Mail');
  private readonly env = loadEnv();
  private readonly transport: Transporter | null = this.env.SMTP_HOST
    ? nodemailer.createTransport({
        host: this.env.SMTP_HOST,
        port: this.env.SMTP_PORT,
        secure: this.env.SMTP_SECURE,
        auth: this.env.SMTP_USER ? { user: this.env.SMTP_USER, pass: this.env.SMTP_PASS } : undefined,
      })
    : null;

  get configured(): boolean {
    return this.transport !== null;
  }

  /** secret: a value (OTP, temporary password) that is sent but replaced by •••• in the stored outbox copy. */
  async send(c: Tx, companyId: string | null, to: string, subject: string, body: string, secret?: string, html?: string): Promise<'sent' | 'failed' | 'logged_only'> {
    let status: 'sent' | 'failed' | 'logged_only' = 'logged_only';
    let error: string | null = null;
    if (this.transport) {
      try {
        await this.transport.sendMail({ from: this.env.SMTP_FROM, to, subject, text: body, html });
        status = 'sent';
      } catch (e) {
        status = 'failed';
        error = (e as Error).message;
        this.log.error(`Email to ${to} failed: ${error}`);
      }
    } else if (this.env.NODE_ENV !== 'production') {
      this.log.warn(`[DEV EMAIL, no SMTP configured] to=${to} subject="${subject}"\n${body}`);
    } else {
      this.log.error(`No SMTP configured; email to ${to} not delivered`);
    }
    await c.query(
      `INSERT INTO email_outbox (company_id, to_address, subject, body, status, error, sent_at)
       VALUES ($1, $2, $3, $4, $5, $6, CASE WHEN $5 = 'sent' THEN now() END)`,
      [companyId, to, secret ? subject.split(secret).join('••••') : subject, secret ? body.split(secret).join('••••') : body, status, error],
    );
    return status;
  }
}
