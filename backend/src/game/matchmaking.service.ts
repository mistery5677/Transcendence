import { Injectable, Logger } from '@nestjs/common';
import { Server } from 'socket.io';
import { TimeControl } from './interfaces/gameLogic.interface';
import { GameService } from './game.service';
import {
  AuthenticatedSocket,
  SocketUser,
} from 'src/common/types/authenticated-socket.interface';

interface QueueAuthenticatedSocket extends AuthenticatedSocket {
  data: {
    user: SocketUser;
  };
}

type QueuePayload = {
  time?: TimeControl;
};

type QueueEntry = {
  client: QueueAuthenticatedSocket;
  time: TimeControl;
};

@Injectable()
export class MatchMakingService {
  private queue: QueueEntry[] = [];
  private readonly logger = new Logger(MatchMakingService.name);

  constructor(private readonly gameService: GameService) {}

  addToQueue(
    client: QueueAuthenticatedSocket,
    server: Server,
    payload?: QueuePayload,
  ) {
    const userId = client.data.user.userId;
    const selectedTime: TimeControl = payload?.time ?? '5 min';

    this.queue = this.queue.filter(
      (entry) => entry.client.data.user.userId !== userId,
    );

    this.queue.push({ client, time: selectedTime });

    this.logger.log(
      `Player ${client.data.user.username} joined queue (${selectedTime}). Current queue size: ${this.queue.length}`,
    );

    this.tryCreateMatch();
  }

  // Pairs players who chose the same time control, oldest waiting first. Any
  // player can be matched, not only the one at the front of the queue.
  private tryCreateMatch() {
    for (let i = 0; i < this.queue.length; i++) {
      const j = this.queue.findIndex(
        (entry, index) => index > i && entry.time === this.queue[i].time,
      );
      if (j === -1) continue;

      const player1 = this.queue[i];
      const player2 = this.queue[j];
      this.queue.splice(j, 1);
      this.queue.splice(i, 1);
      this.createMatch(player1, player2);
      i--;
    }
  }

  private createMatch(player1: QueueEntry, player2: QueueEntry) {
    const selectedTime = player1.time;

    const { gameId, game } = this.gameService.createGame({
      mode: 'online',
      playerWId: player1.client.data.user.userId,
      playerBId: player2.client.data.user.userId,
      timeStamp: selectedTime,
    });

    void player1.client.join(gameId);
    void player2.client.join(gameId);

    const payloadP1 = this.gameService.buildGameStatePayload(
      gameId,
      game,
      player1.client.data.user.userId,
    );
    const payloadP2 = this.gameService.buildGameStatePayload(
      gameId,
      game,
      player2.client.data.user.userId,
    );

    player1.client.emit('gameState', payloadP1);
    player2.client.emit('gameState', payloadP2);

    this.logger.log(
      `Match created: ${gameId} | Players: ${player1.client.data.user.username} vs ${player2.client.data.user.username}`,
    );
  }

  removeFromQueue(client: AuthenticatedSocket) {
    const userId = client.data?.user?.userId;
    const username = client.data?.user?.username;
    if (!userId) return;

    const initialSize = this.queue.length;
    this.queue = this.queue.filter(
      (queuedSocket) => queuedSocket.client.data?.user?.userId !== userId,
    );

    if (initialSize !== this.queue.length) {
      this.logger.log(`User ${username} removed from matchmaking Queue.`);
    }
  }
}
