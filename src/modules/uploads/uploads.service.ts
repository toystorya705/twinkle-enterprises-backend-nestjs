import { BadRequestException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

@Injectable()
export class UploadsService {
  constructor(private readonly config: ConfigService) {}

  describe(file: Express.Multer.File) {
    if (!file) {
      throw new BadRequestException('File is required');
    }

    const isVideo = file.mimetype.startsWith('video/');
    const maxSizeMb = isVideo
      ? this.config.get<number>('uploads.maxVideoUploadSizeMb') ?? 100
      : this.config.get<number>('uploads.maxImageUploadSizeMb') ?? 25;
    const maxBytes = maxSizeMb * 1024 * 1024;

    if (file.size > maxBytes) {
      throw new BadRequestException(`File is too large. Maximum ${isVideo ? 'video' : 'image'} upload size is ${maxSizeMb} MB.`);
    }

    const relativePath = `uploads/${file.filename}`;
    const publicBaseUrl = (this.config.get<string>('uploads.publicBaseUrl') ?? '').replace(/\/+$/, '');

    return {
      filename: file.filename,
      originalName: file.originalname,
      mimetype: file.mimetype,
      size: file.size,
      path: relativePath,
      relativePath,
      url: `${publicBaseUrl}/${relativePath}`,
    };
  }

  configForClient() {
    return {
      maxImageUploadSizeMb: this.config.get<number>('uploads.maxImageUploadSizeMb') ?? 25,
      maxVideoUploadSizeMb: this.config.get<number>('uploads.maxVideoUploadSizeMb') ?? 100,
      allowedMimeTypes: this.config.get<string[]>('uploads.allowedMimeTypes') ?? [],
    };
  }
}
