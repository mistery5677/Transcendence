import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Res,
  UseGuards,
  Req,
} from '@nestjs/common';
import { AuthService } from './auth.service';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';
import { AuthGuard } from './guard/auth.guard';
import type { Response } from 'express';
import type { AuthenticatedRequest } from './guard/auth.guard';
import { Throttle } from '@nestjs/throttler';
import { SESSION_COOKIE, setSessionCookie } from './session';

@Controller('/auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('/login')
  @Throttle({ default: { ttl: 60000, limit: 5 } }) // 5 attempts / min per IP
  @HttpCode(HttpStatus.OK)
  async login(
    @Body() loginDto: LoginDto,
    @Res({ passthrough: true }) response: Response,
  ) {
    const { token, username } = await this.authService.login(loginDto);

    setSessionCookie(response, token);

    return { message: 'Login Successful', username };
  }

  @Post('/signup')
  @Throttle({ default: { ttl: 60000, limit: 5 } }) // 5 attempts / min per IP
  signup(@Body() registerDto: RegisterDto) {
    return this.authService.signup(registerDto);
  }

  @Post('logout')
  @UseGuards(AuthGuard)
  @HttpCode(HttpStatus.OK)
  logout(@Res({ passthrough: true }) response: Response) {
    response.clearCookie(SESSION_COOKIE);
    return { message: 'Logged out' };
  }

  @Get('/me')
  @UseGuards(AuthGuard)
  async getProfile(@Req() req: AuthenticatedRequest) {
    return await this.authService.getProfile(req.user.userId);
  }
}
