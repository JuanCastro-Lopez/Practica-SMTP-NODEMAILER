import { Transform, Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsEmail,
  IsInt,
  IsNotEmpty,
  IsString,
  Min,
  ValidateNested,
} from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class CreateOrderItemDto {
  @ApiProperty({
    description:
      'Identificador numérico del producto; se acepta como número o string numérico.',
    oneOf: [
      { type: 'string', example: '12' },
      { type: 'number', example: 12 },
    ],
  })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' && value.trim() ? Number(value) : value,
  )
  @IsInt()
  @Min(1)
  productId!: number;

  @ApiProperty({ description: 'Cantidad solicitada', example: 2, minimum: 1 })
  @IsInt()
  @Min(1)
  quantity!: number;
}

export class CreateOrderDto {
  @ApiProperty({ description: 'Nombre del cliente', example: 'Ana Pérez' })
  @IsString()
  @IsNotEmpty()
  customerName!: string;

  @ApiProperty({
    description: 'Correo del cliente donde se enviará la confirmación',
    example: 'ana@example.com',
  })
  @IsEmail()
  customerEmail!: string;

  @ApiProperty({ type: [CreateOrderItemDto], minItems: 1 })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => CreateOrderItemDto)
  items!: CreateOrderItemDto[];
}
