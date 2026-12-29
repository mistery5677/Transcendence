import type { AuthenticatedRequest } from 'src/auth/guard/auth.guard';
import {
  Controller,
  DefaultValuePipe,
  Get,
  Param,
  ParseIntPipe,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Request } from 'express';
import { AuthGuard } from 'src/auth/guard/auth.guard';
import { ChatService } from './chat.service';
import { ActiveChatSummary } from './chat.types';

const MAX_HISTORY_MESSAGES = 100;

@Controller('chat')
export class ChatController {
  constructor(private readonly chatService: ChatService) {}

  @Get('active_chats')
  @UseGuards(AuthGuard)
  async getActiveChats(
    @Req() req: AuthenticatedRequest,
  ): Promise<ActiveChatSummary[]> {
    const myUserId = Number(req.user.userId);

    return this.chatService.getActiveChats(myUserId);
  }

  @Get('getHistory/:friendId')
  @UseGuards(AuthGuard)
  async getHistory(
    @Param('friendId', ParseIntPipe) friendId: number,
    @Req() req: AuthenticatedRequest,
    @Query('limit', new DefaultValuePipe(50), ParseIntPipe) limit: number,
  ) {
    const myUserId = Number(req.user.userId);
    // Prisma's take with a negative number reads from the other end, and a
    // huge one loads the whole conversation, so the limit is kept in range
    const maxMessages = Math.min(Math.max(limit, 1), MAX_HISTORY_MESSAGES);

    const history = await this.chatService.getChatHistory(
      myUserId,
      friendId,
      maxMessages,
    );

    return history.map((msg) => ({
      fromId: String(msg.fromId),
      toId: String(msg.toId),
      fromUsername: msg.fromUser.username,
      fromAvatarUrl: msg.fromUser.avatarUrl || '',
      message: msg.message,
      timestamp: msg.createdAt.toISOString(),
    }));
  }
}
