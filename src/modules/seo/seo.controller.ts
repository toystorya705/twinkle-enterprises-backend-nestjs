import { Controller, Get, Res } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Response } from 'express';
import { PrismaService } from '../../prisma/prisma.service';
// Import your @Public() decorator if you use JWT authentication
// import { Public } from '../auth/decorators/public.decorator';

@Controller()
export class SeoController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  @Get('sitemap.xml')
  async sitemap(@Res() res: Response) {
  const baseUrl = 'https://twinkleenterprises.com';

  const [products, categories] = await Promise.all([
    this.prisma.product.findMany({
      where: {
        isActive: true,
        status: 'ACTIVE',
      },
      select: {
        slug: true,
        updatedAt: true,
        ProductImage: {
          where: { isPrimary: true },
          select: { url: true },
          take: 1,
        },
      },
    }),
    this.prisma.category.findMany({
      where: {
        isActive: true,
      },
      select: {
        slug: true,
        updatedAt: true,
      },
    }),
  ]);

  const urls: string[] = [];

  urls.push(`<url><loc>${escapeXml(baseUrl)}/</loc></url>`);

  for (const category of categories) {
    urls.push(`<url><loc>${escapeXml(`${baseUrl}/categories/${category.slug}`)}</loc><lastmod>${category.updatedAt.toISOString()}</lastmod></url>`);
  }

  for (const product of products) {
    const image = product.ProductImage[0]?.url;
    const imageUrl = image ? this.publicMediaUrl(image) : undefined;
    const imageXml = imageUrl
      ? `<image:image><image:loc>${escapeXml(imageUrl)}</image:loc></image:image>`
      : '';
    urls.push(`<url><loc>${escapeXml(`${baseUrl}/products/${product.slug}`)}</loc><lastmod>${product.updatedAt.toISOString()}</lastmod>${imageXml}</url>`);
  }

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
${urls.join('')}
</urlset>`;

  res.setHeader('Content-Type', 'application/xml');
  return res.send(xml);
}
  @Get('robots.txt')
  robots(@Res() res: Response) {
  res.setHeader('Content-Type', 'text/plain');
  return res.send(`User-agent: *
Allow: /

Sitemap: https://twinkleenterprises.com/sitemap.xml`);
}

  private publicMediaUrl(value: string): string {
    if (/^https?:\/\//i.test(value)) return value;
    const publicBaseUrl = (this.config.get<string>('uploads.publicBaseUrl') ?? 'https://api.twinkleenterprises.com').replace(/\/+$/, '');
    return `${publicBaseUrl}/${value.replace(/^\/+/, '')}`;
  }
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}
