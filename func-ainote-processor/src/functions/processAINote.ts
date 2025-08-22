import { app, InvocationContext } from "@azure/functions";
import { RequestProcessAINoteDto } from "../dtos/RequestProcessAINote.dto";
import { validateOrReject } from "class-validator";
import { plainToInstance } from "class-transformer";
import { isSubtitleReady } from "../libs/mysql";
import { enqueueSubtitle, enqueueVideoInsight } from "../libs/azure-queue";
import {
  getHighlightImage,
  isVideoInsightReady,
} from "../libs/azure-blobstorage";
import { SpeechRecognitionResponseDto } from "../dtos/SpeechRecognitionResponse.dto";
import { VideoInsightsDto } from "../dtos/VideoInsights.dto";
import DocumentIntelligence, {
  AnalyzeResultOutput,
  getLongRunningPoller,
  isUnexpected,
} from "@azure-rest/ai-document-intelligence";
import pLimit from "p-limit";
import * as path from "path";
import * as crypto from "crypto";
import * as fs from "fs";

interface IPollingSubtitle {
  hashedVideoUrl: string;
  sasUrl: string;
  language: string;
  context: InvocationContext;
}

interface IPollingVideoInsights {
  hashedVideoUrl: string;
  language: string;
  sasUrl: string;
}

interface TextedVideo {
  start: number;
  end: number;
  ocrText: string;
  spokenText: string;
}

interface SubtitleSegment {
  start: number;
  end: number;
  text: string;
}

const endpoint = process.env.AZURE_DOCUMENT_INTELLIGENCE_ENDPOINT!;
const key = process.env.AZURE_DOCUMENT_INTELLIGENCE_KEY!;
const limit = pLimit(3);

const client = DocumentIntelligence(endpoint, { key });

async function pollingSubtitle({
  hashedVideoUrl,
  sasUrl,
  language,
  context,
}: IPollingSubtitle) {
  let subtitle = await isSubtitleReady(hashedVideoUrl, context);
  if (subtitle) {
    const raw = JSON.parse(subtitle.stt);
    return plainToInstance(SpeechRecognitionResponseDto, raw);
  }

  await enqueueSubtitle({
    language,
    sasUrl,
    hashedVideoUrl,
  });

  const interval = 5000;
  const timeout = 9 * 60 * 1000 + 30 * 1000;
  const maxAttempts = Math.floor(timeout / interval);

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, interval));

    subtitle = await isSubtitleReady(hashedVideoUrl, context);
    if (subtitle && subtitle.stt) {
      const raw = JSON.parse(subtitle.stt);
      return plainToInstance(SpeechRecognitionResponseDto, raw);
    }
  }

  throw new Error("Subtitle not ready after 9 minutes 30 seconds.");
}

async function pollingVideoInsights({
  hashedVideoUrl,
  language,
  sasUrl,
}: IPollingVideoInsights) {
  const manifest = await isVideoInsightReady(hashedVideoUrl);
  if (manifest) {
    return plainToInstance(VideoInsightsDto, JSON.parse(manifest));
  }

  await enqueueVideoInsight({
    hashedVideoUrl,
    sasUrl,
    language,
  });

  const interval = 5000;
  const timeout = 9 * 60 * 1000 + 30 * 1000;
  const maxAttempts = Math.floor(timeout / interval);

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    await new Promise((resolve) => setTimeout(resolve, interval));
    const manifest = await isVideoInsightReady(hashedVideoUrl);
    if (manifest) {
      return plainToInstance(VideoInsightsDto, JSON.parse(manifest));
    }
  }

  throw new Error("video-insights not ready after 9 minutes 30 seconds.");
}

function flattenSubtitle(
  subtitles: SpeechRecognitionResponseDto[]
): SubtitleSegment[] {
  const segments: SubtitleSegment[] = [];

  for (const block of subtitles) {
    for (const phrase of block.phrases) {
      const startSec = phrase.offsetMilliseconds / 1000;
      const endSec = startSec + phrase.durationMilliseconds / 1000;

      segments.push({
        start: startSec,
        end: endSec,
        text: phrase.text,
      });
    }
  }

  return segments.sort((a, b) => a.start - b.start);
}

