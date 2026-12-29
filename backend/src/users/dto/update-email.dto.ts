import { IsEmail } from 'class-validator';
import { NormalizeIdentity } from 'src/common/validation/normalize-identity';

export class UpdateEmailDto {
  @NormalizeIdentity()
  @IsEmail()
  email!: string;
}
