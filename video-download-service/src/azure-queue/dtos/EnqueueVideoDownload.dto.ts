import { Type } from 'class-transformer';
import {
  IsNumber,
  IsString,
  IsUrl,
  Validate,
  ValidationArguments,
  ValidatorConstraint,
  ValidatorConstraintInterface,
} from 'class-validator';

@ValidatorConstraint({ name: 'IsValidAcKrViewerUrl', async: false })
class IsValidAcKrViewerUrlConstraint implements ValidatorConstraintInterface {
  validate(url: string, _args: ValidationArguments) {
    try {
      const parsed = new URL(url);

      const hostOk = parsed.hostname.endsWith('.ac.kr');
      const pathOk = parsed.pathname.endsWith('viewer.php');
      const idParam = parsed.searchParams.get('id');
      const idOk = idParam !== null && /^\d+$/.test(idParam);

      return hostOk && pathOk && idOk;
    } catch {
      return false;
    }
  }

  defaultMessage(_args: ValidationArguments) {
    return 'videoUrl must be a viewer.php URL from an ac.kr domain and include a numeric id parameter.';
  }
}

export class EnqueueVideoDownloadDto {
  @IsNumber()
  @Type(() => Number)
  videoId: number;

  @IsUrl({}, { message: '유효한 URL 형식이 아닙니다.' })
  @Validate(IsValidAcKrViewerUrlConstraint)
  videoUrl: string;

  @IsString()
  moodleSession: string;
}
