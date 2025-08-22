import { Type } from "class-transformer";
import {
  IsString,
  IsNumber,
  IsArray,
  ValidateNested,
  Min,
  Max,
} from "class-validator";

export class Word {
  @IsString()
  text: string;

  @IsNumber()
  @Min(0)
  offsetMilliseconds: number;

  @IsNumber()
  @Min(0)
  durationMilliseconds: number;
}

export class Phrase {
  @IsNumber()
  @Min(0)
  offsetMilliseconds: number;

  @IsNumber()
  @Min(0)
  durationMilliseconds: number;

  @IsString()
  text: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => Word)
  words: Word[];

  @IsString()
  locale: string;

  @IsNumber()
  @Min(0)
  @Max(1)
  confidence: number;
}

export class CombinedPhrase {
  @IsString()
  text: string;
}

export class SpeechRecognitionResponseDto {
  @IsNumber()
  @Min(0)
  durationMilliseconds: number;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CombinedPhrase)
  combinedPhrases: CombinedPhrase[];

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => Phrase)
  phrases: Phrase[];
}
