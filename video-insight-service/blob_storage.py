import os
import logging
from azure.storage.blob import BlobClient
from azure.core.exceptions import ResourceNotFoundError
from azure.storage.blob import BlobServiceClient
from dotenv import load_dotenv

load_dotenv()
connection_string = os.getenv("AZURE_STORAGE_CONNECTION_STRING")

def ensure_container_exists(blob_service_client, container_name):
	container_client = blob_service_client.get_container_client(container_name)
	try:
		container_client.get_container_properties()
	except ResourceNotFoundError:
		container_client.create_container()
	return container_client

def upload_file_to_blob(container_client, blob_path: str, local_path: str):
	blob_client = container_client.get_blob_client(blob_path)
	with open(local_path, "rb") as data:
			blob_client.upload_blob(data, overwrite=True)

def download_video_data(sas_url: str, workspace_dir: str) -> str:
	file_path = os.path.join(workspace_dir, "video.mp4")
	os.makedirs(workspace_dir, exist_ok=True)
	blob_client = BlobClient.from_blob_url(sas_url)
	with open(file_path, "wb") as file:
			download_stream = blob_client.download_blob()
			file.write(download_stream.readall())
	return file_path

def upload_insight_images(captured_frames, hashed_video_url: str, workspace_dir: str):
	if not connection_string:
		raise ValueError("Missing connection string")
	blob_service_client = BlobServiceClient.from_connection_string(connection_string)
	container_client = ensure_container_exists(blob_service_client, "video-insights")

	for filename, _, _, _ in captured_frames:
		local_path = os.path.join(workspace_dir, 'images', filename)
		blob_name = f"{hashed_video_url}/{filename}"
		upload_file_to_blob(container_client, blob_name, local_path)


def upload_insight_manifest(manifest_text, hashed_video_url: str, workspace_dir: str):
	if not connection_string:
		raise ValueError("Missing connection string")
	blob_service_client = BlobServiceClient.from_connection_string(connection_string)
	container_client = ensure_container_exists(blob_service_client, "video-insights")

	manifest_path = os.path.join(workspace_dir, 'manifest.json')
	with open(manifest_path, "w", encoding="utf-8") as f:
		f.write(manifest_text)

	blob_name = f"{hashed_video_url}/manifest.json"
	upload_file_to_blob(container_client, blob_name, manifest_path)


def is_insight_exists(hashed_video_url: str):
	if not connection_string:
		raise ValueError("Missing connection string")

	try:
		blob_service_client = BlobServiceClient.from_connection_string(connection_string)
		blob_client = blob_service_client.get_blob_client(
				container="video-insights",
				blob=f"{hashed_video_url}/manifest.json"
		)
		return blob_client.exists()
	except Exception as e:
		logging.error(e)
		return False