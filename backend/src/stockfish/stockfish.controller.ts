import { Body, Controller, Post, UseGuards } from '@nestjs/common';
import { StockfishService } from './stockfish.service';
import { AnalyzeDto } from './dto/analyze.dto';
import { AuthGuard } from 'src/auth/guard/auth.guard';

@UseGuards(AuthGuard)
@Controller('stockfish')
export class StockfishController {
  constructor(private readonly stockfishService: StockfishService) {}

  @Post('analyze')
  async analyze(@Body() dto: AnalyzeDto) {
    return this.stockfishService.analyzePosition(
      dto.fen,
      dto.level ?? 5,
      dto.moveTimeMs ?? 400,
    );
  }
}
