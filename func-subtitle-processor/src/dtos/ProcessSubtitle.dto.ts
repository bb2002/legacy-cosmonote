import {
  IsIn,
  IsOptional,
  IsString,
  IsUrl,
  IsUUID,
  registerDecorator,
  Validate,
  ValidationArguments,
  ValidationOptions,
  ValidatorConstraint,
  ValidatorConstraintInterface,
} from "class-validator";

@ValidatorConstraint({ async: false })
export class IsAzureBlobSasUrlConstraint
  implements ValidatorConstraintInterface
{
  validate(url: string): boolean {
    try {
      const urlObj = new URL(url);

      const azureBlobPattern =
        /^https:\/\/[a-z0-9]+\.blob\.core\.windows\.net\//;

      if (!azureBlobPattern.test(url)) {
        return false;
      }

      const searchParams = urlObj.searchParams;
      const requiredSasParams = ["sv", "se", "sp"];

      return requiredSasParams.every((param) => searchParams.has(param));
    } catch {
      return false;
    }
  }

  defaultMessage(): string {
    return "sasUrl must be a valid Azure Blob Storage SAS URL";
  }
}

export function IsAzureBlobSasUrl(validationOptions?: ValidationOptions) {
  return function (object: Object, propertyName: string) {
    registerDecorator({
      target: object.constructor,
      propertyName: propertyName,
      options: validationOptions,
      constraints: [],
      validator: IsAzureBlobSasUrlConstraint,
    });
  };
}

export class RequestProcessSubtitleDto {
  @IsString()
  @IsAzureBlobSasUrl()
  sasUrl: string;

  @IsString()
  hashedVideoUrl: string;

  @IsOptional()
  @IsString()
  @IsUUID(4, { message: "requestId must be a valid UUID v4" })
  requestId?: string;

  @IsString()
  @IsIn(["en-US", "ko-KR", "ja-JP", "zh-CN"], {
    message: "language must be one of: en-US, ko-KR, ja-JP, zh-CN",
  })
  language: "en-US" | "ko-KR" | "ja-JP" | "zh-CN";
}
