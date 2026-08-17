import { Module } from '@nestjs/common';
import { CustomersController } from './customers.controller';
import { CustomersService } from './customers.service';
import { CustomerResolutionService } from './customer-resolution.service';

@Module({
  controllers: [CustomersController],
  providers: [CustomersService, CustomerResolutionService],
  exports: [CustomerResolutionService],
})
export class CustomersModule {}
