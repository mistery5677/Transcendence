import { Transform, TransformFnParams } from 'class-transformer';
import { IsNotEmpty, IsString } from 'class-validator';
import { NormalizeIdentity } from 'src/common/validation/normalize-identity';

export class LoginDto {
  @IsNotEmpty()
  @IsString()
  @NormalizeIdentity()
  identity!: string;

  @IsString()
  @Transform(({ value }: TransformFnParams) => (value as string).trim())
  password!: string;
}
