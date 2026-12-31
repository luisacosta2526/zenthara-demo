import { Injectable, ServiceUnavailableException } from '@nestjs/common';

/**
 * Puerto de entrega de correo. Permanece deshabilitado hasta integrar un
 * proveedor real, verificar dominio/remitente y configurar secretos externos.
 * No simula envíos ni registra enlaces o tokens.
 */
@Injectable()
export class EmailDeliveryService {
  isReady(): boolean {
    return false;
  }

  async sendInvitation(_email: string, _link: string, _role: string): Promise<void> {
    throw new ServiceUnavailableException(
      'El servicio de correo de ZENTHARA todavía no está configurado.',
    );
  }
}
