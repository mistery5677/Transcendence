import { Injectable, Logger } from '@nestjs/common';
import { parse } from 'cookie';
import { Server } from 'socket.io';
import type { AuthenticatedSocket } from 'src/common/types/authenticated-socket.interface';
import { SESSION_COOKIE } from 'src/auth/session';

// Lets HTTP code act on a user's open sockets without depending on the
// gateways (which would create circular module imports).
@Injectable()
export class SocketSessionsService {
  private readonly logger = new Logger(SocketSessionsService.name);
  private server?: Server;

  setServer(server: Server) {
    this.server = server;
  }

  // Closes the user's open sockets after their sessions were revoked. Sockets
  // opened with `keepToken` belong to the browser that made the change, which
  // just received a fresh cookie, so they are left alone.
  disconnectUserSockets(userId: number, keepToken?: string) {
    if (!this.server) return;

    let count = 0;
    for (const socket of this.server.sockets.sockets.values()) {
      const user = (socket as AuthenticatedSocket).data?.user;
      if (user?.userId !== String(userId)) continue;

      const token = parse(socket.handshake.headers.cookie ?? '')[
        SESSION_COOKIE
      ];
      if (keepToken && token === keepToken) continue;

      socket.disconnect(true);
      count++;
    }
    if (count > 0) {
      this.logger.log(`Closed ${count} revoked socket(s) of user ${userId}`);
    }
  }
}
