import { Injectable, Logger } from '@nestjs/common';
import { Chess } from 'chess.js';
import { Server } from 'socket.io';
import { MatchesService } from 'src/matches/matches.service';
import { v4 as uuidv4 } from 'uuid';
import { PresenceService } from '../presence/presence.service';
import {
  ChessMoveDetails,
  CreateGameDto,
  GameInstance,
  GameModes,
  GameOverResult,
  GameState,
  MoveResult,
} from './interfaces/gameLogic.interface';
import { GameStateEmitPayload } from './dtos/gameEvents.dtos';
import { UsersService } from 'src/users/users.service';

type ChessMoveInput = string | { from: string; to: string; promotion?: string };

//for use in listActiveGames()
export interface ActiveGameSummary {
  gameId: string;
  playerW: string;
  playerB: string;
  mode: GameModes;
  playerWName?: string;
  playerBName?: string;
  playerWAvatar?: string;
  playerBAvatar?: string;
}

@Injectable()
export class GameService {
  private readonly logger = new Logger(GameService.name);
  private games = new Map<string, GameInstance>();
  private readonly ABANDON_TIME = 60000;
  // Finished games stay in memory only long enough to offer a rematch
  private readonly FINISHED_GAME_TTL = 5 * 60 * 1000;
  // Set by GameGateway so a game that ends on time is announced to its room
  private onClockExpired?: (gameId: string, result: GameOverResult) => void;
  constructor(
    private readonly matchesService: MatchesService,
    private readonly presenceService: PresenceService,
    private readonly usersService: UsersService,
  ) {}

  // Saving runs in the background so the game can end immediately, but a
  // rejected promise left unhandled would make Node exit and take the whole
  // server down, so failures are logged instead.
  private saveMatchResultSafely(
    playerWId: number,
    playerBId: number,
    winnerId: number | null,
  ) {
    this.matchesService
      .saveMatchResult(playerWId, playerBId, winnerId)
      .catch((error: unknown) => {
        this.logger.error(
          `Failed to save match result (W:${playerWId} B:${playerBId} winner:${winnerId})`,
          error instanceof Error ? error.stack : String(error),
        );
      });
  }

  setClockExpiredHandler(
    handler: (gameId: string, result: GameOverResult) => void,
  ) {
    this.onClockExpired = handler;
  }

  // Seconds the player to move has left right now (<= 0 means flagged)
  private timeLeftForTurn(game: GameInstance): number {
    const elapsedSeconds = Math.floor(
      (Date.now() - game.lastMoveTimestamp) / 1000,
    );
    const timeLeft =
      game.chess.turn() === 'w' ? game.whiteTimeLeft : game.blackTimeLeft;
    return timeLeft - elapsedSeconds;
  }

  // The server is the source of truth for the clock: if the player to move has
  // run out of time, the game ends as a timeout loss for them.
  checkClock(gameId: string): GameOverResult | null {
    const game = this.getGame(gameId);
    if (!game || game.isFinished || this.timeLeftForTurn(game) > 0) return null;

    const loserId = game.chess.turn() === 'w' ? game.playerW : game.playerB;
    return this.handleTimeOut(gameId, loserId);
  }

  private endGameIfFlagged(gameId: string): boolean {
    const result = this.checkClock(gameId);
    if (result) this.onClockExpired?.(gameId, result);
    return result !== null;
  }

  // Schedules the flag for the player to move, so a game ends on time even
  // if nobody makes a move or reports the timeout
  private armClock(gameId: string) {
    const game = this.getGame(gameId);
    if (!game || game.isFinished) return;

    clearTimeout(game.clockTimeout);
    const msLeft = Math.max(0, this.timeLeftForTurn(game)) * 1000;
    game.clockTimeout = setTimeout(() => {
      if (!this.endGameIfFlagged(gameId)) this.armClock(gameId);
    }, msLeft + 50);
  }

  private getTimeControlInSeconds(timeControl: string): number {
    const timeMap: Record<string, number> = {
      '3 min': 180,
      '5 min': 300,
      '10 min': 600,
    };

    return timeMap[timeControl] ?? 300;
  }

