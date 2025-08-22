import { InvocationContext } from "@azure/functions";
import { BlobServiceClient } from "@azure/storage-blob";
import * as path from "path";

const AZURE_STORAGE_CONNECTION_STRING =
  process.env.AZURE_STORAGE_CONNECTION_STRING;

interface IGetHighlightImagesParams {
  hashedVideoUrl: string;
  filename: string;
  tempDir: string;
}

export async function isVideoInsightReady(hashedVideoUrl: string) {
  const blobServiceClient = BlobServiceClient.fromConnectionString(
    AZURE_STORAGE_CONNECTION_STRING
  );
  const containerClient =
    blobServiceClient.getContainerClient("video-insights");
  const blobClient = containerClient.getBlobClient(
    `${hashedVideoUrl}/manifest.json`
  );

  if (!(await blobClient.exists())) {
    return false;
  }

  const downloadResponse = await blobClient.downloadToBuffer();
  return downloadResponse.toString("utf-8");
}

export async function getHighlightImage({
  hashedVideoUrl,
  filename,
  tempDir,
}: IGetHighlightImagesParams) {
  const blobServiceClient = BlobServiceClient.fromConnectionString(
    AZURE_STORAGE_CONNECTION_STRING
  );
  const containerClient =
    blobServiceClient.getContainerClient("video-insights");
  const blobName = `${hashedVideoUrl}/${filename}`;
  const blobClient = containerClient.getBlobClient(blobName);
  const localFilePath = path.join(tempDir, filename);
  if (!(await blobClient.exists())) {
    return;
  }
  await blobClient.downloadToFile(localFilePath);
}
