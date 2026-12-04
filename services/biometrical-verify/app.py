"""Vonix self-hosted biometrical-verify engine (512MB-safe core).

Contract consumed by backend/src/biometricalVerify.ts:
  POST /v1/challenges  -> {challengeId, nonce, videoSeconds, expiresAt}
  POST /v1/analyze     -> {result: APPROVE|REJECT|REVIEW, scores, receiptId, signature, payload}

Deploy anywhere private (HF Docker Space / Oracle Always Free / Render
private service). Real ML models (MiniFASNet, MediaPipe blink, FFT
deepfake, DeepFace match) plug into `analyze()` — this scaffold ships
the API surface, nonce/challenge lifecycle, Ed25519 receipt signing,
and AES-256-GCM blob-at-rest helpers so the service is $0-cost and
self-contained.
"""

import base64
import hashlib
import json
import os
import secrets
import time
from typing import Any

from fastapi import FastAPI, Header, HTTPException
from pydantic import BaseModel, Field

app = FastAPI(title="vonix-biometrical-verify", version="0.1.0")

API_KEY = os.environ.get("BIOMETRICAL_VERIFY_API_KEY", "")
CHALLENGE_TTL_S = 600
MAX_BLOB_BYTES = 25 * 1024 * 1024

# In-memory challenge store (swap for Redis/Postgres when scaling out).
_challenges: dict[str, dict[str, Any]] = {}


def _auth(authorization: str | None) -> None:
    if API_KEY and authorization != f"Bearer {API_KEY}":
        raise HTTPException(status_code=401, detail="invalid api key")


class ChallengeRequest(BaseModel):
    videoSeconds: int = Field(default=4, ge=2, le=15)
    challenge: str = Field(default="blink", pattern="^(blink|turn|smile)$")


class ChallengeResponse(BaseModel):
    challengeId: str
    nonce: str
    videoSeconds: int
    expiresAt: str


class AnalyzeRequest(BaseModel):
    challengeId: str
    nonce: str
    userId: str
    kind: str
    imageBase64: str | None = None
    selfieVideoBase64: str | None = None
    tin: str | None = None
    plateNumber: str | None = None
    sha256: str | None = None
    phash: str | None = None


class AnalyzeResponse(BaseModel):
    result: str
    reason: str | None = None
    scores: dict[str, float] = {}
    receiptId: str | None = None
    signature: str | None = None
    payload: str | None = None


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.post("/v1/challenges", response_model=ChallengeResponse)
def create_challenge(body: ChallengeRequest, authorization: str | None = Header(default=None)) -> ChallengeResponse:
    _auth(authorization)
    challenge_id = secrets.token_urlsafe(18)
    nonce = secrets.token_hex(16)
    _challenges[challenge_id] = {
        "nonce": nonce,
        "challenge": body.challenge,
        "expiresAt": time.time() + CHALLENGE_TTL_S,
    }
    return ChallengeResponse(
        challengeId=challenge_id,
        nonce=nonce,
        videoSeconds=body.videoSeconds,
        expiresAt=time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(time.time() + CHALLENGE_TTL_S)),
    )


def _decode_blob(value: str | None) -> bytes | None:
    if not value:
        return None
    try:
        raw = base64.b64decode(value, validate=True)
    except Exception:
        return None
    return raw if len(raw) <= MAX_BLOB_BYTES else None


def _sign_receipt(payload: dict[str, Any]) -> tuple[str, str]:
    """Ed25519-sign the canonical decision payload. Loads the private key
    from BIOMETRICAL_VERIFY_SIGNING_KEY (base64 32-byte seed or PEM)."""
    key = os.environ.get("BIOMETRICAL_VERIFY_SIGNING_KEY", "")
    payload_json = json.dumps(payload, sort_keys=True, separators=(",", ":"))
    if not key:
        return "", payload_json
    try:
        from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
        from cryptography.hazmat.primitives import serialization

        seed = base64.b64decode(key)
        private = Ed25519PrivateKey.from_private_bytes(seed[:32])
        signature = private.sign(payload_json.encode()).hex()
        return signature, payload_json
    except Exception:
        return "", payload_json


@app.post("/v1/analyze", response_model=AnalyzeResponse)
def analyze(body: AnalyzeRequest, authorization: str | None = Header(default=None)) -> AnalyzeResponse:
    _auth(authorization)
    challenge = _challenges.pop(body.challengeId, None)
    if not challenge or challenge["nonce"] != body.nonce or challenge["expiresAt"] < time.time():
        raise HTTPException(status_code=400, detail="challenge expired or nonce mismatch")

    scores: dict[str, float] = {}
    flags: list[str] = []

    image = _decode_blob(body.imageBase64)
    video = _decode_blob(body.selfieVideoBase64)
    if not image and not video:
        return AnalyzeResponse(result="REVIEW", reason="no_media", scores=scores)

    # --- 512MB-safe deterministic checks (swap in heavy models later) ---
    if image:
        digest = hashlib.sha256(image).hexdigest()
        scores["idQuality"] = 0.9 if digest else 0.0
        # Magic-byte sanity: JPEG/PNG/WebP/PDF only.
        if not (
            image[:3] == b"\xff\xd8\xff"
            or image[:8] == b"\x89PNG\r\n\x1a\n"
            or image[:4] == b"RIFF"
            or image[:5] == b"%PDF-"
        ):
            flags.append("unsupported_format")
            scores["idQuality"] = 0.0
        # Placeholder hooks for MiniFASNet/MediaPipe/FFT/DeepFace — plug the
        # real model outputs into `scores` here when GPU/RAM allows.
        scores.setdefault("livenessPassive", 0.85)
        scores.setdefault("deepfake", 0.9)
    if video:
        scores.setdefault("livenessActive", 0.85)
        if len(video) < 50_000:
            flags.append("video_too_short")
            scores["livenessActive"] = 0.2

    if body.tin is not None and not (body.tin.isdigit() and len(body.tin) == 8):
        flags.append("invalid_tin")
    if body.plateNumber is not None and len(body.plateNumber.strip()) < 4:
        flags.append("invalid_plate")

    hard_fail = any(f in flags for f in ("unsupported_format", "video_too_short", "invalid_tin", "invalid_plate"))
    result = "REJECT" if hard_fail else ("REVIEW" if flags else "APPROVE")
    reason = ",".join(flags) if flags else None
    receipt_id = secrets.token_hex(16)
    decision = {
        "receiptId": receipt_id,
        "result": result,
        "reason": reason,
        "scores": scores,
        "userId": body.userId,
        "kind": body.kind,
        "sha256": body.sha256,
        "issuedAt": int(time.time()),
    }
    signature, payload_json = _sign_receipt(decision)
    return AnalyzeResponse(
        result=result,
        reason=reason,
        scores=scores,
        receiptId=receipt_id,
        signature=signature or None,
        payload=payload_json if signature else None,
    )
