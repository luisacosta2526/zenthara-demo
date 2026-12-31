import { Global, Module } from '@nestjs/common';
import { AuthCryptoService } from './auth-crypto.service';
import { AuthorizationService } from './authorization.service';
import { IdentityService } from './identity.service';

@Global()
@Module({
  providers: [AuthCryptoService, AuthorizationService, IdentityService],
  exports: [AuthCryptoService, AuthorizationService, IdentityService],
})
export class AuthorizationModule {}