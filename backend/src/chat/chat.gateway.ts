import {
  ConnectedSocket,
  MessageBody,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { Logger } from '@nestjs/common';
import { Server } from 'socket.io';
import { GameService } from '../game/game.service';
import { ChatService } from './chat.service';
import type { AuthenticatedSocket } from 'src/common/types/authenticated-socket.interface';
import { GATEWAY_OPTIONS } from 'src/common/allowed-origins';

const MAX_MESSAGE_LENGTH = 500;
// Only the most recent room messages are kept for players who reconnect
const MAX_ROOM_HISTORY = 100;

@WebSocketGateway(GATEWAY_OPTIONS)
export class ChatGateway {
  private readonly logger = new Logger(ChatGateway.name);
  @WebSocketServer() server?: Server;

  constructor(
    private readonly gameService: GameService,
    private readonly chatService: ChatService,
  ) {}

  // (ROOM CHAT)
  @SubscribeMessage('sendRoomMessage')
  handleRoomMessage(
    @ConnectedSocket() client: AuthenticatedSocket,
    @MessageBody() data: { gameId: string; message: string },
  ) {
    if (!client.data.user) return;

    const rawUserId = client.data.user.userId;
    const userId = Number(rawUserId);

    if (!Number.isInteger(userId)) {
      client.emit(`error`, { message: 'Unauthorized user id' });
      return;
    }

    const gameId = data?.gameId;
    const message =
      typeof data?.message === 'string' ? data.message.trim() : '';
    const game =
      typeof gameId === 'string' ? this.gameService.getGame(gameId) : undefined;
    if (!game) return;

    // Only sockets that joined the game (players and spectators) can talk in it
    if (!client.rooms.has(gameId)) {
      client.emit('error', { message: 'You are not in this game.' });
      return;
    }
    if (!message || message.length > MAX_MESSAGE_LENGTH) {
      client.emit('error', {
        message: `Messages must be 1-${MAX_MESSAGE_LENGTH} characters.`,
      });
      return;
    }

    const { username, avatarUrl } = client.data.user;

    const newMessage = {
      from: username,
      avatarUrl: avatarUrl,
      message,
      timeStamp: new Date().toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
      }),
    };
    game.chatHistory.push(newMessage);
    if (game.chatHistory.length > MAX_ROOM_HISTORY) {
      game.chatHistory.splice(0, game.chatHistory.length - MAX_ROOM_HISTORY);
    }

    this.server?.to(gameId).emit('receiveRoomMessage', newMessage);
  }

  //(PRIVATE MESSAGES)

  @SubscribeMessage('sendPrivateMessage')
  async handlePrivateMessage(
    @ConnectedSocket() client: AuthenticatedSocket,
    @MessageBody() data: { toUserId: string; message: string },
  ) {
    if (!client.data.user) return;

    const fromUserId = Number(client.data.user.userId);
    const toUserId = Number(data.toUserId);
    const cleanMessage =
      typeof data?.message === 'string' ? data.message.trim() : '';

    if (
      !Number.isInteger(toUserId) ||
      !cleanMessage ||
      cleanMessage.length > MAX_MESSAGE_LENGTH
    ) {
      client.emit('error', { message: 'Invalid recipient or message' });
      return;
    }

    if (fromUserId === toUserId) return;
    try {
      const savedMsg = await this.chatService.saveMessage(
        fromUserId,
        toUserId,
        cleanMessage,
      );

      const messagePayload = {
        fromId: String(fromUserId),
        toId: String(data.toUserId),
        fromUsername: savedMsg.fromUser.username,
        fromAvatarUrl: savedMsg.fromUser.avatarUrl,
        message: cleanMessage,
        timestamp: new Date().toISOString(),
      };

      this.server
        ?.to(`user_${data.toUserId}`)
        .emit('receivePrivateMessage', messagePayload);

      this.server
        ?.to(`user_${fromUserId}`)
        .emit('receivePrivateMessage', messagePayload);
    } catch (error) {
      this.logger.error('Error on dataPersistence of the message', error);
      client.emit('error', { message: "Couldn't send the message" });
    }
  }
}
