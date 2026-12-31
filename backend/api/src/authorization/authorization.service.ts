import { Injectable } from '@nestjs/common';
import {
  Permission,
  roleHasPermission,
  UserRole,
} from './roles';

@Injectable()
export class AuthorizationService {
  hasPermission(role: UserRole, permission: Permission): boolean {
    return roleHasPermission(role, permission);
  }

  assertKnownRole(role: string): role is UserRole {
    return [
      'owner_admin',
      'backup_admin',
      'secretary',
      'seller',
      'buyer',
    ].includes(role);
  }
}
