import * as mysql from "mysql2/promise";
import { SpeechRecognitionResponseDto } from "../dtos/SpeechRecognitionResponse.dto";
import SubtitleStatus from "../enums/SubtitleStatus";
import { InvocationContext } from "@azure/functions";

const pool = mysql.createPool({
  uri: process.env.MYSQL_CONNECTION_STRING,
  connectionLimit: 10,
});

interface ISetSubtitleResultWithSuccessParams {
  stt: SpeechRecognitionResponseDto;
  hashedVideoUrl: string;
  context: InvocationContext;
  requestId?: string;
}

interface ISetSubtitleResultWithErrorParams {
  message: string;
  status: SubtitleStatus;
  context: InvocationContext;
  requestId?: string;
}

export async function setSubtitleResultWithError({
  message,
  status,
  requestId,
  context,
}: ISetSubtitleResultWithErrorParams) {
  const connection = await pool.getConnection();

  try {
    if (requestId) {
      await connection.execute(
        "UPDATE subtitle_requests SET status = ? WHERE id = ?",
        [status, requestId]
      );
    }
  } catch (error) {
    context.error(error);
  } finally {
    context.error(`${requestId} throw error ${message}`);
    connection.release();
  }
}

export async function setSubtitleResultWithSuccess({
  requestId,
  stt,
  context,
  hashedVideoUrl,
}: ISetSubtitleResultWithSuccessParams) {
  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();

    const [insertResult] = await connection.execute<mysql.ResultSetHeader>(
      "INSERT INTO subtitles (stt, hashedVideoUrl) VALUES (?, ?)",
      [JSON.stringify(stt), hashedVideoUrl]
    );
    if (requestId) {
      const subtitleId = insertResult.insertId;

      await connection.execute(
        "UPDATE subtitle_requests SET status = ?, subtitleId = ? WHERE id = ?",
        [SubtitleStatus.DONE, subtitleId, requestId]
      );
    }

    await connection.commit();
  } catch (error) {
    context.error(error);
    await connection.rollback();
  } finally {
    connection.release();
  }
}
