import {
  CallHandler,
  ExecutionContext,
  Injectable,
  Logger,
  NestInterceptor,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { Observable, catchError, finalize, throwError } from 'rxjs';

@Injectable()
export class LoggingInterceptor implements NestInterceptor {
  private readonly logger = new Logger(LoggingInterceptor.name);

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context.switchToHttp().getRequest<Request>();
    const response = context.switchToHttp().getResponse<Response>();
    const startedAt = Date.now();

    const isNotificationStream = request.originalUrl.includes('/notifications/stream');

    return next.handle().pipe(
      catchError((error: unknown) => {
        const message = error instanceof Error ? error.message : String(error);
        this.logger.error(`${request.method} ${request.originalUrl} failed: ${message}`);
        return throwError(() => error);
      }),
      finalize(() => {
        // SSE emits heartbeats through the observable. Do not log each heartbeat
        // as if it were a completed HTTP request.
        if (isNotificationStream) return;
        const duration = Date.now() - startedAt;
        this.logger.log(
          `${request.method} ${request.originalUrl} ${response.statusCode} ${duration}ms`,
        );
      }),
    );
  }
}