async function performOCR(imagePath: string) {
  console.log("performOCR", imagePath);
  const imageBuffer = fs.readFileSync(imagePath);
  const initialResponse = await client
    .path("/documentModels/{modelId}:analyze", "prebuilt-read")
    .post({
      contentType: "application/octet-stream",
      body: imageBuffer,
    });

  if (isUnexpected(initialResponse)) {
    throw initialResponse.body.error;
  }

  const poller = getLongRunningPoller(client, initialResponse);
  const response = await poller.pollUntilDone();

  return (response.body as { analyzeResult: AnalyzeResultOutput })
    .analyzeResult;
}

function mergeOCRAndSubtitle(
  highlights: { startSec: number; endSec: number }[],
  ocrResults: AnalyzeResultOutput[],
  subtitles: SpeechRecognitionResponseDto[]
): TextedVideo[] {
  const subtitleSegments = flattenSubtitle(subtitles);
  const mapped: TextedVideo[] = [];

  for (let i = 0; i < highlights.length; i++) {
    const highlight = highlights[i];
    const ocr = ocrResults[i];

    const ocrText =
      ocr.pages
        ?.map((p) => p.lines.map((l) => l.content).join(" "))
        .join("\n") || "";

    const spokenSegments = subtitleSegments.filter(
      (seg) => seg.start >= highlight.startSec && seg.end <= highlight.endSec
    );
    const spokenText = spokenSegments.map((seg) => seg.text).join(" ");

    mapped.push({
      start: highlight.startSec,
      end: highlight.endSec,
      ocrText,
      spokenText,
    });
  }

  for (const seg of subtitleSegments) {
    const exists = mapped.some((m) => seg.start >= m.start && seg.end <= m.end);
    if (!exists) {
      mapped.push({
        start: seg.start,
        end: seg.end,
        ocrText: "",
        spokenText: seg.text,
      });
    }
  }

  mapped.sort((a, b) => a.start - b.start);
  return mapped;
}

export async function processAINote(
  queueItem: unknown,
  context: InvocationContext
): Promise<void> {
  const queueItemDto = plainToInstance(RequestProcessAINoteDto, queueItem);
  await validateOrReject(queueItemDto);
  const { sasUrl, requestId, language, hashedVideoUrl } = queueItemDto;
  console.log("hasehdVideoUrl: ", hashedVideoUrl, "enqueued");

  // 자막 생성과 인사이트 출력 대기
  const [subtitle, videoInsights] = await Promise.all([
    pollingSubtitle({ hashedVideoUrl, sasUrl, language, context }),
    pollingVideoInsights({ hashedVideoUrl, sasUrl, language }),
  ]);

  const tempDir = path.join("/tmp", crypto.randomBytes(8).toString("hex"));

  try {
    fs.mkdirSync(tempDir, { recursive: true });
    console.log("created tempdir", tempDir);

    await Promise.all(
      videoInsights.highlights.map(({ filename }) =>
        limit(async () => {
          await getHighlightImage({ hashedVideoUrl, filename, tempDir });
          context.log(`Downloaded ${filename}`);
        })
      )
    );

    const ocrResults: AnalyzeResultOutput[] = await Promise.all(
      videoInsights.highlights.map(({ filename }) =>
        limit(async () => {
          context.log(`Starting OCR for ${filename}`);
          const res = await performOCR(path.join(tempDir, filename));
          context.log(`OCR complete for ${filename}`);
          return res;
        })
      )
    );

    const textedVideo = mergeOCRAndSubtitle(
      videoInsights.highlights,
      ocrResults,
      Array.isArray(subtitle) ? subtitle : [subtitle]
    );
    console.log("=-=-= RESULT =-=-=");
    console.log(JSON.stringify(textedVideo));
    console.log("end");
  } catch (ex) {
    context.error(ex);
  } finally {
  }
}

app.storageQueue("processAINote", {
  queueName: "ainote-queue",
  connection: "AZURE_STORAGE_CONNECTION_STRING",
  handler: processAINote,
});
