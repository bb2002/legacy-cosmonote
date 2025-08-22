import * as mysql from "mysql2/promise";
import { InvocationContext } from "@azure/functions";

const pool = mysql.createPool({
  uri: process.env.MYSQL_CONNECTION_STRING,
  connectionLimit: 10,
});

export async function isSubtitleReady(
  hashedVideoUrl: string,
  context: InvocationContext
) {
  const connection = await pool.getConnection();

  try {
    const [rows] = await connection.query<mysql.RowDataPacket[]>(
      "SELECT * FROM subtitles WHERE hashedVideoUrl = ?",
      [hashedVideoUrl]
    );
    if (rows.length === 0) {
      return false;
    }

    return rows[0];
  } catch (error) {
    context.error(error);
  } finally {
    connection.release();
  }
  return false;
}

/*
interface ISetSubtitleResultWithSuccessParams {
  stt: SpeechRecognitionResponseDto;
  requestId: string;
  context: InvocationContext;
}

interface ISetSubtitleResultWithErrorParams {
  message: string;
  status: SubtitleStatus;
  requestId: string;
  context: InvocationContext;
}

export async function setSubtitleResultWithError({
  message,
  status,
  requestId,
  context,
}: ISetSubtitleResultWithErrorParams) {
  const connection = await pool.getConnection();

  try {
    await connection.execute(
      "UPDATE subtitle_requests SET status = ? WHERE id = ?",
      [status, requestId]
    );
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
}: ISetSubtitleResultWithSuccessParams) {
  const connection = await pool.getConnection();

  try {
    await connection.beginTransaction();

    const [insertResult] = await connection.execute<mysql.ResultSetHeader>(
      "INSERT INTO subtitles (stt) VALUES (?)",
      [JSON.stringify(stt)]
    );

    const subtitleId = insertResult.insertId;

    await connection.execute(
      "UPDATE subtitle_requests SET status = ?, subtitleId = ? WHERE id = ?",
      [SubtitleStatus.DONE, subtitleId, requestId]
    );

    await connection.commit();
  } catch (error) {
    context.error(error);
    await connection.rollback();
  } finally {
    connection.release();
  }
}
*/
