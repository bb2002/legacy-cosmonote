import { QueueClient } from "@azure/storage-queue";

interface EnqueueSubtitle {
  requestId?: string;
  sasUrl: string;
  language: string;
  hashedVideoUrl: string;
}

interface EnqueueVideoInsight {
  hashedVideoUrl: string;
  sasUrl: string;
  language: string;
}

const subtitleQueueClient = new QueueClient(
  process.env.AZURE_STORAGE_CONNECTION_STRING!,
  "subtitle-queue"
);

const videoInsightQueueClient = new QueueClient(
  process.env.AZURE_STORAGE_CONNECTION_STRING!,
  "video-insight-queue"
);

export async function enqueueSubtitle(params: EnqueueSubtitle) {
  await subtitleQueueClient.createIfNotExists();
  await subtitleQueueClient.sendMessage(
    Buffer.from(JSON.stringify(params)).toString("base64")
  );
}

export async function enqueueVideoInsight(params: EnqueueVideoInsight) {
  await videoInsightQueueClient.createIfNotExists();
  await videoInsightQueueClient.sendMessage(JSON.stringify(params));
}
