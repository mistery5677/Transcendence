import { IsString, Matches } from 'class-validator';
import { NormalizeIdentity } from 'src/common/validation/normalize-identity';

export class UpdateUsernameDto {
  @NormalizeIdentity()
  @IsString()
  @Matches(/^[a-zA-Z0-9]+$/)
  username!: string;
}
