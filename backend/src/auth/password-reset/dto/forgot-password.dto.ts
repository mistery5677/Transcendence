import { IsEmail } from 'class-validator';
import { NormalizeIdentity } from 'src/common/validation/normalize-identity';

export class ForgotPasswordDto {
  @NormalizeIdentity()
  @IsEmail()
  email!: string;
}
