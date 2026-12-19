import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class ValidationIssueDto {
  @ApiProperty({ description: 'Dot-separated path of the invalid field.', example: 'title' })
  path: string;

  @ApiProperty({ example: 'Title must not be empty' })
  message: string;
}

/** Error body returned by the API for every non-2xx response. */
export class ApiErrorResponseDto {
  @ApiProperty({ example: 400 })
  statusCode: number;

  @ApiProperty({ example: 'Bad Request' })
  error: string;

  @ApiProperty({ example: 'Validation failed' })
  message: string;

  @ApiPropertyOptional({ type: [ValidationIssueDto] })
  issues?: ValidationIssueDto[];
}
