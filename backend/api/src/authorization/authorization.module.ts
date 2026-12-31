import { Global, Module } from '@nestjs/common';
import { AuthCryptoService } from './auth-crypto.service';
import { AuthorizationService } from './authorization.service';
import { IdentityService } from './identity.service';
import { AuthController } from './auth.controller';
import { InvitationsController } from './invitations.controller';
import { TenantInvitationsController } from './tenant-invitations.controller';
import { EmailDeliveryService } from './email-delivery.service';
import { SessionGuard, TenantRoleGuard } from './auth.guards';
import { TenantAccessService } from './tenant-access.service';

@Global()
@Module({
  controllers: [AuthController, InvitationsController, TenantInvitationsController],
  providers: [
    AuthCryptoService,
    AuthorizationService,
    IdentityService,
    TenantAccessService,
    SessionGuard,
    TenantRoleGuard,
    EmailDeliveryService,
  ],
  exports: [
    AuthCryptoService,
    AuthorizationService,
    IdentityService,
    TenantAccessService,
    SessionGuard,
    TenantRoleGuard,
  ],
})
export class AuthorizationModule {}
