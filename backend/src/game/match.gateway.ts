import {
  ConnectedSocket,
  MessageBody,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { Logger } from '@nestjs/common';
import { Server } from 'socket.io';
import { MatchMakingService } from './matchmaking.service';
import { GameService } from './game.service';
import {
  NotificationPayload,
  NotificationService,
} from '../notification/notification.service';
import { TimeControl } from './interfaces/gameLogic.interface';
import { UsersService } from 'src/users/users.service';
import { GATEWAY_OPTIONS } from 'src/common/allowed-origins';
import type { UserSocket } from 'src/common/types/authenticated-socket.interface';

interface QueuePayload {
  time: TimeControl;
}

interface BotGamePayload {
  time: TimeControl;
  level?: number;
}

@WebSocketGateway(GATEWAY_OPTIONS)
export class MatchGateway {
  private readonly logger = new Logger(MatchGateway.name);
  @WebSocketServer()
  server!: Server;

  constructor(
    private readonly matchMakingService: MatchMakingService,
    private readonly gameService: GameService,
    private readonly notificationService: NotificationService,
    private readonly usersService: UsersService,
  ) {}

  @SubscribeMessage('inviteToPlay')
  async handleInviteToPlay(
    @ConnectedSocket() client: UserSocket,
    @MessageBody() body: { friendId: number },
  ) {
    if (!client.data.user) return;

    const targetFriendId = Number(body.friendId);
    const sender = client.data.user;

    const senderId = Number(sender.userId);
    if (
      !Number.isInteger(targetFriendId) ||
      !(await this.usersService.areFriends(senderId, targetFriendId))
    ) {
      client.emit('error', { message: 'You can only invite your friends.' });
      return { error: 'Not friends' };
    }

    const senderName = sender.username;
    const senderAvatarUrl = sender.avatarUrl;

    const notificationData: NotificationPayload = {
      title: 'Game Challenge ⚔️',
      message: `invited you to play`,
      type: 'matchInvite',
      payload: {
        senderId: String(senderId),
        senderUsername: senderName,
        senderAvatarUrl: senderAvatarUrl,
        action: 'PENDING',
      },
    };

    await this.notificationService.sendNotification(
      targetFriendId,
      notificationData,
    );
    return { success: true };
  }

  @SubscribeMessage('respondToGameInvite')
  async handleRespondToInvite(
    @ConnectedSocket() client: UserSocket,
    @MessageBody()
    body: { accept: boolean; notificationId: string },
  ) {
    const receiver = client.data.user;
    if (!receiver) return { error: 'No authorized' };

    const receiverId = receiver.userId;
    const { notificationId } = body;
    const accept = body.accept === true;
    if (typeof notificationId !== 'string' || !notificationId) {
      return { error: 'Invalid invite' };
    }

    // The host comes from the stored invite, never from the client
    const hostId = await this.notificationService.consumeMatchInvite(
      Number(receiverId),
      notificationId,
      accept,
    );
    if (!hostId) {
      client.emit('error', { message: 'This invite is no longer valid.' });
      return { error: 'Invalid invite' };
    }

    this.logger.log(
      `User ${receiverId} responded ${accept ? 'ACCEPT' : 'REJECT'} to host ${hostId}`,
    );

    if (!accept) {
      this.server.to(`user_${hostId}`).emit('inviteRejected', {
        message: `${receiver.username} reject your game invitation.`,
      });
      return { success: true, status: 'REJECTED' };
    }

    try {
      const { gameId, game } = this.gameService.createGame({
        mode: 'friend',
        playerWId: hostId,
        playerBId: receiverId,
        timeStamp: '5 min',
      });

      void client.join(gameId);
      this.logger.log('Game by invitation created', gameId);

      this.server.in(`user_${hostId}`).socketsJoin(gameId);

      this.server.to(`user_${hostId}`).emit('matchInviteAccepted', { gameId });
      this.server
        .to(`user_${receiverId}`)
        .emit('matchInviteAccepted', { gameId });

      const payloadHost = this.gameService.buildGameStatePayload(
        gameId,
        game,
        hostId,
      );
      const payloadReceiver = this.gameService.buildGameStatePayload(
        gameId,
        game,
        receiverId,
      );

      this.server.to(`user_${hostId}`).emit('gameState', payloadHost);
      this.server.to(`user_${receiverId}`).emit('gameState', payloadReceiver);

      return { success: true, status: 'STARTED', gameId };
    } catch (error) {
      this.logger.error('Error starting match', error);
      return { error: `Match couldn't started ` };
    }
  }

  @SubscribeMessage('joinQueue')
  handleJoinQueue(
    @ConnectedSocket() client: UserSocket,
    @MessageBody() payload?: QueuePayload,
  ) {
    this.matchMakingService.addToQueue(client, this.server, payload);
  }

  @SubscribeMessage('startBotGame')
  handleStartBot(
    @ConnectedSocket() client: UserSocket,
    @MessageBody() payload: BotGamePayload,
  ) {
    const userId = client.data.user.userId;
    const { gameId, game } = this.gameService.createGame({
      mode: 'bot',
      playerWId: userId,
      timeStamp: payload.time,
    });

    void client.join(gameId);

    const gameState = this.gameService.buildGameStatePayload(
      gameId,
      game,
      userId,
    );
    client.emit('gameState', gameState);
  }

  @SubscribeMessage('startAIGame')
  handleStartAI(
    @ConnectedSocket() client: UserSocket,
    @MessageBody() payload: BotGamePayload,
  ) {
    const userId = client.data.user.userId;
    const level = payload.level ?? 5;

    const { gameId, game } = this.gameService.createGame({
      mode: 'ai',
      playerWId: userId,
      timeStamp: payload.time,
      level: level,
    });

    void client.join(gameId);

    const gameState = this.gameService.buildGameStatePayload(
      gameId,
      game,
      userId,
    );

    client.emit('gameState', gameState);
  }

  @SubscribeMessage('checkActiveGame')
  handleCheckActiveGame(@ConnectedSocket() client: UserSocket) {
    const userId = client.data.user.userId;

    if (!userId) {
      client.emit('error', { message: 'User unauthorized or not found' });
      return;
    }

    const activeMatch = this.gameService.findActiveGameByUserId(userId);
    if (!activeMatch) {
      client.emit(`noActiveGame`);
      return;
    }

    const { gameId, game } = activeMatch;
    this.logger.log(`User ${userId} has an active game ${gameId}`);
    void client.join(gameId);

    const gameState = this.gameService.buildGameStatePayload(
      gameId,
      game,
      userId,
    );
    client.emit('gameState', gameState);
  }

  //do spectator
  @SubscribeMessage('listActiveGames')
  async handleListActiveGames(@ConnectedSocket() client: UserSocket) {
    const activeGames = await this.gameService.listActiveGames();
    client.emit('activeGames', activeGames);
  }
}
