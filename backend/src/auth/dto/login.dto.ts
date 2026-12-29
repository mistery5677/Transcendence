import { IsNotEmpty, IsString } from 'class-validator';
import { NormalizeIdentity } from 'src/common/validation/normalize-identity';

export class LoginDto {
  @IsNotEmpty()
  @IsString()
  @NormalizeIdentity()
  identity!: string;

  // Compared exactly as typed: trimming it would make a password that was
  // saved with surrounding whitespace impossible to log in with
  @IsString()
  @IsNotEmpty()
  password!: string;
}
