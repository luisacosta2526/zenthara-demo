import { Global, Module } from '@nestjs/common';
import { AuthCryptoService } from './auth-crypto.service';
import { AuthorizationService } from './authorization.service';

@Global()
@Module({
  providers: [AuthCryptoService, AuthorizationService],
  exports: [AuthCryptoService, AuthorizationService],
})
export class AuthorizationModule {}