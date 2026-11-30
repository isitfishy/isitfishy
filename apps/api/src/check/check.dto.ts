import { ApiProperty } from '@nestjs/swagger';
import { IsString, Length, Matches } from 'class-validator';

export class CheckDto {
  @ApiProperty({
    description: 'A link, QR payload or SMS body. Checked in memory and never stored.',
    example: 'PTT: Gonderiniz bekletiliyor ptt-teslimat-bilgi.xyz/tr',
  })
  @IsString()
  @Length(1, 4000)
  input!: string;
}

export class CheckHashDto {
  @ApiProperty({
    description:
      'SHA-256 of a file too large to send, as 64 hex digits. Only this value is looked up.',
    pattern: '^[0-9a-fA-F]{64}$',
    example: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
  })
  @IsString()
  @Matches(/^[0-9a-f]{64}$/i, { message: 'sha256 must be 64 hexadecimal digits' })
  sha256!: string;
}
