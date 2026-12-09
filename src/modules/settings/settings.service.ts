import { BadRequestException, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { UpdateBusinessSettingsDto } from './dto/update-business-settings.dto';

@Injectable()
export class SettingsService {
  constructor(private readonly prisma: PrismaService) {}

  findAll() {
    return this.prisma.setting.findMany({ orderBy: { key: 'asc' } });
  }

  getBusiness() {
    return this.prisma.businessSettings.findFirst({ orderBy: { createdAt: 'asc' } });
  }

  async updateBusiness(dto: UpdateBusinessSettingsDto) {
    if (dto.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(dto.email)) {
      throw new BadRequestException('Enter a valid email address');
    }
    if (dto.phone && !/^\+?[0-9 ()-]{7,20}$/.test(dto.phone)) {
      throw new BadRequestException('Enter a valid phone number');
    }
    if (dto.gstin && !/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(dto.gstin.toUpperCase())) {
      throw new BadRequestException('Enter a valid GSTIN');
    }
    if (dto.ifscCode && !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(dto.ifscCode.toUpperCase())) {
      throw new BadRequestException('Enter a valid IFSC code');
    }
    const existing = await this.getBusiness();
    const data = { ...dto, gstin: dto.gstin?.toUpperCase(), ifscCode: dto.ifscCode?.toUpperCase(), updatedAt: new Date() };
    return existing
      ? this.prisma.businessSettings.update({ where: { id: existing.id }, data })
      : this.prisma.businessSettings.create({ data: { id: randomUUID(), ...data } });
  }
}
