import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { CustomerType, LeadSource, PaymentStatus, Prisma, QuotationStatus } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { CustomerResolutionService } from '../customers/customer-resolution.service';
import {
  normalizeInvoiceStatus,
  normalizePaymentStatus,
  normalizeUnit,
} from '../../shared/utils/enum-normalizers';
import { CreateInvoiceDto, InvoiceItemDto } from './dto/create-invoice.dto';
import { UpdateInvoiceDto } from './dto/update-invoice.dto';

const invoiceInclude = { InvoiceItem: true, Customer: true } satisfies Prisma.InvoiceInclude;

type InvoiceWithItems = Prisma.InvoiceGetPayload<{
  include: typeof invoiceInclude;
}>;

@Injectable()
export class InvoicesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly customerResolution: CustomerResolutionService,
  ) {}

  async findAll() {
    const invoices = await this.prisma.invoice.findMany({
      include: invoiceInclude,
      orderBy: { createdAt: 'desc' },
    });
    return invoices.map((invoice) => this.toFrontendInvoice(invoice));
  }

  async findOne(id: string) {
    const invoice = await this.prisma.invoice.findUnique({
      where: { id },
      include: invoiceInclude,
    });

    if (!invoice) {
      throw new NotFoundException('Invoice not found');
    }

    return this.toFrontendInvoice(invoice);
  }

  async create(dto: CreateInvoiceDto) {
    this.assertEwayBillDate(dto.ewayBillNo, dto.dated);
    const items = dto.items ?? [];
    this.assertUniqueProductItems(items);
    const subtotal = this.calculateSubtotal(items);
    const cgst = dto.cgst ?? 0;
    const sgst = dto.sgst ?? 0;
    const igst = dto.igst ?? 0;
    const roundedOff = dto.roundedOff ?? 0;
    const total = roundMoney(subtotal + cgst + sgst + igst + roundedOff);
    const paymentStatus = normalizePaymentStatus(dto.paymentStatus);

    const invoice = await this.prisma.transaction(async (tx) => {
      const invoiceNumber = await this.generateInvoiceNumber(tx);
      const customerId = await this.findOrCreateInvoiceCustomer(tx, dto, paymentStatus);
      const sourceQuotation = dto.quotationId
        ? await tx.quotation.findUnique({ where: { id: dto.quotationId }, select: { id: true, quotationNumber: true } })
        : null;
      if (dto.quotationId && !sourceQuotation) {
        throw new NotFoundException('Source quotation not found');
      }

      const invoice = await tx.invoice.create({
        data: {
          id: randomUUID(),
          invoiceNumber,
          customerName: dto.customerName ?? '',
          email: dto.email ?? dto.customerEmail,
          phone: dto.phone,
          company: dto.company,
          address: dto.address ?? null,
          gstNumber: dto.gstNumber?.trim().toUpperCase() || null,
          customerId,
          quotationId: sourceQuotation?.id ?? null,
          quotationNumber: sourceQuotation?.quotationNumber ?? dto.quotationNumber ?? null,
          subtotal,
          cgst,
          sgst,
          total,
          roundedOff,
          paymentStatus,
          status: normalizeInvoiceStatus(dto.status),
          showLogo: dto.showLogo ?? false,
          ewayBillNo: dto.ewayBillNo,
          transport: dto.transport,
          vehicleNo: dto.vehicleNo,
          station: dto.station,
          placeOfSupply: dto.placeOfSupply,
          dated: dto.dated ? new Date(dto.dated) : null,
          igst,
          updatedAt: new Date(),
          InvoiceItem: { create: items.map((item) => this.itemWrite(item)) },
        },
        include: invoiceInclude,
      });

      if (sourceQuotation) {
        await tx.quotation.update({
          where: { id: sourceQuotation.id },
          data: { status: QuotationStatus.ACCEPTED },
        });
      }
      return invoice;
    });

    return this.toFrontendInvoice(invoice);
  }

  async update(id: string, dto: UpdateInvoiceDto) {
    await this.ensureExists(id);
    this.assertEwayBillDate(dto.ewayBillNo, dto.dated);
    const items = dto.items;
    if (items) this.assertUniqueProductItems(items);
    const subtotal = items ? this.calculateSubtotal(items) : undefined;
    const cgst = dto.cgst;
    const sgst = dto.sgst;
    const igst = dto.igst;

    const invoice = await this.prisma.transaction(async (tx) => {
      const existing = await tx.invoice.findUnique({
        where: { id },
        select: { roundedOff: true },
      });
      if (items) {
        await tx.invoiceItem.deleteMany({ where: { invoiceId: id } });
      }

      const customerId = await this.findOrCreateInvoiceCustomer(
        tx,
        dto,
        dto.paymentStatus ? normalizePaymentStatus(dto.paymentStatus) : PaymentStatus.UNPAID,
      );
      const roundedOff = dto.roundedOff ?? existing?.roundedOff ?? 0;

      return tx.invoice.update({
        where: { id },
        data: {
          customerName: dto.customerName,
          email: dto.email ?? dto.customerEmail,
          phone: dto.phone,
          company: dto.company,
          address: dto.address,
          gstNumber: dto.gstNumber === undefined ? undefined : dto.gstNumber?.trim().toUpperCase() || null,
          customerId,
          subtotal,
          cgst,
          sgst,
          total:
            subtotal !== undefined
              ? roundMoney(subtotal + (cgst ?? 0) + (sgst ?? 0) + (igst ?? 0) + roundedOff)
              : undefined,
          roundedOff: dto.roundedOff,
          paymentStatus: dto.paymentStatus
            ? normalizePaymentStatus(dto.paymentStatus)
            : undefined,
          status: dto.status ? normalizeInvoiceStatus(dto.status) : undefined,
          showLogo: dto.showLogo,
          ewayBillNo: dto.ewayBillNo,
          transport: dto.transport,
          vehicleNo: dto.vehicleNo,
          station: dto.station,
          placeOfSupply: dto.placeOfSupply,
          dated: dto.dated === undefined ? undefined : dto.dated ? new Date(dto.dated) : null,
          igst,
          InvoiceItem: items
            ? { create: items.map((item) => this.itemWrite(item)) }
            : undefined,
        },
        include: invoiceInclude,
      });
    });

    return this.toFrontendInvoice(invoice);
  }

  async cancel(id: string) {
    await this.ensureExists(id);
    const invoice = await this.prisma.invoice.update({
      where: { id },
      data: { status: 'CANCELLED' },
      include: invoiceInclude,
    });
    return this.toFrontendInvoice(invoice);
  }

  async remove(id: string) {
    await this.cancel(id);
    return { id, deleted: true };
  }

  private async ensureExists(id: string): Promise<void> {
    const exists = await this.prisma.invoice.findUnique({
      where: { id },
      select: { id: true },
    });

    if (!exists) {
      throw new NotFoundException('Invoice not found');
    }
  }

  private async generateInvoiceNumber(tx: Prisma.TransactionClient = this.prisma): Promise<string> {
    const year = new Date().getFullYear();
    const count = await tx.invoice.count({
      where: {
        createdAt: {
          gte: new Date(`${year}-01-01T00:00:00.000Z`),
          lt: new Date(`${year + 1}-01-01T00:00:00.000Z`),
        },
      },
    });
    return `INV-${year}-${String(count + 1).padStart(4, '0')}`;
  }

  private itemWrite(item: InvoiceItemDto) {
    const price = item.unitPrice ?? item.price ?? 0;
    const quantity = item.quantity ?? 1;
    const discount = item.discount ?? 0;
    const gross = quantity * price;
    const lineTotal = roundMoney(gross - gross * (discount / 100));

    return {
      id: randomUUID(),
      productId: item.productId ?? null,
      variantId: item.variantId ?? null,
      name: item.name ?? item.description ?? 'Item',
      variant: item.variant,
      quantity,
      unit: normalizeUnit(item.unit),
      price,
      discount,
      gstPercent: item.gstPercent,
      total: lineTotal,
    };
  }

  private calculateSubtotal(items: InvoiceItemDto[]): number {
    return roundMoney(items.reduce((sum, item) => {
      const price = item.unitPrice ?? item.price ?? 0;
      const quantity = item.quantity ?? 1;
      const gross = quantity * price;
      return sum + roundMoney(gross - gross * ((item.discount ?? 0) / 100));
    }, 0));
  }

  private async findOrCreateInvoiceCustomer(
    tx: Prisma.TransactionClient,
    dto: Partial<CreateInvoiceDto>,
    paymentStatus: PaymentStatus,
  ): Promise<string | undefined> {
    const targetType =
      paymentStatus === PaymentStatus.PAID || paymentStatus === PaymentStatus.PARTIAL
        ? CustomerType.CUSTOMER
        : CustomerType.LEAD;
    return this.customerResolution.resolve(tx, {
      customerId: dto.customerId,
      name: dto.customerName,
      email: dto.email ?? dto.customerEmail,
      phone: dto.phone,
      company: dto.company,
      address: dto.address,
      gstNumber: dto.gstNumber,
    }, {
      targetType,
      leadSource: LeadSource.MANUAL,
      fallbackName: 'Invoice Customer',
    });
  }

  private assertUniqueProductItems(items: InvoiceItemDto[]) {
    const seen = new Set<string>();
    for (const item of items) {
      if (!item.productId) continue;
      const key = `${item.productId}:${item.variantId || 'base'}`;
      if (seen.has(key)) {
        throw new BadRequestException('The same product or product variant cannot be added more than once.');
      }
      seen.add(key);
    }
  }

  private assertEwayBillDate(ewayBillNo?: string | null, dated?: string | null): void {
    if (ewayBillNo?.trim() && !dated) {
      throw new BadRequestException('Dated is required when E-Way Bill No. is provided');
    }
  }

  private toFrontendInvoice(invoice: InvoiceWithItems) {
    return {
      id: invoice.id,
      invoiceNumber: invoice.invoiceNumber,
      customerName: invoice.customerName,
      customerEmail: invoice.email,
      email: invoice.email,
      phone: invoice.phone,
      company: invoice.company,
      address: invoice.address,
      gstNumber: invoice.gstNumber,
      customerId: invoice.customerId,
      quotationId: invoice.quotationId,
      quotationNumber: invoice.quotationNumber,
      subtotal: invoice.subtotal,
      cgst: invoice.cgst ?? 0,
      sgst: invoice.sgst ?? 0,
      total: invoice.total,
      roundedOff: invoice.roundedOff,
      paymentStatus: invoice.paymentStatus.toLowerCase(),
      status: invoice.status.toLowerCase(),
      showLogo: invoice.showLogo,
      ewayBillNo: invoice.ewayBillNo,
      transport: invoice.transport,
      vehicleNo: invoice.vehicleNo,
      station: invoice.station,
      placeOfSupply: invoice.placeOfSupply,
      dated: invoice.dated,
      igst: invoice.igst ?? 0,
      createdAt: invoice.createdAt,
      items: invoice.InvoiceItem.map((item) => ({
        id: item.id,
        productId: item.productId,
        variantId: item.variantId,
        name: item.name,
        description: item.name,
        variant: item.variant,
        quantity: item.quantity,
        unit: item.unit.toLowerCase(),
        unitPrice: item.price,
        price: item.price,
        discount: item.discount,
        gstPercent: item.gstPercent,
        total: item.total,
      })),
    };
  }
}

function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}
