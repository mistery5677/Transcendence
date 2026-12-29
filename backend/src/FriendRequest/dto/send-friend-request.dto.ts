import { IsNotEmpty, IsString } from 'class-validator';
import { NormalizeIdentity } from 'src/common/validation/normalize-identity';

export class SendFriendRequestDto {
  @NormalizeIdentity()
  @IsString()
  @IsNotEmpty()
  targetUsername!: string;
}
