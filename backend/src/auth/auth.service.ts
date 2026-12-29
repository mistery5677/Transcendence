import {
  ConflictException,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { UsersService } from 'src/users/users.service';
import { RegisterDto } from './dto/register.dto';
import * as bcryptjs from 'bcryptjs';
import { LoginDto } from './dto/login.dto';
import { JwtService } from '@nestjs/jwt';
import { getMyProfileDto } from './dto/getProfile.dto';
import { MailService } from 'src/mail/mail.service';
import { PasswordResetService } from './password-reset/password-reset.service';
import { signSessionToken } from './session';
import { SocketSessionsService } from 'src/socket-sessions/socket-sessions.service';

const DEFAULT_AVATARS = [
  '/assets/avatars/default1.png',
  '/assets/avatars/default2.png',
  '/assets/avatars/default3.png',
  '/assets/avatars/default4.png',
  '/assets/avatars/default5.png',
];

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly usersService: UsersService,
    private readonly jwtService: JwtService,
    private readonly passwordResetService: PasswordResetService,
    private readonly mailService: MailService,
    private readonly socketSessions: SocketSessionsService,
  ) {}

  async login(loginDto: LoginDto) {
    const user = await this.usersService.findByIdentity(loginDto.identity);

    if (!user) {
      throw new UnauthorizedException('Invalid Credentials');
    }

    const isMatch = await bcryptjs.compare(loginDto.password, user.password);

    if (!isMatch) {
      console.log('Wrong Password');
      throw new UnauthorizedException('Invalid Credentials');
    }

    const token = await signSessionToken(this.jwtService, user);

    return { token, username: user.username };
  }

  async signup(registerDto: RegisterDto) {
    const userByEmail = await this.usersService.findOneByEmail(
      registerDto.email,
    );

    if (userByEmail) {
      throw new ConflictException('User with this email already exist');
    }

    const userByUsername = await this.usersService.findOneByUsername(
      registerDto.username,
    );

    if (userByUsername) {
      throw new ConflictException('User with this username already exist');
    }
    const { password, ...rest } = registerDto;

    //Password Encryption
    const salt = await bcryptjs.genSalt(10);
    const hashedPassword = await bcryptjs.hash(password, salt);

    const randomAvatar =
      DEFAULT_AVATARS[Math.floor(Math.random() * DEFAULT_AVATARS.length)];

    return await this.usersService.create({
      ...rest,
      password: hashedPassword,
      avatarUrl: randomAvatar,
    });
  }

  async forgotPassword(email: string): Promise<{ message: string }> {
    const user = await this.usersService.findOneByEmail(email);

    // The response must be identical whether the account exists or not, so
    // the email is sent in the background: an SMTP failure (or the extra time
    // sending takes) would otherwise reveal which emails are registered.
    if (user) {
      this.sendResetEmail(user.id, user.email).catch((error: unknown) => {
        this.logger.error(
          `Failed to send password reset email to user ${user.id}`,
          error instanceof Error ? error.stack : String(error),
        );
      });
    }

    return {
      message:
        'If an account exists for this email, a password reset link has been sent.',
    };
  }

  private async sendResetEmail(userId: number, email: string) {
    const token = await this.passwordResetService.createToken(userId);
    await this.mailService.sendResetPasswordEmail(email, token);
  }

  async resetPassword(
    token: string,
    password: string,
  ): Promise<{ message: string }> {
    const resetToken = await this.passwordResetService.validateToken(token);

    if (!resetToken) {
      throw new UnauthorizedException('Invalid or expired reset token');
    }

    const salt = await bcryptjs.genSalt(10);
    const hashedPassword = await bcryptjs.hash(password, salt);

    await this.usersService.updatePassword(resetToken.userId, hashedPassword);
    this.socketSessions.disconnectUserSockets(resetToken.userId);

    await this.passwordResetService.deleteToken(resetToken.userId);

    return {
      message: 'Password updated Successfully.',
    };
  }

  async getProfile(id: number): Promise<getMyProfileDto> {
    const user = await this.usersService.findOneById(id);
    if (!user) {
      throw new UnauthorizedException('User not found');
    }

    return {
      id: user.id,
      name: user.name,
      username: user.username,
      email: user.email,
      avatarUrl: user.avatarUrl,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
      boardTheme: user.boardTheme,
      backgroundTheme: user.backgroundTheme,
      score: {
        elo: user.score!.elo,
        wins: user.score!.wins,
        losses: user.score!.losses,
        draws: user.score!.draws,
        totalGames: user.score!.totalGames,
        bestWinStreak: user.score!.bestWinStreak,
        currentWinStreak: user.score!.currentWinStreak,
        bestElo: user.score!.bestElo,
      },
    };
  }
}
