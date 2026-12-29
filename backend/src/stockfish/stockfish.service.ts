import {
  BadRequestException,
  Injectable,
  Logger,
  OnModuleDestroy,
  ServiceUnavailableException,
} from '@nestjs/common';
import { spawn, ChildProcessWithoutNullStreams } from 'child_process';
import * as readline from 'readline';
import { validateFen } from 'chess.js';

export type StockfishAnalysis = {
  bestMove: string;
  depth?: number;
  positionEvaluation?: string;
  possibleMate?: string;
  pv?: string;
};

// The engine answers whatever request it is currently working on, so it only
// ever runs one analysis at a time: requests from every game wait in a queue
// and each one sends its own skill level and position.
@Injectable()
export class StockfishService implements OnModuleDestroy {
  private readonly logger = new Logger(StockfishService.name);
  private engine: ChildProcessWithoutNullStreams | null = null;
  private rl: readline.Interface | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  // Rejects the analysis in progress if the engine dies underneath it
  private failCurrent: ((error: Error) => void) | null = null;

  private ensureEngine() {
    if (this.engine) return;

    const bin = process.env.STOCKFISH_PATH || '/usr/bin/stockfish';
    const engine = spawn(bin, [], { stdio: 'pipe' });
    this.engine = engine;
    this.rl = readline.createInterface({ input: engine.stdout });

    // Without these listeners a missing binary or a crashed engine emits an
    // unhandled 'error' event and takes the whole Node process down.
    const onFailure = (error: Error) => {
      if (this.engine !== engine) return;
      this.logger.error(`Stockfish engine failed: ${error.message}`);
      this.resetEngine();
      this.failCurrent?.(error);
    };
    engine.on('error', onFailure);
    engine.stdin.on('error', onFailure);
    engine.on('exit', (code, signal) =>
      onFailure(new Error(`engine exited (code ${code}, signal ${signal})`)),
    );

    this.send('uci');
    this.logger.log('Stockfish engine started');
  }

  private send(cmd: string) {
    this.engine?.stdin.write(cmd + '\n');
  }

  private resetEngine() {
    const engine = this.engine;
    this.engine = null;
    this.rl?.close();
    this.rl = null;
    if (engine && engine.exitCode === null) engine.kill();
  }

  /// Analyze a position given its FEN string and return the best move and evaluation.
  /// @param fen The FEN string representing the chess position.
  /// @param level The skill level of the engine (0-20). Default is 5.
  /// @param moveTimeMs The time in milliseconds to spend analyzing the position. Default is 400ms.
  analyzePosition(
    fen: string,
    level = 5,
    moveTimeMs = 400,
  ): Promise<StockfishAnalysis> {
    // The FEN goes straight into a UCI command, so anything that is not a
    // well-formed position (e.g. a newline followed by another command) is
    // rejected before it reaches the engine.
    if (!validateFen(fen).ok) {
      return Promise.reject(new BadRequestException('Invalid FEN'));
    }
    const safeLevel = Math.max(0, Math.min(20, Math.trunc(level)));
    const safeMoveTime = Math.max(50, Math.min(2000, Math.trunc(moveTimeMs)));

    const run = () => this.runAnalysis(fen, safeLevel, safeMoveTime);
    const result = this.queue.then(run, run);
    this.queue = result.catch(() => undefined);
    return result;
  }

  private runAnalysis(
    fen: string,
    level: number,
    moveTimeMs: number,
  ): Promise<StockfishAnalysis> {
    this.ensureEngine();
    const rl = this.rl;
    if (!rl) {
      return Promise.reject(
        new ServiceUnavailableException('Stockfish not available'),
      );
    }

    return new Promise<StockfishAnalysis>((resolve, reject) => {
      let depth: number | undefined;
      let positionEvaluation: string | undefined;
      let possibleMate: string | undefined;
      let pv: string | undefined;

      const finish = (outcome: () => void) => {
        clearTimeout(timeout);
        rl.off('line', onLine);
        this.failCurrent = null;
        outcome();
      };

      this.failCurrent = () =>
        finish(() =>
          reject(new ServiceUnavailableException('Stockfish not available')),
        );

      const timeout = setTimeout(() => {
        // A stuck engine would block the queue, so it is replaced
        this.resetEngine();
        finish(() => reject(new Error('Stockfish timeout')));
      }, moveTimeMs + 3000);

      const onLine = (line: string) => {
        if (line.startsWith('info')) {
          const depthMatch = line.match(/\bdepth\s+(\d+)/);
          const cpMatch = line.match(/\bscore\s+cp\s+(-?\d+)/);
          const mateMatch = line.match(/\bscore\s+mate\s+(-?\d+)/);
          const pvMatch = line.match(/\bpv\s+(.+)$/);

          if (depthMatch) depth = Number(depthMatch[1]);
          if (cpMatch) positionEvaluation = cpMatch[1];
          if (mateMatch) possibleMate = mateMatch[1];
          if (pvMatch) pv = pvMatch[1];

          return;
        }

        if (!line.startsWith('bestmove')) return;

        const move = line.split(' ')[1];
        if (!move || move === '(none)' || move === 'none') {
          finish(() => reject(new Error('Stockfish returned no move')));
          return;
        }

        finish(() =>
          resolve({
            bestMove: move,
            depth,
            positionEvaluation,
            possibleMate,
            pv,
          }),
        );
      };

      rl.on('line', onLine);

      this.send(`setoption name Skill Level value ${level}`);
      this.send('ucinewgame');
      this.send(`position fen ${fen}`);
      this.send(`go movetime ${moveTimeMs}`);
    });
  }

  async getBestMove(fen: string, level = 5, moveTimeMs = 400): Promise<string> {
    const analysis = await this.analyzePosition(fen, level, moveTimeMs);
    return analysis.bestMove;
  }

  onModuleDestroy() {
    this.resetEngine();
  }
}
