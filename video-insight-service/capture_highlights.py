import os
import logging
import cv2
import numpy as np
import pytesseract
import uuid
from difflib import SequenceMatcher

def locale_to_iso3(locale_str):
    mapping = {'ko-KR': 'kor', 'en-US': 'eng', 'ja-JP': 'jpn', 'zh-CN': 'zho'}
    return mapping.get(locale_str, None)

def similar(a, b):
  	return SequenceMatcher(None, a, b).ratio()

def capture_highlights(video_path: str, workspace_dir: str, language: str):
    output_dir = os.path.join(workspace_dir, "images")
    os.makedirs(output_dir, exist_ok=True)

    cap = cv2.VideoCapture(video_path)
    fps = cap.get(cv2.CAP_PROP_FPS)
    threshold = 1000000
    duration_sec = 0.5

    ret, prev_frame = cap.read()
    if not ret:
        logging.error(f"Failed to open video: {video_path}")
        raise ValueError("E_HIGHLIGHTS_CAPTURE_FAIL")

    prev_gray = cv2.cvtColor(prev_frame, cv2.COLOR_BGR2GRAY)
    lang_code = f'eng+{locale_to_iso3(language)}'

    frame_count = 1
    no_change_start_frame = None
    last_similar_frame = None
    captured_frames = []

    try:
        while True:
            ret, frame = cap.read()
            if not ret:
                break

            gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
            diff = cv2.absdiff(gray, prev_gray)
            diff_sum = np.sum(diff)

            if diff_sum < threshold:
                if no_change_start_frame is None:
                    no_change_start_frame = frame_count
                last_similar_frame = frame.copy()
            else:
                if no_change_start_frame is not None:
                    no_change_duration = (frame_count - no_change_start_frame) / fps
                    if no_change_duration >= duration_sec:
                        start_sec = no_change_start_frame / fps
                        end_sec = frame_count / fps
                        filename = f"{uuid.uuid4()}.jpg"
                        filepath = os.path.join(output_dir, filename)
                        cv2.imwrite(filepath, last_similar_frame)

                        ocr_img = cv2.cvtColor(last_similar_frame, cv2.COLOR_BGR2GRAY)
                        text = pytesseract.image_to_string(ocr_img, lang=lang_code).strip()

                        if not text:
                            os.remove(filepath)
                        else:
                            is_dup = any(similar(text, existing_text) > 0.7 for _, _, _, existing_text in captured_frames)
                            if is_dup:
                                os.remove(filepath)
                            else:
                                captured_frames.append((filename, start_sec, end_sec, text))
                    no_change_start_frame = None
                    last_similar_frame = None

            prev_gray = gray
            frame_count += 1

        if no_change_start_frame is not None and last_similar_frame is not None:
            no_change_duration = (frame_count - no_change_start_frame) / fps
            if no_change_duration >= duration_sec:
                start_sec = no_change_start_frame / fps
                end_sec = frame_count / fps
                filename = f"{uuid.uuid4()}.jpg"
                filepath = os.path.join(output_dir, filename)
                cv2.imwrite(filepath, last_similar_frame)

                ocr_img = cv2.cvtColor(last_similar_frame, cv2.COLOR_BGR2GRAY)
                text = pytesseract.image_to_string(ocr_img, lang=lang_code).strip()

                if not text:
                    os.remove(filepath)
                else:
                    is_dup = any(similar(text, existing_text) > 0.8 for _, _, _, existing_text in captured_frames)
                    if is_dup:
                        os.remove(filepath)
                    else:
                        captured_frames.append((filename, start_sec, end_sec, text))
    finally:
        cap.release()

    return captured_frames