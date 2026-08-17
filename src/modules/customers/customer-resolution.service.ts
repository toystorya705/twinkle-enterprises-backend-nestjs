import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { CustomerType, LeadSource, Prisma } from '@prisma/client';

export type CustomerResolutionInput = {
  customerId?: string | null;
  name?: string | null;
  email?: string | null;
  phone?: string | null;
  company?: string | null;
  gstNumber?: string | null;
  address?: string | null;
  country?: string | null;
  addedById?: string | null;
};

@Injectable()
export class CustomerResolutionService {
  async resolve(
    tx: Prisma.TransactionClient,
    input: CustomerResolutionInput,
    options: {
      targetType: CustomerType;
      leadSource: LeadSource;
      fallbackName: string;
      allowCreateWithoutContact?: boolean;
    },
  ): Promise<string | undefined> {
    const name = input.name?.trim();
    const email = input.email?.trim() || null;
    const phone = input.phone?.trim() || null;

    if (!email && !phone && !options.allowCreateWithoutContact) {
      if (!input.customerId) return undefined;
      const existing = await tx.customer.findUnique({
        where: { id: input.customerId },
        select: { id: true },
      });
      return existing?.id;
    }

    const data = {
      name: name || email || phone || options.fallbackName,
      email,
      phone,
      company: input.company ?? null,
      gstNumber: input.gstNumber ?? null,
      address: input.address ?? null,
      country: input.country ?? null,
      isActive: true,
      leadSource: options.leadSource,
      addedById: input.addedById ?? null,
      updatedAt: new Date(),
    };

    if (input.customerId) {
      const existing = await tx.customer.findUnique({
        where: { id: input.customerId },
        select: { id: true, type: true },
      });

      if (existing) {
        const customer = await tx.customer.update({
          where: { id: existing.id },
          data: {
            ...data,
            type: existing.type === CustomerType.CUSTOMER ? CustomerType.CUSTOMER : options.targetType,
          },
          select: { id: true },
        });
        return customer.id;
      }
    }

    const matches = [
      ...(email ? [{ email: { equals: email, mode: Prisma.QueryMode.insensitive } }] : []),
      ...(phone ? [{ phone }] : []),
    ];

    const existing = matches.length
      ? await tx.customer.findFirst({
          where: { OR: matches },
          select: { id: true, type: true },
        })
      : null;

    if (existing) {
      const customer = await tx.customer.update({
        where: { id: existing.id },
        data: {
          ...data,
          type: existing.type === CustomerType.CUSTOMER ? CustomerType.CUSTOMER : options.targetType,
        },
        select: { id: true },
      });
      return customer.id;
    }

    if (!email && !phone && !options.allowCreateWithoutContact) {
      return undefined;
    }

    const customer = await tx.customer.create({
      data: {
        id: randomUUID(),
        ...data,
        type: options.targetType,
      },
      select: { id: true },
    });

    return customer.id;
  }
}
