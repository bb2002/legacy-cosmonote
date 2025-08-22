import json
import time
import threading
import os
import uuid
import logging
from azure.storage.queue import QueueClient
from dotenv import load_dotenv
from blob_storage import download_video_data, upload_insight_images, upload_insight_manifest, is_insight_exists
from capture_highlights import capture_highlights

load_dotenv()

connection_string = os.getenv("AZURE_STORAGE_CONNECTION_STRING")
queue_name = os.getenv("AZURE_QUEUE_NAME")
queue_client = QueueClient.from_connection_string(connection_string, queue_name)

active_threads = []

def handle_message(message):
  try:
    req_body = json.loads(message.content)
    hashed_video_url = req_body.get("hashedVideoUrl")
    sas_url = req_body.get("sasUrl")
    language = req_body.get("language")
    print(f"enqueue, {hashed_video_url}")

    if not hashed_video_url or not sas_url or not language:
      return
    
    if is_insight_exists(hashed_video_url=hashed_video_url):
      print(f"1 is_insight_exists == true, exit")
      return
    
    workspace_dir = os.path.join('/tmp', str(uuid.uuid4()))
    os.makedirs(workspace_dir, exist_ok=True)
    print(f"workspace_dir {workspace_dir}")

    video_path = download_video_data(sas_url=sas_url, workspace_dir=workspace_dir)
    print(f"download_video_data {video_path}")
    captured_frames = capture_highlights(video_path=video_path, workspace_dir=workspace_dir, language=language)
    print(f"capture_highlights completed")

    if is_insight_exists(hashed_video_url=hashed_video_url):
      # 동시에 enqueue 된 경우
      print(f"2 is_insight_exists == true, exit")
      return
    
    highlights = [
      {
        "filename": filename,
        "startSec": start_sec,
        "endSec": end_sec
      }
      for filename, start_sec, end_sec, _ in captured_frames
    ]

    manifest_dict = {
      "language": language,
      "hashed_video_url": hashed_video_url,
      "highlights": highlights
    }

    upload_insight_manifest(json.dumps(manifest_dict, ensure_ascii=False, indent=2), hashed_video_url, workspace_dir)
    print("upload_insight_manifest ok")
    upload_insight_images(captured_frames=captured_frames, hashed_video_url=hashed_video_url, workspace_dir=workspace_dir)
    print("upload_insight_images ok")

    queue_client.delete_message(message.id, message.pop_receipt)
    print("delete_message ok")
  except Exception as e:
    logging.error(e)
  finally:
      active_threads.remove(threading.current_thread())

def process_queue_messages():
  while True:
    try:
      messages = queue_client.receive_messages(messages_per_page=1, visibility_timeout=540)
      message_list = list(messages)

      if not message_list:
        time.sleep(1)
        continue

      for message in message_list:
        thread = threading.Thread(target=handle_message, args=(message,))
        thread.daemon = True
        thread.start()
        active_threads.append(thread)

    except KeyboardInterrupt:
        break
  for t in active_threads:
      t.join()

if __name__ == "__main__":
    process_queue_messages()
