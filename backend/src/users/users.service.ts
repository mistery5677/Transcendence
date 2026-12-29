import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import * as bcryptjs from 'bcryptjs';
import { Prisma } from '@prisma/client';
import { PrismaService } from 'src/prisma/prisma.service';
import { RegisterDto } from 'src/auth/dto/register.dto';
import { normalizeIdentity } from 'src/common/validation/normalize-identity';

// Never send the password hash or the session version back to the client
const omitPassword = { password: true, tokenVersion: true } as const;

@Injectable()
export class UsersService {
  constructor(private prisma: PrismaService) {}

  // avatarUrl is chosen by the server, never by the client, so it is not part of RegisterDto
  create(registerDto: RegisterDto & { avatarUrl: string }) {
    return this.prisma.user.create({
      data: { ...registerDto, score: { create: {} } },
      omit: omitPassword,
    });
  }

  async findByIdentity(identity: string) {
    return this.prisma.user.findFirst({
      where: { OR: [{ email: identity }, { username: identity }] },
    });
  }

  async findOneByUsername(username: string) {
    if (!username) return null;
    return this.prisma.user.findUnique({
      where: { username: normalizeIdentity(username) },
      include: { score: true },
    });
  }
  async findOneByEmail(email: string) {
    if (!email) return null;
    return this.prisma.user.findUnique({
      where: { email: normalizeIdentity(email) },
    });
  }

  async updateAvatar(userId: number, avatarUrl: string) {
    const user = await this.findOneById(userId);

    if (!user) {
      throw new NotFoundException('User not Found');
    }

    return await this.prisma.user.update({
      where: { id: userId },
      data: { avatarUrl: avatarUrl, updatedAt: new Date() },
      omit: omitPassword,
    });
  }

  async changePassword(userId: number, current: string, newPassword: string) {
    const user = await this.findOneByIdInternal(userId);
    if (!user) {
      throw new NotFoundException('User not found');
    }
    const isMatch = await bcryptjs.compare(current, user.password);
    if (!isMatch) {
      throw new UnauthorizedException("Current password doesn't match");
    }
    const salt = await bcryptjs.genSalt(10);
    const hashedPassword = await bcryptjs.hash(newPassword, salt);

    // Bumping tokenVersion revokes every session issued before the change
    return await this.prisma.user.update({
      where: { id: userId },
      data: {
        password: hashedPassword,
        tokenVersion: { increment: 1 },
        updatedAt: new Date(),
      },
      select: { id: true, username: true, tokenVersion: true },
    });
  }

  async updatePassword(userId: number, hashedPassword: string): Promise<void> {
    await this.prisma.user.update({
      where: {
        id: userId,
      },
      data: {
        password: hashedPassword,
        tokenVersion: { increment: 1 },
      },
    });
  }

  async getTokenVersion(userId: number): Promise<number | null> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { tokenVersion: true },
    });
    return user?.tokenVersion ?? null;
  }

  async updateBoardTheme(userId: number, boardTheme: number) {
    const user = await this.findOneById(userId);
    if (!user) {
      throw new NotFoundException('User not found');
    }

    // !For now
    if (boardTheme < 1 || boardTheme > 3)
      throw new BadRequestException("Theme with that index doesn't exist");

    return await this.prisma.user.update({
      where: { id: userId },
      data: { boardTheme: boardTheme },
      omit: omitPassword,
    });
  }
  async updateBackgroundTheme(userId: number, backgroundTheme: number) {
    const user = await this.findOneById(userId);
    if (!user) {
      throw new NotFoundException('User not found');
    }

    // !For now
    if (backgroundTheme < 1 || backgroundTheme > 5)
      throw new BadRequestException("Theme with that index doesn't exist");

    return await this.prisma.user.update({
      where: { id: userId },
      data: { backgroundTheme: backgroundTheme },
      omit: omitPassword,
    });
  }

  async updateUsername(userId: number, newUsername: string) {
    const user = await this.findOneById(userId);
    if (!user) {
      throw new NotFoundException('User not found');
    }
    const existingUser = await this.findOneByUsername(newUsername);

    if (existingUser && existingUser.id !== user.id) {
      throw new ConflictException('Username already in use');
    }

    return await this.prisma.user.update({
      where: { id: userId },
      data: { username: newUsername },
      omit: omitPassword,
    });
  }

  async updateEmail(userId: number, newEmail: string) {
    const user = await this.findOneById(userId);

    if (!user) {
      throw new NotFoundException('User not found');
    }
    const existingUser = await this.findOneByEmail(newEmail);

    if (existingUser && existingUser.id !== user.id) {
      throw new ConflictException('Email already in use');
    }

    return await this.prisma.user.update({
      where: { id: userId },
      data: { email: newEmail },
      omit: omitPassword,
    });
  }

  findAll() {
    return this.prisma.user.findMany({
      select: {
        id: true,
        username: true,
        avatarUrl: true,
        createdAt: true,
        updatedAt: true,
      },
    });
  }
  async findOneByIdInternal(id: number) {
    return await this.prisma.user.findUnique({
      where: { id },
    });
  }

  async findOneById(id: number) {
    return await this.prisma.user.findUnique({
      where: { id },
      select: {
        id: true,
        username: true,
        email: true,
        avatarUrl: true,
        name: true,
        boardTheme: true,
        backgroundTheme: true,
        createdAt: true,
        updatedAt: true,

        score: {
          select: {
            elo: true,
            wins: true,
            losses: true,
            draws: true,
            totalGames: true,
            bestWinStreak: true,
            currentWinStreak: true,
            bestElo: true,
          },
        },
      },
    });
  }

  async remove(id: number) {
    try {
      return await this.prisma.user.delete({
        where: { id },
        omit: omitPassword,
      });
    } catch (error) {
      // P2025: no record to delete. Anything else (e.g. a FK violation) is a
      // real failure and must not be reported as "not found".
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2025'
      ) {
        throw new NotFoundException(`User with ID ${id} not found`);
      }
      throw error;
    }
  }

  // Find all the users to create the leaderboard
  async getLeaderboard() {
    const users = await this.prisma.user.findMany({
      select: {
        id: true,
        username: true,
        avatarUrl: true,
        score: {
          select: {
            elo: true,
            wins: true,
            losses: true,
          },
        },
      },
      orderBy: {
        score: {
          elo: 'desc',
        },
      },
      take: 10, // Limits to 10 to not overload the data base
    });

    // Calculate the position of each user
    return users.map((user, index) => ({
      ...user,
      rank: index + 1,
    }));
  }

  async getUsers(userName: string) {
    return await this.prisma.user.findMany({
      where: {
        username: {
          contains: userName,
          mode: 'insensitive',
        },
      },
      select: {
        id: true,
        username: true,
        avatarUrl: true,
        score: {
          select: {
            elo: true,
          },
        },
      },
    });
  }
  // Lives here rather than in FriendRequestService so GameModule can use it
  // without a circular import (FriendRequest -> Presence -> Game)
  async areFriends(userId: number, otherId: number): Promise<boolean> {
    const relation = await this.prisma.friendRequest.findFirst({
      where: {
        status: 'ACCEPTED',
        OR: [
          { senderId: userId, receiverId: otherId },
          { senderId: otherId, receiverId: userId },
        ],
      },
      select: { id: true },
    });
    return relation !== null;
  }

  async findByIds(ids: number[]) {
    if (ids.length === 0) return [];

    return this.prisma.user.findMany({
      where: {
        id: {
          in: ids, //Search all ids of the list
        },
      },
      select: {
        id: true,
        username: true,
        avatarUrl: true,
      },
    });
  }
}