  buildGameStatePayload(
    gameId: string,
    game: GameInstance,
    userId: string,
  ): GameStateEmitPayload {
    const userColor: 'w' | 'b' = userId === game.playerW ? 'w' : 'b';
    const opponentId = userId === game.playerW ? game.playerB : game.playerW;

    const liveState = this.getGameState(gameId);

    return {
      gameId: gameId,
      color: userColor,
      opponentId: opponentId,
      fen: liveState?.fen ?? game.chess.fen(),
      currentTurn: (liveState?.turn ?? game.chess.turn()) as 'w' | 'b',
      gameHistory: liveState?.gameHistory ?? game.chess.history(),
      mode: game.mode,
      whiteTimeLeft: liveState?.whiteTimeLeft ?? game.whiteTimeLeft,
      blackTimeLeft: liveState?.blackTimeLeft ?? game.blackTimeLeft,
      chatHistory: liveState?.chatHistory ?? game.chatHistory ?? [],
    };
  }

  createGame(dto: CreateGameDto): { gameId: string; game: GameInstance } {
    const { mode, playerWId, level } = dto;

    const timeControl = dto.timeStamp ?? '5 min';
    let playerBId = dto.playerBId;
    let gameId = uuidv4();

    if (mode === 'bot') {
      playerBId = 'bot';
      gameId = `bot_${gameId}`;
    } else if (mode === 'ai') {
      playerBId = 'stockfish';
      gameId = `ai_${gameId}`;
    } else {
      playerBId = playerBId ?? 'unknown_player';
    }

    const newGame: GameInstance = {
      chess: new Chess(),
      mode: mode,
      level: level,
      playerW: playerWId,
      playerB: playerBId,
      timeStamp: timeControl as '3 min' | '5 min' | '10 min',
      whiteTimeLeft: this.getTimeControlInSeconds(timeControl),
      blackTimeLeft: this.getTimeControlInSeconds(timeControl),
      lastMoveTimestamp: Date.now(),
      chatHistory: [],
    };

    this.presenceService.updateStatus(playerBId, 'playing');
    this.presenceService.updateStatus(playerWId, 'playing');
    this.games.set(gameId, newGame);
    this.armClock(gameId);

    return { gameId, game: newGame };
  }

  getGame(gameId: string): GameInstance | undefined {
    return this.games.get(gameId);
  }

  makeMove(gameId: string, move: ChessMoveInput): MoveResult | null {
    const game = this.games.get(gameId);
    if (!game || game.isFinished) return null;

    // A move that arrives after the flag fell loses on time instead
    if (this.endGameIfFlagged(gameId)) return null;

    try {
      const currentTurn = game.chess.turn();
      const timeLeft = this.timeLeftForTurn(game);

      // Throws on an illegal move, so the clock is only charged for legal ones
      const result = game.chess.move(move);

      if (currentTurn === 'w') game.whiteTimeLeft = timeLeft;
      else game.blackTimeLeft = timeLeft;
      game.lastMoveTimestamp = Date.now();
      this.armClock(gameId);

      return {
        moveDetails: result as ChessMoveDetails,
        fen: game.chess.fen(),
        currentTurn: game.chess.turn() as 'w' | 'b',
        whiteTimeLeft: game.whiteTimeLeft,
        blackTimeLeft: game.blackTimeLeft,
      };
    } catch {
      return null;
    }
  }

  generateBotMove(gameId: string): MoveResult | null {
    const game = this.games.get(gameId);
    if (!game || game.isFinished || game.chess.isGameOver()) return null;
    if (this.endGameIfFlagged(gameId)) return null;

    const possibleMoves = game.chess.moves();
    const randomMove =
      possibleMoves[Math.floor(Math.random() * possibleMoves.length)];

    game.blackTimeLeft = this.timeLeftForTurn(game);

    const moveResult = game.chess.move(randomMove);

    game.lastMoveTimestamp = Date.now();
    this.armClock(gameId);

    return {
      moveDetails: moveResult as ChessMoveDetails,
      fen: game.chess.fen(),
      currentTurn: game.chess.turn() as 'w' | 'b',
      whiteTimeLeft: game.whiteTimeLeft,
      blackTimeLeft: game.blackTimeLeft,
    };
  }

  getGameState(gameId: string): GameState | null {
    const game = this.games.get(gameId);
    if (!game) return null;

    // Calculate the real time after a page refresh
    const now = Date.now();
    const elapsedSeconds = Math.floor((now - game.lastMoveTimestamp) / 1000);

    let currentWTime = game.whiteTimeLeft;
    let currentBTime = game.blackTimeLeft;

    if ((game.chess.turn() as 'w' | 'b') === 'w') {
      currentWTime = Math.max(0, currentWTime - elapsedSeconds);
    } else {
      currentBTime = Math.max(0, currentBTime - elapsedSeconds);
    }

    return {
      fen: game.chess.fen(),
      turn: game.chess.turn(),
      gameHistory: game.chess.history(),
      mode: game.mode,
      chatHistory: game.chatHistory,
      // Send the timer info
      whiteTimeLeft: currentWTime,
      blackTimeLeft: currentBTime,
    };
  }

