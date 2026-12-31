import { Injectable } from '@nestjs/common';
import { ProductStatus } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { randomUUID } from 'node:crypto';
import { CartItemDto, UpdateCartDto } from './dto/update-cart.dto';

@Injectable()
export class CartService {
  constructor(private readonly prisma: PrismaService) {}

  async get(userId: string) {
    const cart = await this.prisma.cart.findUnique({
      where: { userId },
      include: { CartItem: true },
    });
    return { items: cart?.CartItem ?? [] };
  }

  async replace(userId: string, dto: UpdateCartDto) {
    const items = await this.validateItems(dto.items);
    const cart = await this.prisma.transaction(async (tx) => {
      const current = await tx.cart.upsert({
        where: { userId },
        create: { id: randomUUID(), userId },
        update: {},
      });

      await tx.cartItem.deleteMany({ where: { cartId: current.id } });
      if (items.length) {
        await tx.cartItem.createMany({
          data: items.map((item) => ({
            id: randomUUID(),
            cartId: current.id,
            productId: item.productId,
            variantId: item.variantId,
            quantity: item.quantity,
          })),
        });
      }

      return tx.cart.findUnique({ where: { id: current.id }, include: { CartItem: true } });
    });
    return { items: cart?.CartItem ?? [] };
  }

  async addItem(userId: string, item: CartItemDto) {
    const [validItem] = await this.validateItems([item]);
    const cart = await this.prisma.transaction(async (tx) => {
      const current = await tx.cart.upsert({
        where: { userId },
        create: { id: randomUUID(), userId },
        update: {},
      });
      const existing = await tx.cartItem.findFirst({
        where: {
          cartId: current.id,
          productId: validItem.productId,
          variantId: validItem.variantId ?? null,
        },
      });

      if (existing) {
        await tx.cartItem.update({
          where: { id: existing.id },
          data: { quantity: existing.quantity + validItem.quantity },
        });
      } else {
        await tx.cartItem.create({
          data: {
            id: randomUUID(),
            cartId: current.id,
            productId: validItem.productId,
            variantId: validItem.variantId,
            quantity: validItem.quantity,
          },
        });
      }

      return tx.cart.findUnique({ where: { id: current.id }, include: { CartItem: true } });
    });
    return { items: cart?.CartItem ?? [] };
  }

  async clear(userId: string) {
    await this.prisma.cart.deleteMany({ where: { userId } });
    return { items: [] };
  }

  private async validateItems(items: CartItemDto[]) {
    const productIds = [...new Set(items.map((item) => item.productId))];
    const products = await this.prisma.product.findMany({
      // Match the public products endpoint: products are unavailable only
      // after they are deleted. Some existing records have an inconsistent
      // isActive flag while still being published as active products.
      where: { id: { in: productIds }, status: { not: ProductStatus.DELETED } },
      select: { id: true },
    });
    const productSet = new Set(products.map((product) => product.id));
    const valid = items.filter((item) => productSet.has(item.productId));

    // Products can be removed or migrated while a user's cart remains in
    // localStorage. Persist the products that still exist instead of
    // rejecting the entire cart and preventing cross-browser sync.
    return valid;
  }
}
