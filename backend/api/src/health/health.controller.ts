import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';

@Controller('health')
export class HealthController {
  constructor(private readonly database: DatabaseService) {}

  @Get()
  check(): { status: string; service: string } {
    return { status: 'ok', service: 'zenthara-api' };
  }

  @Get('ready')
  async readiness(): Promise<{ status: string; database: string }> {
    if (!this.database.isConfigured()) {
      throw new ServiceUnavailableException({
        status: 'not_ready',
        database: 'not_configured',
      });
    }

    const connected = await this.database.checkConnection();
    if (!connected) {
      throw new ServiceUnavailableException({
        status: 'not_ready',
        database: 'unavailable',
      });
    }

    return { status: 'ready', database: 'connected' };
  }
}