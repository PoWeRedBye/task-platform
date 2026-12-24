import type { DynamicModule } from '@nestjs/common';
import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';

import type { ServiceConfig } from '@task-platform/nest-common';
import {
  APP_CONFIG,
  AccessTokenVerifier,
  AuthGuard,
  CognitoAccessTokenVerifier,
  HealthController,
  JsonLogger,
} from '@task-platform/nest-common';

import { GroupsController, MeController } from './controllers/index.js';
import { PrismaModule } from './database/index.js';
import { GroupsRepository, PrismaGroupsRepository } from './repository/index.js';
import {
  CognitoUserDirectory,
  GroupsService,
  InvitationsService,
  UserDirectory,
} from './services/index.js';

@Module({})
export class AppModule {
  /** Config and logger are created before Nest starts, so they are passed in, not discovered. */
  static forRoot(config: ServiceConfig, logger: JsonLogger): DynamicModule {
    return {
      module: AppModule,
      global: true,
      imports: [PrismaModule],
      controllers: [HealthController, MeController, GroupsController],
      providers: [
        { provide: APP_CONFIG, useValue: config },
        { provide: JsonLogger, useValue: logger },
        GroupsService,
        InvitationsService,
        // The same user pool as the tasks API: its JWKS is cached after the first request.
        { provide: AccessTokenVerifier, useValue: new CognitoAccessTokenVerifier(config) },
        // Reads the caller's email address from the user pool (GetUser with their token).
        { provide: UserDirectory, useValue: new CognitoUserDirectory(config) },
        // Every route requires a valid access token unless marked @Public().
        { provide: APP_GUARD, useClass: AuthGuard },
        // The abstract class is the DI token; tests use an in-memory implementation.
        { provide: GroupsRepository, useClass: PrismaGroupsRepository },
      ],
      exports: [APP_CONFIG, JsonLogger],
    };
  }
}
