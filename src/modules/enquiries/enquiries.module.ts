import { Module } from '@nestjs/common';

import { PrismaModule } from '../../prisma/prisma.module';
import { CustomersModule } from '../customers/customers.module';
import { NotificationsModule } from '../notifications/notifications.module';

import { EnquiryController } from './enquiries.controller';
import { EnquiryService } from './enquiries.service';

@Module({
  imports: [PrismaModule, CustomersModule, NotificationsModule],
  controllers: [EnquiryController],
  providers: [EnquiryService],
  exports: [EnquiryService],
})
export class EnquiryModule {}
