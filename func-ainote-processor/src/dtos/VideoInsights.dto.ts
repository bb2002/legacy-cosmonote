import { Type } from "class-transformer";
import {
  IsArray,
  IsNumber,
  IsString,
  ValidateNested,
  IsNotEmpty,
} from "class-validator";

class HighlightDto {
  @IsString()
  @IsNotEmpty()
  filename: string;

  @IsNumber()
  startSec: number;

  @IsNumber()
  endSec: number;
}

export class VideoInsightsDto {
  @IsString()
  @IsNotEmpty()
  language: string;

  @IsString()
  @IsNotEmpty()
  hashed_video_url: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => HighlightDto)
  highlights: HighlightDto[];
}
