import { Global, Module } from '@nestjs/common';
import { SocketSessionsService } from './socket-sessions.service';

@Global()
@Module({
  providers: [SocketSessionsService],
  exports: [SocketSessionsService],
})
export class SocketSessionsModule {}
