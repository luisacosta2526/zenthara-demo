import { Module } from '@nestjs/common';
import { AuthorizationModule } from './authorization/authorization.module';
import { DatabaseModule } from './database/database.module';
import { HealthModule } from './health/health.module';
import { BuyersModule } from './buyers/buyers.module';
import { RealEstateModule } from './real-estate/real-estate.module';

@Module({
  imports: [AuthorizationModule, DatabaseModule, HealthModule, RealEstateModule, BuyersModule],
})
export class AppModule {}
