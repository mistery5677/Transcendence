import { IsEmail, Matches } from 'class-validator';
import { IsValidPassword } from 'src/common/validation/password.validator';
import { NormalizeIdentity } from 'src/common/validation/normalize-identity';

export class RegisterDto {
  // @IsString()
  // @MinLength(1)
  // name!: string;

  @NormalizeIdentity()
  @Matches(/^[a-zA-Z0-9]+$/, {
    message: 'Username must contain only letters and numbers',
  })
  username!: string;

  @NormalizeIdentity()
  @IsEmail()
  email!: string;

  @IsValidPassword()
  password!: string;
}
