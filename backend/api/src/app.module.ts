import { Module } from '@nestjs/common';
import { AuthorizationModule } from './authorization/authorization.module';
import { DatabaseModule } from './database/database.module';
import { HealthModule } from './health/health.module';

@Module({
  imports: [AuthorizationModule, DatabaseModule, HealthModule],
})
export class AppModule {}