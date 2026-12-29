import {
  ArgumentsHost,
  Catch,
  ConflictException,
  ExceptionFilter,
} from '@nestjs/common';
import { BaseExceptionFilter } from '@nestjs/core';
import { Prisma } from '@prisma/client';

// Services check for duplicates before writing, but two concurrent requests
// can both pass that check; the database's unique constraint then rejects the
// second write (P2002). That is a conflict, not a server error, so it becomes
// a 409 instead of a 500. Other Prisma errors keep the default handling.
@Catch(Prisma.PrismaClientKnownRequestError)
export class PrismaUniqueFilter
  extends BaseExceptionFilter
  implements ExceptionFilter
{
  catch(error: Prisma.PrismaClientKnownRequestError, host: ArgumentsHost) {
    if (error.code === 'P2002' && host.getType() === 'http') {
      return super.catch(
        new ConflictException('This value is already in use'),
        host,
      );
    }
    return super.catch(error, host);
  }
}
