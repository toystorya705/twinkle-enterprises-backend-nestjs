import { Body, Controller, Delete, Get, Post, Put, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Request } from 'express';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { JwtPayload } from '../auth/interfaces/jwt-payload.interface';
import { CartItemDto, UpdateCartDto } from './dto/update-cart.dto';
import { CartService } from './cart.service';

type AuthRequest = Request & { user: JwtPayload };

@ApiTags('Cart')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller('cart')
export class CartController {
  constructor(private readonly cart: CartService) {}

  @Get()
  get(@Req() request: AuthRequest) {
    return this.cart.get(request.user.sub);
  }

  @Put()
  replace(@Req() request: AuthRequest, @Body() dto: UpdateCartDto) {
    return this.cart.replace(request.user.sub, dto);
  }

  @Post('items')
  addItem(@Req() request: AuthRequest, @Body() dto: CartItemDto) {
    return this.cart.addItem(request.user.sub, dto);
  }

  @Delete()
  clear(@Req() request: AuthRequest) {
    return this.cart.clear(request.user.sub);
  }
}
