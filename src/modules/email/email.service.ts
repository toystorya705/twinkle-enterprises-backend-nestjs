import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import nodemailer, { Transporter } from 'nodemailer';

type MailInput = {
  to: string;
  subject: string;
  html: string;
  text: string;
  attachments?: Array<{
    filename: string;
    content: Buffer;
    contentType?: string;
  }>;
};

@Injectable()
export class EmailService {
  private readonly logger = new Logger(EmailService.name);
  private transporter?: Transporter;

  constructor(private readonly config: ConfigService) {}

  isConfigured(): boolean {
    return Boolean(
      this.config.get<string>('email.host') &&
      (this.config.get<string>('email.from') || this.config.get<string>('email.user')),
    );
  }

  async sendPasswordReset(to: string, resetUrl: string): Promise<void> {
    await this.send({
      to,
      subject: 'Reset your Twinkle Enterprises password',
      text: `Reset your password using this link: ${resetUrl}`,
      html: `<p>Reset your password using this secure link:</p><p><a href="${resetUrl}">Reset password</a></p><p>This link expires soon.</p>`,
    });
  }

  async sendUserInvitation(to: string, name: string, role: string, setupUrl: string): Promise<void> {
    const safeName = name || 'there';
    await this.send({
      to,
      subject: 'Set up your Twinkle Enterprises account',
      text: `Hi ${safeName}, your Twinkle Enterprises ${role} account is ready. Set your password here: ${setupUrl}`,
      html: [
        `<p>Hi ${safeName},</p>`,
        `<p>Your Twinkle Enterprises <strong>${role}</strong> account has been created.</p>`,
        `<p><a href="${setupUrl}">Set your password and activate your account</a></p>`,
        `<p>This secure link expires in 30 minutes. If you did not expect this invitation, you can ignore this email.</p>`,
      ].join(''),
    });
  }

  async sendVerification(to: string, verificationUrl: string): Promise<void> {
    await this.send({
      to,
      subject: 'Verify your Twinkle Enterprises email',
      text: `Verify your email using this link: ${verificationUrl}`,
      html: `<p>Verify your email address using this secure link:</p><p><a href="${verificationUrl}">Verify email</a></p>`,
    });
  }

  async sendWithAttachments(input: MailInput): Promise<void> {
    await this.send(input);
  }

  private async send(input: MailInput): Promise<void> {
    const host = this.config.get<string>('email.host');
    const user = this.config.get<string>('email.user');
    const from = this.config.get<string>('email.from') ?? user;

    if (!host || !from) {
      this.logger.warn(`Email not sent to ${input.to}; SMTP is not configured.`);
      return;
    }

    const transporter = this.getTransporter();
    try {
      await transporter.sendMail({ ...input, from });
    } catch (error) {
      const mailError = error as {
        code?: string;
        responseCode?: number;
        response?: string;
        command?: string;
        message?: string;
      };
      this.logger.error(
        `SMTP send failed for ${input.to}: code=${mailError.code ?? 'unknown'} responseCode=${mailError.responseCode ?? 'unknown'} command=${mailError.command ?? 'unknown'} response=${mailError.response ?? mailError.message ?? 'unknown'}`,
      );
      throw error;
    }
  }

  private getTransporter(): Transporter {
    if (this.transporter) {
      return this.transporter;
    }

    this.transporter = nodemailer.createTransport({
      host: this.config.getOrThrow<string>('email.host'),
      port: this.config.get<number>('email.port') ?? 587,
      secure: this.config.get<boolean>('email.secure') ?? false,
      auth: this.config.get<string>('email.user')
        ? {
            user: this.config.get<string>('email.user'),
            pass: this.config.get<string>('email.pass'),
          }
        : undefined,
    });
    return this.transporter;
  }
}