  checkGameOver(gameId: string): GameOverResult | null {
    const game = this.getGame(gameId);
    if (!game || game.isFinished || !game.chess.isGameOver()) return null;

    const chess = game.chess;
    let winnerColor: 'w' | 'b' | null = null;

    let reason: GameOverResult['reason'] = 'DRAW';

    if (chess.isCheckmate()) {
      reason = 'CHECKMATE';
      winnerColor = chess.turn() === 'w' ? 'b' : 'w';
    } else if (chess.isStalemate()) {
      reason = 'STALEMATE';
    } else if (chess.isThreefoldRepetition()) {
      reason = 'THREEFOLD_REPETITION';
    } else if (chess.isDraw()) {
      reason = 'DRAW';
    }

    let winnerId: number | null = null;
    if (winnerColor === 'w') winnerId = parseInt(game.playerW);
    if (winnerColor === 'b') winnerId = parseInt(game.playerB);

    if (game.mode === 'online') {
      this.saveMatchResultSafely(
        parseInt(game.playerW),
        parseInt(game.playerB),
        winnerId,
      );
    }
    this.markAsFinished(gameId);
    return {
      winnerColor,
      winnerId,
      reason,
    };
  }

  surrender(gameId: string, surrenderPlayerId: string): GameOverResult | null {
    const game = this.getGame(gameId);
    if (!game || game.isFinished) return null;

    const winnerColor: 'w' | 'b' =
      surrenderPlayerId !== game.playerB ? 'b' : 'w';
    const winnerId = winnerColor === 'w' ? game.playerW : game.playerB;

    if (game.mode === 'online') {
      this.saveMatchResultSafely(
        parseInt(game.playerW),
        parseInt(game.playerB),
        parseInt(winnerId),
      );
    }
    this.markAsFinished(gameId);
    return { winnerColor, winnerId: parseInt(winnerId), reason: 'RESIGNATION' };
  }

  forceDraw(gameId: string): GameOverResult | null {
    const game = this.getGame(gameId);
    if (!game || game.isFinished) return null;

    if (game.mode === 'online') {
      this.saveMatchResultSafely(
        parseInt(game.playerW),
        parseInt(game.playerB),
        null,
      );
    }
    this.markAsFinished(gameId);
    return { winnerColor: null, winnerId: null, reason: 'DRAW' };
  }

  handleTimeOut(gameId: string, loserPlayerId: string): GameOverResult | null {
    const game = this.getGame(gameId);
    if (!game || game.isFinished) return null;

    const isWhiteLoser = String(loserPlayerId) === String(game.playerW);

    // The winner is not the one that got timed out
    const winnerColor: 'w' | 'b' = isWhiteLoser ? 'b' : 'w';
    const winnerId = winnerColor === 'w' ? game.playerW : game.playerB;

    // Save the match history
    if (game.mode === 'online') {
      this.saveMatchResultSafely(
        parseInt(game.playerW),
        parseInt(game.playerB),
        parseInt(winnerId),
      );
    }
    this.markAsFinished(gameId);
    return { winnerColor, winnerId: parseInt(winnerId), reason: 'TIMEOUT' };
  }

  deleteGame(gameId: string) {
    const game = this.getGame(gameId);
    if (!game) {
      return null;
    }
    clearTimeout(game.disconnectTimeout);
    clearTimeout(game.cleanupTimeout);
    clearTimeout(game.clockTimeout);
    this.games.delete(gameId);
  }
  markAsFinished(gameId: string) {
    const game = this.games.get(gameId);
    if (game) {
      game.isFinished = true;
      clearTimeout(game.disconnectTimeout);
      game.disconnectTimeout = undefined;
      clearTimeout(game.clockTimeout);
      game.clockTimeout = undefined;
      game.cleanupTimeout = setTimeout(
        () => this.deleteGame(gameId),
        this.FINISHED_GAME_TTL,
      );
      this.presenceService.updateStatus(game.playerB, 'online');
      this.presenceService.updateStatus(game.playerW, 'online');
    }
  }

