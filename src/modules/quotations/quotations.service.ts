import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { CustomerType, DocumentType, LeadSource, Prisma, QuotationStatus } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import {
  normalizeQuotationStatus,
  normalizeUnit,
} from '../../shared/utils/enum-normalizers';
import {
  CreateQuotationDto,
  QuotationItemDto,
} from './dto/create-quotation.dto';
import { UpdateQuotationDto } from './dto/update-quotation.dto';
import { CustomerResolutionService } from '../customers/customer-resolution.service';
import {
  CreateCustomerDto
} from '../customers/dto/create-customer.dto';
import {
  UpdateCustomerDto
} from '../customers/dto/update-customer.dto';
import { NotificationsService } from '../notifications/notifications.service';
const quotationInclude = { QuotationItem: true, Customer: true, QuotationNote: true } satisfies Prisma.QuotationInclude;

type QuotationWithItems = Prisma.QuotationGetPayload<{
  include: typeof quotationInclude;
}>;

type QuotationTotalItem = {
  unitPrice?: number | null;
  price?: number | null;
  quantity?: number | null;
  discount?: number | null;
};

@Injectable()
export class QuotationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly customerResolution: CustomerResolutionService,
    private readonly config: ConfigService,
    private readonly notifications: NotificationsService,
  ) {}

  async findAll() {
    const quotations = await this.prisma.quotation.findMany({
      include: quotationInclude,
      orderBy: { createdAt: 'desc' },
    });
    return quotations.map((quotation) => this.toFrontendQuotation(quotation));
  }

  async findOne(id: string) {
    const quotation = await this.prisma.quotation.findUnique({
      where: { id },
      include: quotationInclude,
    });

    if (!quotation) {
      throw new NotFoundException('Quotation not found');
    }

    return this.toFrontendQuotation(quotation);
  }

  async create(dto: CreateQuotationDto) {
    const items = dto.items ?? [];
    this.assertUniqueProductItems(items);
    const totals = this.calculateTotals(items, dto);

    const quotation = await this.prisma.transaction(async (tx) => {
      const status = normalizeQuotationStatus(dto.status);
      const customerId =
        status === QuotationStatus.SENT
          ? await this.syncQuotationCustomer(tx, dto, items)
          : dto.customerId;

      return tx.quotation.create({
        data: {
          id: randomUUID(),
          quotationNumber: await this.nextQuotationNumber(tx),
          documentType: normalizeDocumentType(dto.documentType),
          customerName: dto.customerName ?? '',
          customerEmail: dto.customerEmail,
          customerPhone: dto.customerPhone,
          customerCountry: dto.customerCountry,
          customerId,
          subtotal: totals.subtotal,
          discountAmount: totals.discountAmount,
          discountPercent: totals.discountPercent,
          gstPercent: totals.gstPercent,
          gstAmount: totals.gstAmount,
          total: totals.grandTotal,
          grandTotal: totals.grandTotal,
          roundedOff: totals.roundedOff,
          pdfUrl: dto.pdfUrl ?? null,
          showGst: dto.showGst ?? false,
          showTerms: dto.showTerms ?? true,
          showCompanyBranding: dto.showCompanyBranding ?? false,
          companyGstNumber: dto.companyGstNumber ?? this.config.get<string>('company.gstNumber') ?? null,
          placeOfSupply: dto.placeOfSupply ?? null,
          createdById: dto.createdById ?? null,
          status,
          expiresAt: dto.expiresAt ? new Date(dto.expiresAt) : null,
          updatedAt: new Date(),
          QuotationItem: { create: items.map((item) => this.itemWrite(item)) },
        },
        include: quotationInclude,
      });
    });

    if (quotation.status === QuotationStatus.SENT) {
      void this.notifications.notifyAdmins({
        title: 'New quotation request',
        body: `${quotation.customerName || 'A customer'} submitted a quotation request.`,
        type: 'quotation.created',
        data: { quotationId: quotation.id, url: `/admin/quotations/${quotation.id}` },
      }).catch(() => undefined);
    }
    return this.toFrontendQuotation(quotation);
  }

  async update(id: string, dto: UpdateQuotationDto) {
    await this.ensureExists(id);
    const items = dto.items;
    if (items) this.assertUniqueProductItems(items);

    const quotation = await this.prisma.transaction(async (tx) => {
      if (items) {
        await tx.quotationItem.deleteMany({ where: { quotationId: id } });
      }

      const existing = await tx.quotation.findUnique({
        where: { id },
        include: { QuotationItem: true, Customer: true },
      });
      const status = dto.status ? normalizeQuotationStatus(dto.status) : existing?.status;
      const effectiveItems = items ?? existing?.QuotationItem.map((item) => ({
        productId: item.productId,
        variantId: item.variantId,
        name: item.name,
        sku: item.sku ?? undefined,
        variantLabel: item.variantLabel,
        image: item.image,
        description: item.description,
        quantity: item.quantity,
        unit: item.unit?.toLowerCase(),
        unitPrice: item.price,
        discount: item.discount ?? undefined,
        gstPercent: item.gstPercent ?? undefined,
        })) ?? [];
      const totals = this.calculateTotals(effectiveItems, dto, existing ?? undefined);
      const customerId =
        status === QuotationStatus.SENT
          ? await this.syncQuotationCustomer(tx, {
              ...dto,
              customerName: dto.customerName ?? existing?.customerName,
              customerEmail: dto.customerEmail ?? existing?.customerEmail ?? undefined,
              customerPhone:
                dto.customerPhone != null
                  ? String(dto.customerPhone)
                  : existing?.customerPhone != null
                  ? String(existing.customerPhone)
                  : undefined,
              customerCompany: dto.customerCompany ?? existing?.Customer?.company ?? undefined,
              customerGstNumber: dto.customerGstNumber ?? existing?.Customer?.gstNumber ?? undefined,
              customerCountry: dto.customerCountry ?? existing?.customerCountry ?? undefined,
              customerId: dto.customerId ?? existing?.customerId ?? undefined,
            }, effectiveItems)
          : dto.customerId;

      return tx.quotation.update({
        where: { id },
        data: {
          customerName: dto.customerName,
          documentType: dto.documentType ? normalizeDocumentType(dto.documentType) : undefined,
          customerEmail: dto.customerEmail,
          customerPhone: dto.customerPhone,
          customerCountry: dto.customerCountry,
          customerId,
          subtotal: totals.subtotal,
          discountAmount: totals.discountAmount,
          discountPercent: totals.discountPercent,
          gstPercent: totals.gstPercent,
          gstAmount: totals.gstAmount,
          total: totals.grandTotal,
          grandTotal: totals.grandTotal,
          roundedOff: totals.roundedOff,
          pdfUrl: dto.pdfUrl,
          showGst: dto.showGst,
          showTerms: dto.showTerms,
          showCompanyBranding: dto.showCompanyBranding,
          companyGstNumber: dto.companyGstNumber,
          placeOfSupply: dto.placeOfSupply,
          createdById: dto.createdById,
          status: dto.status ? status : undefined,
          expiresAt: dto.expiresAt ? new Date(dto.expiresAt) : undefined,
          QuotationItem: items
            ? { create: items.map((item) => this.itemWrite(item)) }
            : undefined,
        },
        include: quotationInclude,
      });
    });

    if (quotation.status !== QuotationStatus.DRAFT) {
      void this.notifications.notifyUserByEmail(quotation.customerEmail, {
        title: 'Quotation updated',
        body: `Your quotation ${quotation.quotationNumber} has been updated.`,
        type: 'quotation.updated',
        data: { quotationId: quotation.id, url: `/account/quotations/${quotation.id}` },
      }).catch(() => undefined);
    }
    return this.toFrontendQuotation(quotation);
  }

  async remove(id: string) {
    await this.ensureExists(id);
    await this.prisma.quotation.delete({ where: { id } });
    return { id, deleted: true };
  }

  private async ensureExists(id: string): Promise<void> {
    const exists = await this.prisma.quotation.findUnique({
      where: { id },
      select: { id: true },
    });

    if (!exists) {
      throw new NotFoundException('Quotation not found');
    }
  }

  private itemWrite(item: QuotationItemDto) {
    const price = item.unitPrice ?? item.price ?? 0;
    const quantity = item.quantity ?? 1;
    const discount = item.discount ?? 0;
    const gross = quantity * price;
    const total = Math.max(0, gross - gross * (discount / 100));
    return {
      id: randomUUID(),
      productId: item.productId ?? null,
      variantId: item.variantId ?? null,
      name: item.name,
      sku: item.sku,
      variantLabel: item.variantLabel ?? null,
      image: item.image ?? null,
      description: item.description ?? null,
      quantity,
      unit: item.unit ? normalizeUnit(item.unit) : null,
      price,
      discount,
      gstPercent: item.gstPercent ?? 18,
      total,
    };
  }

  private assertUniqueProductItems(items: QuotationItemDto[]) {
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

  private calculateSubtotal(items: QuotationTotalItem[]): number {
    return items.reduce((sum, item) => {
      const price = item.unitPrice ?? item.price ?? 0;
      const quantity = item.quantity ?? 1;
      const gross = quantity * price;
      return sum + Math.max(0, gross - gross * ((item.discount ?? 0) / 100));
    }, 0);
  }

  private calculateTotals(
    items: QuotationTotalItem[],
    dto: Partial<CreateQuotationDto>,
    existing?: Pick<QuotationWithItems, 'subtotal' | 'discountAmount' | 'discountPercent' | 'gstPercent' | 'gstAmount' | 'grandTotal' | 'total' | 'showGst' | 'roundedOff'>,
  ) {
    const subtotal = dto.subtotal ?? (items.length ? this.calculateSubtotal(items) : existing?.subtotal ?? 0);
    const discountPercent = dto.discountPercent ?? existing?.discountPercent ?? 0;
    const discountAmount = dto.discountAmount ?? existing?.discountAmount ?? (subtotal * discountPercent) / 100;
    const taxable = Math.max(subtotal - discountAmount, 0);
    const showGst = dto.showGst ?? existing?.showGst ?? false;
    const gstPercent = showGst ? dto.gstPercent ?? existing?.gstPercent ?? 18 : 0;
    const gstAmount = showGst ? dto.gstAmount ?? (taxable * gstPercent) / 100 : 0;
    const roundedOff = dto.roundedOff ?? existing?.roundedOff ?? 0;
    const grandTotal = dto.grandTotal ?? dto.total ?? (showGst ? taxable + gstAmount : taxable) + roundedOff;

    return {
      subtotal,
      discountAmount,
      discountPercent,
      gstPercent,
      gstAmount,
      roundedOff,
      grandTotal,
    };
  }

  private toFrontendQuotation(quotation: QuotationWithItems) {
    return {
      id: quotation.id,
      quotationNumber: quotation.quotationNumber,
      documentType: quotation.documentType,
      documentTitle: quotation.documentType === DocumentType.ESTIMATE ? 'ESTIMATE' : 'QUOTATION',
      customerName: quotation.customerName,
      customerEmail: quotation.customerEmail,
      customerPhone: quotation.customerPhone,
      customerCompany: quotation.Customer?.company ?? null,
      customerGstNumber: quotation.Customer?.gstNumber ?? null,
      customerCity: quotation.Customer?.address ?? null,
      customerCountry: quotation.customerCountry ?? quotation.Customer?.country ?? null,
      customerMessage: null,
      customerId: quotation.customerId,
      subtotal: quotation.subtotal,
      discountAmount: quotation.discountAmount,
      discountPercent: quotation.discountPercent,
      gstPercent: quotation.gstPercent,
      gstAmount: quotation.gstAmount,
      total: quotation.total,
      grandTotal: quotation.grandTotal,
      roundedOff: quotation.roundedOff,
      pdfUrl: quotation.pdfUrl,
      showGst: quotation.showGst,
      showTerms: quotation.showTerms,
      showCompanyBranding: quotation.showCompanyBranding,
      companyGstNumber: quotation.companyGstNumber,
      placeOfSupply: quotation.placeOfSupply,
      createdById: quotation.createdById,
      status: quotation.status.toLowerCase(),
      createdAt: quotation.createdAt,
      updatedAt: quotation.updatedAt,
      expiresAt: quotation.expiresAt,
      items: quotation.QuotationItem.map((item) => ({
        id: item.id,
        productId: item.productId,
        variantId: item.variantId,
        name: item.name,
        sku: item.sku,
        variantLabel: item.variantLabel,
        image: item.image,
        description: item.description,
        quantity: item.quantity,
        unit: item.unit?.toLowerCase(),
        unitPrice: item.price,
        discount: item.discount ?? 0,
        gstPercent: item.gstPercent ?? 18,
        totalPrice: item.total,
        createdAt: item.createdAt,
      })),
      notes: quotation.QuotationNote.map((note) => ({
        id: note.id,
        quotationId: note.quotationId,
        note: note.note,
        createdById: note.createdById,
        createdAt: note.createdAt,
      })),
    };
  }

  private async nextQuotationNumber(tx: Prisma.TransactionClient): Promise<string> {
    const year = new Date().getFullYear();
    const count = await tx.quotation.count({
      where: {
        quotationNumber: {
          startsWith: `QT-${year}-`,
        },
      },
    });

    return `QT-${year}-${String(count + 1).padStart(4, '0')}`;
  }

   async syncQuotationCustomer(
    tx: Prisma.TransactionClient,
    dto: Partial<CreateQuotationDto>,
    items: QuotationItemDto[],
  ): Promise<string | null | undefined> {
    const type = items.length > 0 ? CustomerType.CUSTOMER : CustomerType.LEAD;
    const leadSource = normalizeLeadSource(dto.leadSource) ?? LeadSource.QUOTATION_ENQUIRY;
    return this.customerResolution.resolve(tx, {
      customerId: dto.customerId,
      name: dto.customerName,
      email: dto.customerEmail,
      phone: dto.customerPhone,
      company: dto.customerCompany,
      gstNumber: dto.customerGstNumber,
      address: dto.customerCity,
      country: dto.customerCountry,
      addedById: dto.addedById,
    }, {
      targetType: type,
      leadSource,
      fallbackName: 'Quotation Customer',
    });
  }
  async createLeadEnquiry(
  tx: Prisma.TransactionClient,
  dto: Partial<CreateCustomerDto> & Partial<UpdateCustomerDto> & { id?: string },
): Promise<string | null> {
  const leadSource =
    normalizeLeadSource(dto.leadSource) ??
    LeadSource.WEBSITE;
  return await this.customerResolution.resolve(tx, {
    customerId: dto.id,
    name: dto.name,
    email: dto.email,
    phone: dto.phone,
    address: dto.address ?? dto.city,
    country: dto.country,
    addedById: dto.addedById,
  }, {
    targetType: CustomerType.LEAD,
    leadSource,
    fallbackName: 'Lead',
  }) ?? null;
}
}

function normalizeLeadSource(value?: string | null): LeadSource {
  const normalized = value?.toUpperCase();
  return Object.values(LeadSource).find((entry) => entry === normalized) ?? LeadSource.QUOTATION_ENQUIRY;
}

function normalizeDocumentType(value?: string | null): DocumentType {
  const normalized = value?.toUpperCase();
  return normalized === DocumentType.ESTIMATE ? DocumentType.ESTIMATE : DocumentType.QUOTATION;
}
