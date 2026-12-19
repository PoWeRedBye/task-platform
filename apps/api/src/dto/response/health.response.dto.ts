import { ApiProperty } from '@nestjs/swagger';

export enum HealthStatus {
  Ok = 'ok',
}

export class HealthResponseDto {
  @ApiProperty({ enum: HealthStatus, enumName: 'HealthStatus', example: HealthStatus.Ok })
  status: HealthStatus;

  @ApiProperty({ description: 'Process uptime in whole seconds.', example: 1234 })
  uptime: number;
}
