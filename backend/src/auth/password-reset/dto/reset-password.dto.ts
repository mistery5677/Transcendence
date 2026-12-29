import { IsNotEmpty, IsString } from 'class-validator';
import { IsValidPassword } from 'src/common/validation/password.validator';

export class ResetPasswordDto {
  @IsString()
  @IsNotEmpty()
  token!: string;

  // Same policy as signup and password change
  @IsValidPassword()
  password!: string;
}
