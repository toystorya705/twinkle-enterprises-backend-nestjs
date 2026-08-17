import { Body, Controller, Post, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { DocumentsService } from './documents.service';

@Controller('documents/share')
export class DocumentsController {
  constructor(private readonly documents: DocumentsService) {}

  @Post('email')
  @UseInterceptors(FileInterceptor('file', {
    storage: memoryStorage(),
    limits: { fileSize: 20 * 1024 * 1024, files: 1 },
  }))
  sendEmail(@UploadedFile() file: Express.Multer.File, @Body() body: Record<string, string>) {
    return this.documents.sendEmail({ ...body, file });
  }

  @Post('whatsapp')
  @UseInterceptors(FileInterceptor('file', {
    storage: memoryStorage(),
    limits: { fileSize: 20 * 1024 * 1024, files: 1 },
  }))
  sendWhatsApp(@UploadedFile() file: Express.Multer.File, @Body() body: Record<string, string>) {
    return this.documents.sendWhatsApp({ ...body, file });
  }
}
