import { forwardRef, Module } from '@nestjs/common';
import { UsersModule } from 'src/users/users.module';
import { PresenceController } from './presence.controller';
import { PresenceService } from './presence.service';
import { GameModule } from 'src/game/game.module';
import { NotificationModule } from 'src/notification/notification.module';

@Module({
  // JwtService comes from the global JwtModule configured in AuthModule; a
  // local JwtModule import would shadow it with one that has no secret
  imports: [UsersModule, NotificationModule, forwardRef(() => GameModule)],
  controllers: [PresenceController],
  providers: [PresenceService],
  exports: [PresenceService],
})
export class PresenceModule {}
