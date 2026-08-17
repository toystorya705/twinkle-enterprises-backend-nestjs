import { BadRequestException, Injectable } from '@nestjs/common';
import { EmailService } from '../email/email.service';

type ShareEmailInput = {
  file?: Express.Multer.File;
  kind?: string;
  documentId?: string;
  customerName?: string;
  recipients?: string;
  subject?: string;
  message?: string;
};

type ShareWhatsAppInput = {
  file?: Express.Multer.File;
  kind?: string;
  documentId?: string;
  customerName?: string;
  phone?: string;
  message?: string;
};

@Injectable()
export class DocumentsService {
  constructor(private readonly email: EmailService) {}

  async sendEmail(input: ShareEmailInput) {
    const file = this.assertPdf(input.file);
    const recipients = (input.recipients ?? '')
      .split(',')
      .map((recipient) => recipient.trim())
      .filter(Boolean);

    if (!recipients.length) {
      throw new BadRequestException('At least one email recipient is required');
    }

    const subject = input.subject || `${this.labelFor(input.kind)} ${input.documentId ?? ''}`.trim();
    const text = input.message || `Please find attached ${this.labelFor(input.kind).toLowerCase()}.`;
    const html = text.replace(/\n/g, '<br>');

    await Promise.all(
      recipients.map((to) =>
        this.email.sendWithAttachments({
          to,
          subject,
          text,
          html,
          attachments: [{
            filename: file.originalname || `${input.kind ?? 'document'}.pdf`,
            content: file.buffer,
            contentType: file.mimetype,
          }],
        }),
      ),
    );

    return { ok: true, channel: 'email', recipients };
  }

  async sendWhatsApp(input: ShareWhatsAppInput) {
    this.assertPdf(input.file);

    if (!input.phone?.trim()) {
      throw new BadRequestException('WhatsApp phone number is required');
    }

    return {
      ok: true,
      channel: 'whatsapp',
      queued: true,
      phone: input.phone.trim(),
      message: input.message ?? null,
    };
  }

  private assertPdf(file?: Express.Multer.File): Express.Multer.File {
    if (!file) {
      throw new BadRequestException('PDF file is required');
    }

    if (file.mimetype !== 'application/pdf') {
      throw new BadRequestException('Only PDF documents are supported');
    }

    return file;
  }

  private labelFor(kind?: string) {
    return kind === 'invoice' ? 'Invoice' : kind === 'catalogue' ? 'Catalogue' : 'Quotation';
  }
}
