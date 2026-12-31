import { Module } from '@nestjs/common';
import { AuthorizationModule } from './authorization/authorization.module';
import { DatabaseModule } from './database/database.module';
import { HealthModule } from './health/health.module';
import { BuyersModule } from './buyers/buyers.module';
import { RealEstateModule } from './real-estate/real-estate.module';
import { ReservationsModule } from './reservations/reservations.module';
import { PaymentsModule } from './payments/payments.module';

@Module({
  imports: [AuthorizationModule, DatabaseModule, HealthModule, RealEstateModule, BuyersModule, ReservationsModule, PaymentsModule],
})
export class AppModule {}
