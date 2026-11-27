import os
import sqlite3
import warnings
from datetime import datetime
from pathlib import Path

import numpy as np
from PIL import Image
from flask import Flask, jsonify, request
from tensorflow.lite.python.interpreter import Interpreter


BASE_DIR = os.path.dirname(os.path.abspath(__file__))
MODEL_PATH = os.environ.get("POTHOLE_TFLITE_MODEL", os.path.join(BASE_DIR, "models", "pothole.tflite"))
DB_PATH = os.environ.get("ML_SQLITE_PATH", os.path.join(BASE_DIR, "ml_logs.db"))
THRESHOLD = float(os.environ.get("ML_THRESHOLD", "0.5"))
UPLOADS_DIR = Path(os.environ.get(
    "ML_UPLOADS_DIR", os.path.join(BASE_DIR, "..", "public", "uploads")
)).resolve()
MAX_REQUEST_BYTES = 8192
MAX_IMAGE_PIXELS = 25_000_000

# Label order: index 0 => no-pothole, index 1 => pothole
POTHOLE_INDEX = 1

app = Flask(__name__)
app.config["MAX_CONTENT_LENGTH"] = MAX_REQUEST_BYTES
Image.MAX_IMAGE_PIXELS = MAX_IMAGE_PIXELS
warnings.simplefilter("error", Image.DecompressionBombWarning)

_interpreter = None
_input_details = None
_output_details = None


def init_db() -> None:
    conn = sqlite3.connect(DB_PATH)
    try:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS predictions (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                created_at TEXT NOT NULL,
                image_path TEXT,
                no_pothole_score REAL,
                pothole_score REAL,
                is_pothole INTEGER NOT NULL
            )
            """
        )
        conn.commit()
    finally:
        conn.close()


def log_prediction(image_path: str, no_pothole_score: float, pothole_score: float, is_pothole: bool) -> None:
    conn = sqlite3.connect(DB_PATH)
    try:
        conn.execute(
            """
            INSERT INTO predictions(created_at, image_path, no_pothole_score, pothole_score, is_pothole)
            VALUES (?, ?, ?, ?, ?)
            """,
            (datetime.utcnow().isoformat(), image_path, no_pothole_score, pothole_score, 1 if is_pothole else 0),
        )
        conn.commit()
    finally:
        conn.close()


def load_model() -> None:
    global _interpreter, _input_details, _output_details
    if not os.path.exists(MODEL_PATH):
        raise FileNotFoundError(f"Model not found at: {MODEL_PATH}")
    _interpreter = Interpreter(model_path=MODEL_PATH)
    _interpreter.allocate_tensors()
    _input_details = _interpreter.get_input_details()
    _output_details = _interpreter.get_output_details()


def _read_image(image_path: str | None) -> Image.Image:
    if not isinstance(image_path, str) or not image_path or len(image_path) > 4096:
        raise ValueError("A valid image_path is required")

    path = Path(image_path)
    if not path.is_absolute():
        raise ValueError("Image path must be absolute")

    try:
        resolved_path = path.resolve(strict=True)
    except (OSError, RuntimeError) as exc:
        raise FileNotFoundError("Image file was not found") from exc

    try:
        resolved_path.relative_to(UPLOADS_DIR)
    except ValueError as exc:
        raise PermissionError("Image path is outside the upload directory") from exc

    if not resolved_path.is_file():
        raise FileNotFoundError("Image file was not found")

    with Image.open(resolved_path) as image:
        if image.width * image.height > MAX_IMAGE_PIXELS:
            raise ValueError("Image dimensions exceed the supported limit")
        image.load()
        return image.copy()


def preprocess(image: Image.Image) -> np.ndarray:
    input_shape = _input_details[0]["shape"]
    height = int(input_shape[1])
    width = int(input_shape[2])
    channels = int(input_shape[3])

    img = image.convert("RGB").resize((width, height))
    arr = np.asarray(img)
    if channels == 1:
        arr = np.mean(arr, axis=2, keepdims=True)

    dtype = _input_details[0]["dtype"]
    if dtype == np.float32:
        arr = arr.astype(np.float32) / 255.0
    else:
        arr = arr.astype(dtype)

    if arr.ndim == 3:
        arr = np.expand_dims(arr, axis=0)
    return arr


def infer_scores(input_tensor: np.ndarray) -> tuple[float, float]:
    _interpreter.set_tensor(_input_details[0]["index"], input_tensor)
    _interpreter.invoke()
    out = _interpreter.get_tensor(_output_details[0]["index"])
    flat = out.reshape(-1)

    if flat.shape[0] >= 2:
        no_pothole_score = float(flat[0])
        pothole_score = float(flat[POTHOLE_INDEX])
        return no_pothole_score, pothole_score

    # Fallback for unexpected single-output models
    pothole_score = float(flat[0])
    no_pothole_score = 1.0 - pothole_score
    return no_pothole_score, pothole_score


@app.route("/health", methods=["GET"])
def health():
    return {"ok": True, "model_path": MODEL_PATH}


@app.route("/detect", methods=["POST"])
def detect():
    payload = request.get_json(silent=True) or {}
    if not isinstance(payload, dict):
        return {"message": "JSON request body must be an object"}, 400
    image_path = payload.get("image_path")
    if payload.get("image_file_url"):
        return {"message": "image_file_url is not supported"}, 400
    if not image_path:
        return {"message": "image_path is required"}, 400

    try:
        image = _read_image(image_path)
        tensor = preprocess(image)
        no_pothole_score, pothole_score = infer_scores(tensor)
        is_pothole = pothole_score >= THRESHOLD
        if payload.get("log_prediction", True):
            log_prediction(image_path, no_pothole_score, pothole_score, is_pothole)

        if is_pothole:
            message = "Pothole detected"
        else:
            message = "Kindly Upload photo clearly.No Pothole detected currently."

        return {
            "is_pothole": is_pothole,
            "message": message,
            "scores": {
                "no-pothole": no_pothole_score,
                "pothole": pothole_score,
            },
            "threshold": THRESHOLD,
        }
    except (
        FileNotFoundError,
        PermissionError,
        ValueError,
        Image.UnidentifiedImageError,
        Image.DecompressionBombError,
        Image.DecompressionBombWarning,
    ):
        return {"message": "Invalid or inaccessible image"}, 400
    except Exception:
        app.logger.exception("ML image detection failed")
        return {"message": "Image detection failed"}, 500


@app.errorhandler(413)
def request_too_large(_error):
    return jsonify({"message": "Request body exceeds the size limit"}), 413


if __name__ == "__main__":
    init_db()
    load_model()
    host = os.environ.get("ML_HOST", "127.0.0.1")
    port = int(os.environ.get("ML_PORT", "5001"))
    debug = os.environ.get("ML_DEBUG", "false").strip().lower() in {"1", "true", "yes"}
    app.run(host=host, port=port, debug=debug)
