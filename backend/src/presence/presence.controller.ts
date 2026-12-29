import {
  Controller,
  Get,
  Param,
  ParseIntPipe,
  UseGuards,
} from '@nestjs/common';
import { AuthGuard } from 'src/auth/guard/auth.guard';
import { UsersService } from 'src/users/users.service';
import { PresenceService } from './presence.service';

@UseGuards(AuthGuard)
@Controller('presence')
export class PresenceController {
  constructor(
    private readonly presenceService: PresenceService,
    private readonly usersService: UsersService,
  ) {}

  @Get('online-user')
  async allOnlineUsers() {
    const connectedUsers = this.presenceService.getConnectedUsers();

    const onlineUsersData = await this.usersService.findByIds(connectedUsers);

    return onlineUsersData;
  }

  @Get(':id')
  getUserStatus(@Param('id', ParseIntPipe) userId: number) {
    // Wrapped in an object so the response is JSON, not a bare text body
    return { status: this.presenceService.getStatus(userId) };
  }
}
