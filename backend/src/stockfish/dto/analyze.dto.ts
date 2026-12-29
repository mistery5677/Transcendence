import {
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export class AnalyzeDto {
  // The position itself is validated with chess.js in StockfishService
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  fen!: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(20)
  level?: number;

  // Bounded so one request cannot hold the shared engine for long
  @IsOptional()
  @IsInt()
  @Min(50)
  @Max(2000)
  moveTimeMs?: number;
}
