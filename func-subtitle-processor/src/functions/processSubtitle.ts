import { app, InvocationContext } from "@azure/functions";
import * as fs from "fs";
import { promisify } from "util";
import * as path from "path";
import * as crypto from "crypto";
import * as FormData from "form-data";
import axios from "axios";
import { exec } from "child_process";
import { SpeechRecognitionResponseDto } from "../dtos/SpeechRecognitionResponse.dto";
import { plainToInstance } from "class-transformer";
import { RequestProcessSubtitleDto } from "../dtos/ProcessSubtitle.dto";
import { validate, validateOrReject } from "class-validator";
import SubtitleStatus from "../enums/SubtitleStatus";
import {
  setSubtitleResultWithError,
  setSubtitleResultWithSuccess,
} from "../mysql";

const execAsync = promisify(exec);

interface ISpeechRecognitionParams {
  audioPath: string;
  language: string;
  context: InvocationContext;
}

function validateAudioFile(audioPath: string): void {
  if (!fs.existsSync(audioPath)) {
    throw {
      status: SubtitleStatus.E_INVALID_AUDIO,
      message: `audioPath is not vaild: ${audioPath}`,
    };
  }

  const stats = fs.statSync(audioPath);
  if (!stats.isFile()) {
    throw {
      status: SubtitleStatus.E_INVALID_AUDIO,
      message: `audioPath is not mp3: ${audioPath}`,
    };
  }

  const maxSizeInBytes = 100 * 1024 * 1024;
  if (stats.size > maxSizeInBytes) {
    throw {
      status: SubtitleStatus.E_INVALID_AUDIO,
      message: `file size 100MB < ${stats.size} bytes`,
    };
  }
}

function validateVideoFile(videoPath: string) {
  if (!fs.existsSync(videoPath)) {
    throw {
      status: SubtitleStatus.E_INVALID_VIDEO,
      message: `videoPath is not valid: ${videoPath}`,
    };
  }

  const stats = fs.statSync(videoPath);
  if (stats.size === 0) {
    throw {
      status: SubtitleStatus.E_INVALID_VIDEO,
      message: `videoPath is empty: ${videoPath}`,
    };
  }

  const fd = fs.openSync(videoPath, "r");
  try {
    const buffer = Buffer.alloc(12);
    const bytesRead = fs.readSync(fd, buffer, 0, 12, 0);

    if (bytesRead < 8) {
      throw {
        status: SubtitleStatus.E_INVALID_VIDEO,
        message: `videoPath is too small: ${videoPath}`,
      };
    }

    const boxType = buffer.toString("ascii", 4, 8);
    if (boxType !== "ftyp") {
      throw {
        status: SubtitleStatus.E_INVALID_VIDEO,
        message: `missing ftyp box: ${videoPath}`,
      };
    }
  } finally {
    fs.closeSync(fd);
  }
}

async function speechRecognition({
  audioPath,
  language,
  context,
}: ISpeechRecognitionParams): Promise<SpeechRecognitionResponseDto> {
  try {
    const url = `https://eastus2.api.cognitive.microsoft.com/speechtotext/transcriptions:transcribe?api-version=2024-11-15`;
    if (!process.env.AZURE_AI_KEY) {
      throw {
        status: SubtitleStatus.E_UNKNOWN_ERROR,
        message: `AZURE_AI_KEY is not defined`,
      };
    }

    const form = new FormData();
    form.append("audio", fs.createReadStream(audioPath), {
      filename: "audio.mp3",
    });
    form.append("definition", JSON.stringify({ locales: ["en-US", language] }));

    const response = await axios.post(url, form, {
      headers: {
        ...form.getHeaders(),
        "Ocp-Apim-Subscription-Key": process.env.AZURE_AI_KEY,
      },
      maxContentLength: Infinity,
      maxBodyLength: Infinity,
      timeout: 565000,
    });

    const raw = response.data;
    const speechRecognitionResponseDto = plainToInstance(
      SpeechRecognitionResponseDto,
      raw
    );
    const errors = await validate(speechRecognitionResponseDto);

    if (errors.length > 0) {
      context.error(errors);
      throw {
        status: SubtitleStatus.E_AZURE_AI_INVALID_RESPONSE,
        message: `Cognitive service has invalid body`,
      };
    }

    return speechRecognitionResponseDto;
  } catch (error) {
    context.error(error);
    throw {
      status: SubtitleStatus.E_UNKNOWN_ERROR,
      message: `failed to request Cognitive service`,
    };
  }
}

export async function processSubtitle(
  queueItem: any,
  context: InvocationContext
): Promise<void> {
  const queueItemDto = plainToInstance(RequestProcessSubtitleDto, queueItem);
  validateOrReject(queueItemDto);
  const { sasUrl, requestId, language, hashedVideoUrl } = queueItemDto;

  // TODO
  // hashedVideoUrl 가 stt 에 이미 있다면 이쪽으로 바로 연결 시키는 로직 필요

  const tempDir = path.join("/tmp", crypto.randomBytes(8).toString("hex"));

  try {
    fs.mkdirSync(tempDir, { recursive: true });

    const videoPath = path.join(tempDir, "video.mp4");
    const audioPath = path.join(tempDir, "audio.mp3");
    const ffmpegPath = path.join(__dirname, "..", "bin", "ffmpeg");
    const response = await axios.get(sasUrl, { responseType: "stream" });
    const writer = fs.createWriteStream(videoPath);
    await new Promise<void>((resolve, reject) => {
      response.data.pipe(writer);
      response.data.on("error", reject);
      writer.on("finish", resolve);
    });

    // 다운로드 비디오 검증
    validateVideoFile(videoPath);
    await execAsync(
      `${ffmpegPath} -i "${videoPath}" -q:a 0 -map a "${audioPath}"`
    );

    // 변환된 오디오 검증
    validateAudioFile(audioPath);

    // STT 수행
    const stt = await speechRecognition({
      audioPath,
      language,
      context,
    });

    await setSubtitleResultWithSuccess({
      requestId,
      stt,
      context,
      hashedVideoUrl,
    });
  } catch (ex) {
    if ("status" in ex && "message" in ex) {
      await setSubtitleResultWithError({
        message: ex.message,
        status: ex.status,
        requestId,
        context,
      });
    }
  } finally {
    try {
      await fs.promises.rm(tempDir, { recursive: true, force: true });
    } catch (err) {
      context.error(err);
    }
  }
}

app.storageQueue("processSubtitle", {
  queueName: "subtitle-queue",
  connection: "AzureWebJobsStorage",
  handler: processSubtitle,
});
