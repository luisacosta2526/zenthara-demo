import { Global, Module } from '@nestjs/common';
import { AuthCryptoService } from './auth-crypto.service';
import { AuthorizationService } from './authorization.service';
import { IdentityService } from './identity.service';
import { AuthController } from './auth.controller';

@Global()
@Module({
  controllers: [AuthController],
  providers: [AuthCryptoService, AuthorizationService, IdentityService],
  exports: [AuthCryptoService, AuthorizationService, IdentityService],
})
export class AuthorizationModule {}