  findActiveGameByUserId(
    userId: string,
  ): { gameId: string; game: GameInstance } | null {
    for (const [gameId, game] of this.games.entries()) {
      if (
        !game.isFinished &&
        (game.playerW === userId || game.playerB === userId)
      ) {
        return { gameId, game };
      }
    }
    return null;
  }

  startAbandonTimeout(gameId: string, loserUserId: string, server: Server) {
    const game = this.getGame(gameId);
    if (!game || game.isFinished || game.mode === 'bot') return;

    if (game.disconnectTimeout) clearTimeout(game.disconnectTimeout);

    console.log(
      `[Game] Starting the final countDown for ${loserUserId} in Game ${gameId}`,
    );

    game.disconnectTimeout = setTimeout(() => {
      if (game.isFinished) return;

      const isWhiteLoser = game.playerW === loserUserId;
      const winnerColor: 'w' | 'b' = isWhiteLoser ? 'b' : 'w';
      const winnerId = isWhiteLoser ? game.playerB : game.playerW;

      // Friend games are unrated, like every other way they can end
      if (game.mode === 'online') {
        this.saveMatchResultSafely(
          parseInt(game.playerW),
          parseInt(game.playerB),
          parseInt(winnerId),
        );
      }

      this.markAsFinished(gameId);

      server.to(gameId).emit('gameOver', {
        gameOver: {
          winnerColor,
          reason: 'DISCONNECTION_TIMEOUT',
        },
      });

      console.log(
        `[Game] ${gameId} has finished by disconnection TimeOut of user ${loserUserId}`,
      );

      this.deleteGame(gameId);
    }, this.ABANDON_TIME);
  }

  clearAbandonTimeout(gameId: string) {
    const game = this.games.get(gameId);
    if (game && game.disconnectTimeout) {
      clearTimeout(game.disconnectTimeout);
      game.disconnectTimeout = undefined;
      console.log(
        `[Game] Countdown has stopped ${gameId}. The player come back.`,
      );
    }
  }

  //do spectator
  async listActiveGames(): Promise<ActiveGameSummary[]> {
    const activeEntries = [...this.games.entries()].filter(
      ([, game]) => !game.isFinished,
    );

    // playerW is always a real user, in every mode.
    // playerB is only a real user when mode is 'online' ('bot'/'stockfish' otherwise).
    const idsToResolve = new Set<number>();
    for (const [, game] of activeEntries) {
      idsToResolve.add(parseInt(String(game.playerW)));
      if (game.mode === 'online' || game.mode === 'friend') {
        idsToResolve.add(parseInt(String(game.playerB)));
      }
    }

    const users: { id: number; username: string; avatarUrl: string | null }[] =
      await this.usersService.findByIds([...idsToResolve]);
    const userById = new Map(users.map((u) => [u.id, u]));

    return activeEntries.map(([gameId, game]) => {
      const w = userById.get(parseInt(String(game.playerW)));
      const summary: ActiveGameSummary = {
        gameId,
        playerW: game.playerW,
        playerB: game.playerB,
        mode: game.mode,
        playerWName: w?.username,
        playerWAvatar: w?.avatarUrl ?? undefined,
      };

      if (game.mode === 'online' || game.mode === 'friend') {
        const b = userById.get(parseInt(String(game.playerB)));
        summary.playerBName = b?.username;
        summary.playerBAvatar = b?.avatarUrl ?? undefined;
      }

      return summary;
    });
  }

  async buildSpectatorPayload(gameId: string) {
    const game = this.getGame(gameId);
    if (!game) return null;

    const state = this.getGameState(gameId);
    if (!state) return null;

    const idsToResolve = new Set<number>();
    idsToResolve.add(parseInt(String(game.playerW)));
    if (game.mode === 'online') {
      idsToResolve.add(parseInt(String(game.playerB)));
    }

    const users: { id: number; username: string; avatarUrl: string | null }[] =
      await this.usersService.findByIds([...idsToResolve]);
    const userById = new Map(users.map((u) => [u.id, u]));

    const w = userById.get(parseInt(String(game.playerW)));
    const b =
      game.mode === 'online'
        ? userById.get(parseInt(String(game.playerB)))
        : undefined;

    return {
      ...state,
      playerW: game.playerW,
      playerB: game.playerB,
      playerWName: w?.username,
      playerWAvatar: w?.avatarUrl ?? undefined,
      playerBName: b?.username,
      playerBAvatar: b?.avatarUrl ?? undefined,
    };
  }
}
